<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import {
  useSceneStore,
  type HierarchyDropPosition,
  PREFAB_SOURCE_METADATA_KEY,
  GROUND_NODE_ID,
  ENVIRONMENT_NODE_ID,
} from '@/stores/sceneStore'
import { useNodePickerStore } from '@/stores/nodePickerStore'
import { useAssetCacheStore } from '@/stores/assetCacheStore'
import { useUiStore } from '@/stores/uiStore'
import { useBuildToolsStore } from '@/stores/buildToolsStore'
import { ASSET_DRAG_MIME } from '@/components/editor/constants'
import type { HierarchyTreeItem } from '@/types/hierarchy-tree-item'
import type { HierarchyRevealRequest } from '@/types/hierarchy-reveal-request'
import type { ProjectAsset } from '@/types/project-asset'
import type { SceneNode } from '@schema/core'
import { isLightweightImportNode } from '@schema/core'
import { getCachedModelObject } from '@schema/modelObjectCache'
import { findObjectByPath } from '@schema/modelAssetLoader'
import { isAnySteerTargetNode } from '@schema/components'
import { shouldPreserveLandscapeRoadSelectionOnLock } from '@/components/editor/landscapeRoadEditPolicy'
import { getNodeIcon } from '@/types/node-icons'
import { resolveEditableHouseRigComponent } from '@/utils/houseRigInteraction'
import AddNodeMenu from '../common/AddNodeMenu.vue'
import AssetReferenceSearchDialog from './AssetReferenceSearchDialog.vue'
import { Group, Vector3 } from 'three'
import {
  buildSceneAssetReferenceSummaryMap,
  type SceneAssetReferenceSummary,
} from '@/utils/sceneAssetDiagnostics'

const props = defineProps<{
  floating?: boolean
  revealRequest?: HierarchyRevealRequest | null
}>()

const emit = defineEmits<{
  (event: 'collapse'): void
  (event: 'toggle-placement'): void
  (event: 'activate-house-rig', nodeId: string): void
}>()

const sceneStore = useSceneStore()
const assetCacheStore = useAssetCacheStore()
const nodePickerStore = useNodePickerStore()
const uiStore = useUiStore()
const buildToolsStore = useBuildToolsStore()
const { hierarchyItems, selectedNodeId, selectedNodeIds, draggingAssetId } = storeToRefs(sceneStore)
const { activeBuildTool } = storeToRefs(buildToolsStore)

const NODE_DRAG_LIST_MIME = 'application/x-harmony-node-list'
const HIERARCHY_ROW_HEIGHT = 30

const selectionAnchorId = ref<string | null>(null)
const suppressSelectionSync = ref(false)
const RIGHT_CLICK_DRAG_THRESHOLD_PX = 4
type DragState = {
  sourceIds: string[]
  primaryId: string | null
  targetId: string | null
  position: HierarchyDropPosition | null
}

type DragSessionCache = {
  sourceIds: string[]
  sourceIdSet: Set<string>
  draggingMultiuserNode: boolean
}

const dragState = ref<DragState>({
  sourceIds: [],
  primaryId: null,
  targetId: null,
  position: null,
})

const dragSession = ref<DragSessionCache | null>(null)
type PendingRightClickSelection = {
  pointerId: number
  nodeId: string
  startX: number
  startY: number
  moved: boolean
}

const pendingRightClickSelection = ref<PendingRightClickSelection | null>(null)

let dragHoverRaf: number | null = null
let pendingDragHover: { targetId: string | null; position: HierarchyDropPosition | null } | null = null

const treeContainerRef = ref<HTMLElement | null>(null)

const scrollbarGutterPx = ref(0)
let scrollbarResizeObserver: ResizeObserver | null = null

function measureHierarchyScrollbarGutter() {
  const container = getHierarchyScrollContainer()
  if (!container) {
    scrollbarGutterPx.value = 0
    return
  }
  const gutter = container.offsetWidth - container.clientWidth
  scrollbarGutterPx.value = gutter > 0 ? gutter : 0
}

let autoScrollRaf: number | null = null
let autoScrollVelocity = 0
let autoScrollContainer: HTMLElement | null = null
let cachedScrollContainer: HTMLElement | null = null

const AUTO_SCROLL_EDGE_PX = 48
const AUTO_SCROLL_MAX_PX_PER_FRAME = 18

function findFirstScrollableDescendant(root: HTMLElement): HTMLElement | null {
  const preferredSelectors = ['.v-virtual-scroll', '.v-virtual-scroll__container']
  for (const selector of preferredSelectors) {
    const el = root.querySelector<HTMLElement>(selector)
    if (!el) continue

    // Prefer Vuetify's virtual scroll container even before it overflows.
    // We rely on its layout (e.g. `scrollbar-gutter: stable`) to keep the
    // header controls aligned with row trailing controls from the initial render.
    const style = window.getComputedStyle(el)
    const overflowY = style.overflowY
    if (selector === '.v-virtual-scroll' || overflowY === 'auto' || overflowY === 'scroll') {
      return el
    }
  }

  const stack: HTMLElement[] = Array.from(root.children) as HTMLElement[]
  while (stack.length) {
    const el = stack.pop()
    if (!el) continue
    const style = window.getComputedStyle(el)
    const overflowY = style.overflowY
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
      return el
    }
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children.item(i)
      if (child instanceof HTMLElement) {
        stack.push(child)
      }
    }
  }
  return null
}

function getHierarchyScrollContainer(): HTMLElement | null {
  const root = treeContainerRef.value
  if (!root) return null
  if (cachedScrollContainer?.isConnected) {
    return cachedScrollContainer
  }
  cachedScrollContainer = findFirstScrollableDescendant(root) ?? root
  return cachedScrollContainer
}

function stopAutoScroll() {
  autoScrollVelocity = 0
  autoScrollContainer = null
  if (autoScrollRaf !== null) {
    cancelAnimationFrame(autoScrollRaf)
    autoScrollRaf = null
  }
}

function ensureAutoScrollTick() {
  if (autoScrollRaf !== null) return
  autoScrollRaf = requestAnimationFrame(function tick() {
    autoScrollRaf = null
    const container = autoScrollContainer
    const velocity = autoScrollVelocity
    if (!container || !container.isConnected || velocity === 0) {
      stopAutoScroll()
      return
    }

    const next = container.scrollTop + velocity
    const maxScrollTop = container.scrollHeight - container.clientHeight
    container.scrollTop = Math.max(0, Math.min(maxScrollTop, next))

    ensureAutoScrollTick()
  })
}

function updateAutoScrollFromDragEvent(event: DragEvent) {
  const hasActiveDrag = dragState.value.sourceIds.length > 0 || Boolean(draggingAssetId.value)
  if (!hasActiveDrag) {
    stopAutoScroll()
    return
  }

  const container = getHierarchyScrollContainer()
  if (!container) {
    stopAutoScroll()
    return
  }

  const rect = container.getBoundingClientRect()
  const clientY = event.clientY
  const distTop = clientY - rect.top
  const distBottom = rect.bottom - clientY

  let velocity = 0
  if (distTop >= 0 && distTop < AUTO_SCROLL_EDGE_PX) {
    const t = 1 - distTop / AUTO_SCROLL_EDGE_PX
    velocity = -AUTO_SCROLL_MAX_PX_PER_FRAME * t
  } else if (distBottom >= 0 && distBottom < AUTO_SCROLL_EDGE_PX) {
    const t = 1 - distBottom / AUTO_SCROLL_EDGE_PX
    velocity = AUTO_SCROLL_MAX_PX_PER_FRAME * t
  }

  // Avoid tiny jitter.
  if (Math.abs(velocity) < 0.5) {
    velocity = 0
  }

  if (velocity === 0) {
    stopAutoScroll()
    return
  }

  autoScrollContainer = container
  autoScrollVelocity = velocity
  ensureAutoScrollTick()
}

function scheduleDragHoverUpdate(next: { targetId: string | null; position: HierarchyDropPosition | null }) {
  pendingDragHover = next
  if (dragHoverRaf !== null) {
    return
  }
  dragHoverRaf = requestAnimationFrame(() => {
    dragHoverRaf = null
    const update = pendingDragHover
    pendingDragHover = null
    if (!update) {
      return
    }
    const prev = dragState.value
    if (prev.targetId === update.targetId && prev.position === update.position) {
      return
    }
    dragState.value = {
      ...prev,
      targetId: update.targetId,
      position: update.position,
    }
  })
}

onBeforeUnmount(() => {
  if (dragHoverRaf !== null) {
    cancelAnimationFrame(dragHoverRaf)
    dragHoverRaf = null
  }
  pendingDragHover = null
  handleWindowRightClickPointerCancel()

  stopAutoScroll()

  if (scrollbarResizeObserver) {
    scrollbarResizeObserver.disconnect()
    scrollbarResizeObserver = null
  }
  window.removeEventListener('resize', measureHierarchyScrollbarGutter)
})

onMounted(async () => {
  await nextTick()
  measureHierarchyScrollbarGutter()
  window.addEventListener('resize', measureHierarchyScrollbarGutter, { passive: true })

  const container = getHierarchyScrollContainer()
  if (container && typeof ResizeObserver !== 'undefined') {
    scrollbarResizeObserver = new ResizeObserver(() => {
      measureHierarchyScrollbarGutter()
    })
    scrollbarResizeObserver.observe(container)
  }
})
const panelRef = ref<HTMLDivElement | null>(null)
void panelRef
const materialDropTargetId = ref<string | null>(null)
const assetDropTargetId = ref<string | null>(null)
const assetRootDropActive = ref(false)
const isSavingPrefab = ref(false)
const isUpdatingPrefab = ref(false)

const floating = computed(() => props.floating ?? false)
const placementIcon = computed(() => (floating.value ? 'mdi-dock-right' : 'mdi-arrow-expand'))
const placementTitle = computed(() => (floating.value ? 'Dock to right' : 'Float panel'))

const searchQuery = ref('')
const isSearchVisible = ref(false)
const searchFieldRef = ref<unknown>(null)
const isAssetReferenceDialogOpen = ref(false)
const assetReferenceSearchQuery = ref('')

const openedIds = computed({
  get: () => sceneStore.getExpandedGroupIds(),
  set: (next: string[]) => {
    sceneStore.syncGroupExpansionState(next, { captureHistory: false })
  },
})

const normalizedSearchQuery = computed(() => {
  const raw = searchQuery.value ?? ''
  return raw.trim().toLowerCase()
})
const isSearchActive = computed(() => normalizedSearchQuery.value.length > 0)
const normalizedAssetReferenceSearchQuery = computed(() => {
  const raw = assetReferenceSearchQuery.value ?? ''
  return raw.trim().toLowerCase()
})

function focusSearchField() {
  nextTick(() => {
    const instance = searchFieldRef.value as any
    if (instance?.focus && typeof instance.focus === 'function') {
      instance.focus()
      return
    }
    const el = instance?.$el as HTMLElement | undefined
    const input = el?.querySelector?.('input') as HTMLInputElement | null
    input?.focus()
  })
}

function focusTreeContainer() {
  nextTick(() => {
    treeContainerRef.value?.focus?.()
  })
}

function waitForAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

function showSearchAndFocus() {
  isSearchVisible.value = true
  focusSearchField()
}

function clearAndHideSearch() {
  searchQuery.value = ''
  isSearchVisible.value = false
  focusTreeContainer()
}

function openAssetReferenceSearchDialog() {
  isAssetReferenceDialogOpen.value = true
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  const tag = target.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true
  }
  return Boolean(target.closest('[contenteditable="true"]'))
}

function handleTreeContainerKeydown(event: KeyboardEvent) {
  if (isEditableElement(event.target)) {
    return
  }

  if ((isSearchVisible.value || isSearchActive.value) && event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    clearAndHideSearch()
    return
  }

  if (event.ctrlKey || event.metaKey || event.altKey) {
    return
  }

  if (event.key.length === 1) {
    event.preventDefault()
    event.stopPropagation()
    if (!isSearchVisible.value) {
      isSearchVisible.value = true
    }
    searchQuery.value = `${searchQuery.value ?? ''}${event.key}`
    focusSearchField()
  }
}

function handleSearchFieldKeydown(event: KeyboardEvent) {
  if ((isSearchVisible.value || isSearchActive.value) && event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    clearAndHideSearch()
  }
}


function areSameSelection(a: string[], b: string[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

watch(draggingAssetId, (value: string | null | undefined) => {
  if (!value) {
    materialDropTargetId.value = null
    assetDropTargetId.value = null
    assetRootDropActive.value = false
  }
})

const flattenedHierarchyItems = computed(() => flattenHierarchyItems(hierarchyItems.value))
const allNodeIds = computed(() => flattenedHierarchyItems.value.map((item: HierarchyTreeItem) => item.id))
const rangeOrderNodeIds = computed(() => {
  if (isSearchActive.value) {
    return visibleHierarchyRows.value.map((row: VisibleHierarchyRow) => row.id)
  }
  return allNodeIds.value
})
const canRevealSelectedNode = computed(() => Boolean(selectedNodeId.value))
const hasHierarchyNodes = computed(() => flattenedHierarchyItems.value.length > 0)

type VisibleHierarchyRow = {
  id: string
  item: HierarchyTreeItem
  depth: number
  isGroup: boolean
  hasChildren: boolean
  expanded: boolean
}

function filterHierarchyItemsForSearch(items: HierarchyTreeItem[], query: string): HierarchyTreeItem[] {
  if (!query) {
    return items
  }

  const walk = (source: HierarchyTreeItem[]): HierarchyTreeItem[] => {
    const next: HierarchyTreeItem[] = []
    for (const item of source) {
      const name = (item.name ?? '').toString().toLowerCase()
      const isMatch = name.includes(query)
      const children = Array.isArray(item.children) ? item.children : []
      const filteredChildren = children.length ? walk(children) : []
      const include = isMatch || filteredChildren.length > 0
      if (!include) {
        continue
      }
      if (children.length || filteredChildren.length) {
        next.push({
          ...item,
          children: filteredChildren,
        })
      } else {
        next.push(item)
      }
    }
    return next
  }

  return walk(items)
}

const hierarchyItemsForView = computed(() => {
  const query = normalizedSearchQuery.value
  if (!query) {
    return hierarchyItems.value
  }
  return filterHierarchyItemsForSearch(hierarchyItems.value, query)
})

type AssetReferenceSearchResult = {
  key: string
  assetId: string
  assetName: string
  assetType: string | null
  sourceType: string | null
  sourceLabel: string | null
  category: string
  path: string
  nodeId: string | null
  nodeName: string | null
  componentType: string | null
  note: string | null
  totalReferences: number
}

const assetReferenceSummaries = computed(() => {
  const summaryMap = buildSceneAssetReferenceSummaryMap({
    id: sceneStore.currentSceneId ?? 'scene',
    name: sceneStore.currentSceneMeta?.name ?? 'scene',
    nodes: sceneStore.nodes,
    materials: sceneStore.materials,
    environment: sceneStore.environment,
    groundSettings: sceneStore.groundSettings,
    planningData: sceneStore.planningData,
    assetCatalog: sceneStore.assetCatalog,
    assetRegistry: sceneStore.assetRegistry,
    projectOverrideAssets: sceneStore.projectOverrideAssets,
    sceneOverrideAssets: sceneStore.sceneOverrideAssets,
    resourceSummary: sceneStore.resourceSummary,
  } as any)
  return Array.from(summaryMap.values())
})

const assetReferenceSearchResults = computed<AssetReferenceSearchResult[]>(() => {
  if (!normalizedAssetReferenceSearchQuery.value) {
    return []
  }
  const query = normalizedAssetReferenceSearchQuery.value
  const results: AssetReferenceSearchResult[] = []

  assetReferenceSummaries.value.forEach((summary: SceneAssetReferenceSummary) => {
    const haystack = [
      summary.assetId,
      summary.assetName ?? '',
      summary.assetType ? String(summary.assetType) : '',
      summary.sourceType ? String(summary.sourceType) : '',
      summary.sourceLabel ?? '',
      ...summary.references.flatMap((reference: SceneAssetReferenceSummary['references'][number]) => [
        reference.path,
        reference.nodeId ?? '',
        reference.nodeName ?? '',
        reference.componentType ?? '',
        reference.category,
        reference.note ?? '',
      ]),
    ].join(' ').toLowerCase()

    if (!haystack.includes(query)) {
      return
    }

    summary.references.forEach((reference: SceneAssetReferenceSummary['references'][number], index: number) => {
      const fallbackNodeId = reference.category === 'environment'
        ? ENVIRONMENT_NODE_ID
        : (reference.category === 'ground' || reference.category === 'terrain-scatter'
            ? GROUND_NODE_ID
            : null)
      results.push({
        key: `${summary.assetId}::${reference.path}::${index}`,
        assetId: summary.assetId,
        assetName: summary.assetName ?? summary.assetId,
        assetType: summary.assetType ? String(summary.assetType) : null,
        sourceType: summary.sourceType ? String(summary.sourceType) : null,
        sourceLabel: summary.sourceLabel ?? null,
        category: reference.category,
        path: reference.path,
        nodeId: reference.nodeId ?? fallbackNodeId,
        nodeName: reference.nodeName ?? null,
        componentType: reference.componentType ?? null,
        note: reference.note ?? null,
        totalReferences: summary.referenceCount,
      })
    })
  })

  return results.slice(0, 120)
})

const assetReferenceSearchSummary = computed(() => {
  if (!normalizedAssetReferenceSearchQuery.value) {
    return '输入资产名称或资产 ID，定位当前场景中的引用来源。'
  }
  if (!assetReferenceSearchResults.value.length) {
    return 'No matching asset references found in the current scene.'
  }
  return `Found ${assetReferenceSearchResults.value.length} matching references.`
})

const visibleHierarchyRows = computed<VisibleHierarchyRow[]>(() => {
  const openedSet = new Set(openedIds.value)
  const rows: VisibleHierarchyRow[] = []

  const walk = (items: HierarchyTreeItem[], depth: number) => {
    for (const item of items) {
      const isGroup = item.nodeType === 'Group' && item.instanced !== true
      // Any node that owns child nodes can be expanded, including imported
      // lightweight mesh nodes whose asset node has children.
      const hasChildren = item.instanced !== true && Boolean(item.children?.length)
      const expanded = hasChildren && (isSearchActive.value ? true : openedSet.has(item.id))
      rows.push({ id: item.id, item, depth, isGroup, hasChildren, expanded })
      if (hasChildren && expanded) {
        walk(item.children ?? [], depth + 1)
      }
    }
  }

  walk(hierarchyItemsForView.value, 0)
  return rows
})

watch(
  () => visibleHierarchyRows.value.length,
  async () => {
    // When rows change, overflow/scrollbar can appear/disappear.
    await nextTick()
    measureHierarchyScrollbarGutter()
  },
  { flush: 'post' },
)

// Global visibility toggle: exclude system nodes and skip selection-locked nodes.
const visibilityCandidates = computed(() =>
  flattenedHierarchyItems.value.filter(
    (item: HierarchyTreeItem) => item.id !== GROUND_NODE_ID && item.id !== ENVIRONMENT_NODE_ID,
  ),
)
const visibilityToggleItems = computed(() => visibilityCandidates.value)
const hasVisibilityToggleNodes = computed(() => visibilityCandidates.value.length > 0)
const areAllNodesVisible = computed(
  () => hasVisibilityToggleNodes.value && visibilityToggleItems.value.every((item: HierarchyTreeItem) => sceneStore.isNodeVisible(item.id)),
)
const anyNodeHidden = computed(() => visibilityToggleItems.value.some((item: HierarchyTreeItem) => !sceneStore.isNodeVisible(item.id)))
const visibilityToggleIcon = computed(() => {
  if (!hasVisibilityToggleNodes.value) {
    return 'mdi-eye-outline'
  }
  return areAllNodesVisible.value ? 'mdi-eye-off-outline' : 'mdi-eye-outline'
})
const visibilityToggleTitle = computed(() => {
  if (!hasVisibilityToggleNodes.value) {
    return 'No toggleable nodes (skips system nodes)'
  }
  return areAllNodesVisible.value ? 'Hide all nodes (skips system nodes)' : 'Show all nodes (skips system nodes)'
})
const anyNodeLocked = computed(() => flattenedHierarchyItems.value.some((item: HierarchyTreeItem) => item.locked))
const areAllNodesLocked = computed(
  () => hasHierarchyNodes.value && flattenedHierarchyItems.value.every((item: HierarchyTreeItem) => item.locked),
)
const lockToggleIcon = computed(() => (areAllNodesLocked.value ? 'mdi-lock-outline' : 'mdi-lock-open-variant-outline'))
const lockToggleTitle = computed(() => (areAllNodesLocked.value ? 'Unlock all' : 'Lock all nodes'))

const activeSceneNode = computed<SceneNode | null>(() => {
  const id = selectedNodeId.value
  if (!id) {
    return null
  }
  return sceneStore.getNodeById(id)
})

const selectedGroupId = computed(() => {
  const node = activeSceneNode.value
  return node?.nodeType === 'Group' ? node.id : null
})

const selectedGroupExpanded = computed(() => {
  const id = selectedGroupId.value
  if (!id) {
    return false
  }
  return sceneStore.isGroupExpanded(id)
})

const groupToggleIcon = computed(() => {
  if (!selectedGroupId.value) {
    return 'mdi-unfold-more-horizontal'
  }
  return selectedGroupExpanded.value ? 'mdi-unfold-less-horizontal' : 'mdi-unfold-more-horizontal'
})

const groupToggleTitle = computed(() => {
  if (!selectedGroupId.value) {
    return 'Expand/Collapse selected group'
  }
  return selectedGroupExpanded.value ? 'Collapse group' : 'Expand group'
})
const revealSelectedNodeTitle = computed(() =>
  canRevealSelectedNode.value ? 'Reveal selected node' : 'No selected node to reveal',
)

function handleToggleSelectedGroupExpansion() {
  const id = selectedGroupId.value
  if (!id) {
    return
  }
  sceneStore.toggleGroupExpansion(id, { captureHistory: false })
}

function resolvePrefabAssetId(node: SceneNode | null): string | null {
  if (!node || !node.userData || typeof node.userData !== 'object') {
    return null
  }
  const value = (node.userData as Record<string, unknown>)[PREFAB_SOURCE_METADATA_KEY]
  return typeof value === 'string' && value.trim().length ? value : null
}

function isNormalNodeType(node: SceneNode | null): boolean {
  if (!node) {
    return false
  }
  return node.id !== GROUND_NODE_ID && node.id !== ENVIRONMENT_NODE_ID
}

const canSavePrefab = computed(() => {
  if (selectedNodeIds.value.length !== 1) {
    return false
  }
  const node = activeSceneNode.value
  if (!node) {
    return false
  }
  return isNormalNodeType(node) && node.canPrefab !== false
})

const canUpdatePrefab = computed(() => {
  if (!canSavePrefab.value) {
    return false
  }
  const node = activeSceneNode.value
  if (!node ) {
    return false
  }
  return isNormalNodeType(node) && node.canPrefab !== false && resolvePrefabAssetId(node) !== null
})

const canDelete = computed(() => {
  const node = activeSceneNode.value
  if (!node ) {
    return true
  }
  if (isLightweightImportNode(node)) {
    return false
  }
  return isNormalNodeType(node)
})


watch(allNodeIds, (ids: string[]) => {
  if (selectionAnchorId.value && !ids.includes(selectionAnchorId.value)) {
    selectionAnchorId.value = selectedNodeIds.value[selectedNodeIds.value.length - 1] ?? null
  }
})

watch(
  selectedNodeIds,
  (ids: string[]) => {
    if (suppressSelectionSync.value) {
      suppressSelectionSync.value = false
    }
    if (ids.length === 0) {
      selectionAnchorId.value = null
      return
    }
    if (!selectionAnchorId.value || !ids.includes(selectionAnchorId.value)) {
      selectionAnchorId.value = ids[ids.length - 1] ?? null
    }
  },
  { immediate: true, deep: true },
)

watch(
  () => isSearchActive.value,
  async (isActive: boolean, wasActive: boolean) => {
    if (isActive || !wasActive || !selectedNodeId.value) {
      return
    }
    await nextTick()
    await waitForAnimationFrame()
    await revealSelectedNodeInHierarchy()
  },
  { flush: 'post' },
)

const rootDropClasses = computed(() => {
  const isNodeDragActive =
    dragState.value.sourceIds.length > 0 &&
    dragState.value.targetId === null &&
    dragState.value.position === 'inside'
  return {
    'root-drop-active': isNodeDragActive || assetRootDropActive.value,
  }
})

function flattenHierarchyItems(items: HierarchyTreeItem[]): HierarchyTreeItem[] {
  const result: HierarchyTreeItem[] = []
  for (const item of items) {
    result.push(item)
    if (Array.isArray(item.children) && item.children.length) {
      result.push(...flattenHierarchyItems(item.children))
    }
  }
  return result
}

function sortNodeIdsByHierarchyOrder(ids: string[]): string[] {
  if (!ids.length) {
    return []
  }
  const orderIndex = new Map<string, number>(allNodeIds.value.map((id: string, index: number) => [id, index]))
  const uniqueIds = Array.from(new Set(ids)).filter((id) => orderIndex.has(id))
  uniqueIds.sort((a, b) => (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0))
  return uniqueIds
}

function filterNestedNodeIds(ids: string[]): string[] {
  if (ids.length <= 1) {
    return [...ids]
  }
  const unique = Array.from(new Set(ids))
  return unique.filter((id) => !unique.some((candidate) => candidate !== id && sceneStore.isDescendant(candidate, id)))
}

function resolveDragSources(nodeId: string): { primaryId: string | null; sourceIds: string[] } {
  const selected = selectedNodeIds.value.includes(nodeId) ? [...selectedNodeIds.value] : [nodeId]
  const filtered = filterNestedNodeIds(selected)
  const sorted = sortNodeIdsByHierarchyOrder(filtered)
  if (!sorted.length) {
    return { primaryId: null, sourceIds: [] }
  }
  if (sorted.includes(nodeId)) {
    return { primaryId: nodeId, sourceIds: sorted }
  }
  const ancestorMatch = sorted.find((candidate) => sceneStore.isDescendant(candidate, nodeId)) ?? sorted[0]
  return { primaryId: ancestorMatch ?? null, sourceIds: sorted }
}

type MaterialAsset = ProjectAsset & { type: 'material' }

function isMultiuserNodeId(nodeId: string | null | undefined): boolean {
  if (!nodeId) {
    return false
  }
  return sceneStore.isMultiuserNodeId(nodeId)
}

type ParentInfo = { parentId: string | null; parentNode: SceneNode | null }

type HierarchyDropTargetResolution = {
  targetId: string
  position: HierarchyDropPosition
  parentId: string | null
} | null

function findParentInfo(nodeId: string): ParentInfo {
  if (!nodeId) {
    return { parentId: null, parentNode: null }
  }
  const parentId = sceneStore.getParentNodeId(nodeId)
  const parentNode = parentId ? sceneStore.getNodeById(parentId) : null
  return { parentId, parentNode }
}

function resolveHierarchyNodeDropTarget(targetId: string): HierarchyDropTargetResolution {
  if (!targetId) {
    return null
  }

  const targetNode = sceneStore.getNodeById(targetId)
  if (!targetNode) {
    return null
  }

  if (targetNode.nodeType === 'Group') {
    if (!sceneStore.nodeAllowsChildCreation(targetId)) {
      return null
    }
    return { targetId, position: 'inside', parentId: targetId }
  }

  const { parentId, parentNode } = findParentInfo(targetId)
  if (!parentId || parentNode?.nodeType !== 'Group') {
    return null
  }
  if (!sceneStore.nodeAllowsChildCreation(parentId)) {
    return null
  }
  return { targetId, position: 'after', parentId }
}

function wrapNodeIntoNewGroup(targetId: string, adoptNodeId?: string | null): string | null {
  if (!targetId) {
    return null
  }
  const protectedIds = new Set<string>([GROUND_NODE_ID, ENVIRONMENT_NODE_ID])
  if (protectedIds.has(targetId)) {
    return null
  }
  if (adoptNodeId && protectedIds.has(adoptNodeId)) {
    return null
  }
  const targetNode = sceneStore.getNodeById(targetId)
  if (!targetNode) {
    return null
  }
  const { parentId } = findParentInfo(targetId)
  const previousSelectionIds = [...sceneStore.selectedNodeIds]
  const previousPrimaryId = sceneStore.selectedNodeId ?? null
  const groupName = typeof sceneStore.generateGroupNodeName === 'function'
    ? sceneStore.generateGroupNodeName()
    : 'Group'
  const groupObject = new Group()
  groupObject.name = groupName
  sceneStore.captureHistorySnapshot()
  const groupNode = sceneStore.addSceneNode({
    nodeType: 'Group',
    object: groupObject,
    name: groupName,
    parentId: parentId ?? undefined,
  })
  if (!groupNode) {
    sceneStore.setSelection(previousSelectionIds, { primaryId: previousPrimaryId })
    return null
  }

  const repositioned = sceneStore.moveNode({ nodeId: groupNode.id, targetId, position: 'before' })
  if (!repositioned) {
    console.warn('Failed to align new group before target node', groupNode.id, targetId)
  }

  const movedTarget = sceneStore.moveNode({ nodeId: targetId, targetId: groupNode.id, position: 'inside' })
  if (!movedTarget) {
    console.warn('Failed to move target node into new group', targetId, groupNode.id)
    sceneStore.setSelection(previousSelectionIds, { primaryId: previousPrimaryId })
    return null
  }

  if (adoptNodeId && adoptNodeId !== targetId) {
    const movedAdopted = sceneStore.moveNode({ nodeId: adoptNodeId, targetId: groupNode.id, position: 'inside' })
    if (!movedAdopted) {
      console.warn('Failed to move dragged node into new group', adoptNodeId, groupNode.id)
      sceneStore.setSelection(previousSelectionIds, { primaryId: previousPrimaryId })
      return null
    }
  }

  sceneStore.setGroupExpanded(groupNode.id, true, { captureHistory: false })
  sceneStore.setSelection(previousSelectionIds, { primaryId: previousPrimaryId })
  return groupNode.id
}

function resolveAssetDropParentId(targetId: string): string | null {
  if (!targetId) {
    return null
  }
  const targetNode = sceneStore.getNodeById(targetId)
  if (!targetNode) {
    return null
  }
  if (!sceneStore.nodeAllowsChildCreation(targetId)) {
    return null
  }
  if (targetNode.nodeType === 'Group') {
    return targetId
  }
  const { parentId, parentNode } = findParentInfo(targetId)
  if (parentNode && parentNode.nodeType === 'Group') {
    return parentId
  }
  return wrapNodeIntoNewGroup(targetId)
}

function isImportedModelOverrideNode(node: SceneNode | null | undefined): boolean {
  return Boolean(
    node
    && node.nodeType === 'Group'
    && typeof node.sourceAssetId === 'string'
    && node.sourceAssetId.trim().length > 0
    && !node.dynamicMesh,
  )
}

function nodeSupportsMaterials(node: SceneNode | null | undefined): boolean {
  if (!node) {
    return false
  }
  if (node.dynamicMesh?.type === 'Region') {
    return false
  }
  if (isImportedModelOverrideNode(node)) {
    return true
  }
  const type = node.nodeType ?? 'Mesh'
  return isNormalNodeType(node) && type !== 'Light' && type !== 'Group'
}

function supportsMaterialDrop(targetId: string): boolean {
  if (!targetId) {
    return false
  }
  const node = sceneStore.getNodeById(targetId)
  return isNormalNodeType(node) && nodeSupportsMaterials(node)
}

function parseAssetDragPayload(event: DragEvent): { assetId: string } | null {
  if (event.dataTransfer) {
    const raw = event.dataTransfer.getData(ASSET_DRAG_MIME)
    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed.assetId === 'string' && parsed.assetId.length) {
          return { assetId: parsed.assetId }
        }
      } catch (error) {
        console.warn('Failed to parse asset drag payload', error)
      }
    }
  }
  const draggingId = draggingAssetId.value
  if (draggingId) {
    return { assetId: draggingId }
  }
  return null
}

function resolveMaterialAssetFromEvent(event: DragEvent): MaterialAsset | null {
  const payload = parseAssetDragPayload(event)
  if (!payload) {
    return null
  }
  const asset = sceneStore.getAsset(payload.assetId)
  if (!asset || asset.type !== 'material') {
    return null
  }
  return asset as MaterialAsset
}

function resolveHierarchyAssetFromEvent(event: DragEvent): ProjectAsset | null {
  const payload = parseAssetDragPayload(event)
  if (!payload) {
    return null
  }
  let asset = sceneStore.getAsset(payload.assetId)
  if (!asset) {
    return null
  }
  const sourceMeta = asset.source
  if (sourceMeta?.type === 'package' && sourceMeta.providerId) {
    asset = sceneStore.ensureSceneAssetRegistered(asset, {
      providerId: sourceMeta.providerId,
      packagePathSegments: Array.isArray(sourceMeta.packagePathSegments) ? sourceMeta.packagePathSegments : [],
    })
  }
  return asset.type === 'model' || asset.type === 'prefab' ? asset : null
}

async function ensureModelAssetCached(asset: ProjectAsset): Promise<void> {
  if (asset.type !== 'model') {
    return
  }
  if (assetCacheStore.hasCache(asset.id)) {
    return
  }
  await assetCacheStore.downloadProjectAsset(asset)
  if (!assetCacheStore.hasCache(asset.id)) {
    const reason = assetCacheStore.getError(asset.id)
    throw new Error(reason ?? 'Model asset is not ready')
  }
}

async function handleAssetDropOnNode(asset: ProjectAsset, targetId: string): Promise<void> {
  let resolvedParentId: string | null = null
  try {
    if (asset.type === 'gaussian-splat-config') {
      const parentId = resolveAssetDropParentId(targetId)
      if (!parentId) return
      sceneStore.ensureSceneAssetRegistered(asset)
      const node = sceneStore.createGaussianSplatNode({
        configAssetId: asset.id,
        name: asset.name,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        parentId,
      })
      if (node) sceneStore.setGroupExpanded(parentId, true, { captureHistory: false })
      return
    }
    if (asset.type === 'prefab') {
      // Prefab instances must always be created under the scene root.
      // Keep the inferred world position by spawning near the target (or its group parent) in world space.
      const targetNode = sceneStore.getNodeById(targetId)
      const { parentId: targetParentId, parentNode } = findParentInfo(targetId)

      const spawnAnchorId = (() => {
        if (targetNode?.nodeType === 'Group' && sceneStore.nodeAllowsChildCreation(targetId)) {
          return targetId
        }
        if (parentNode?.nodeType === 'Group' && targetParentId) {
          return targetParentId
        }
        return targetId
      })()

      const anchorCenter = sceneStore.getNodeWorldCenter(spawnAnchorId)
      const spawnCenter = anchorCenter ? anchorCenter.clone() : null

      await sceneStore.spawnPrefabWithPlaceholder(asset.id, spawnCenter, { parentId: null })
      return
    }

    resolvedParentId = resolveAssetDropParentId(targetId)
    if (!resolvedParentId) {
      console.warn('Unable to resolve valid group parent for asset drop', asset.id, targetId)
      return
    }
    const parentCenter = sceneStore.getNodeWorldCenter(resolvedParentId)
    const spawnCenter = parentCenter ? parentCenter.clone() : null

    if (asset.type === 'model') {
      await ensureModelAssetCached(asset)
      const payload: {
        asset: ProjectAsset
        parentId: string
        position?: Vector3
      } = {
        asset,
        parentId: resolvedParentId,
      }
      if (spawnCenter) {
        payload.position = spawnCenter.clone()
      }
      const node = await sceneStore.addModelNode(payload)
      if (!node) {
        console.warn('Failed to add model asset as child node', asset.id, resolvedParentId)
        return
      }
      sceneStore.setGroupExpanded(resolvedParentId, true, { captureHistory: false })
    }
  } catch (error) {
    console.error('Failed to drop asset onto hierarchy node', asset.id, resolvedParentId ?? targetId, error)
    assetCacheStore.setError(asset.id, (error as Error).message ?? 'Failed to place asset')
  }
}

async function handleAssetDropOnRoot(asset: ProjectAsset): Promise<void> {
  try {
    if (asset.type === 'gaussian-splat-config') {
      sceneStore.ensureSceneAssetRegistered(asset)
      sceneStore.createGaussianSplatNode({
        configAssetId: asset.id,
        name: asset.name,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        parentId: null,
      })
      return
    }
    if (asset.type === 'prefab') {
      await sceneStore.spawnPrefabWithPlaceholder(asset.id, null)
      return
    }
    if (asset.type === 'model') {
      await ensureModelAssetCached(asset)
      const node = await sceneStore.addModelNode({ asset, appendToParentEnd: true })
      if (!node) {
        console.warn('Failed to add model asset to hierarchy root', asset.id)
      }
    }
  } catch (error) {
    console.error('Failed to drop asset into hierarchy root', asset.id, error)
    assetCacheStore.setError(asset.id, (error as Error).message ?? 'Failed to place asset')
  }
}

async function applyMaterialAssetToNode(nodeId: string, asset: MaterialAsset): Promise<boolean> {
  if (!supportsMaterialDrop(nodeId)) {
    return false
  }
  const materialDefinition = await sceneStore.ensureMaterialAssetDefinitionLoaded(asset.id)
  if (!materialDefinition) {
    return false
  }
  const node = sceneStore.getNodeById(nodeId)
  if (!node || !nodeSupportsMaterials(node)) {
    return false
  }
  const materials = Array.isArray(node.materials) ? node.materials : []
  if (materials.length > 0) {
    const primary = materials[0]
    if (!primary) {
      return false
    }
    return Boolean(await sceneStore.applyMaterialAssetToNodeMaterialSlot(nodeId, primary.id, asset.id))
  }
  const created = sceneStore.addNodeMaterial(nodeId) as { id: string } | null
  if (!created) {
    return false
  }
  return Boolean(await sceneStore.applyMaterialAssetToNodeMaterialSlot(nodeId, created.id, asset.id))
}

function isItemSelected(id: string) {
  return selectedNodeIds.value.includes(id)
}

function isItemActive(id: string) {
  return selectedNodeId.value === id
}

function toggleNodeVisibility(id: string) {
  const node = sceneStore.getNodeById(id)
  if (node && isLightweightImportNode(node)) {
    // Lightweight nodes may inherit visibility from the asset node, so toggle
    // against the effective value and write an explicit override.
    sceneStore.setNodeVisibility(id, !isNodeEffectivelyVisible(id))
    return
  }
  sceneStore.toggleNodeVisibility(id)
}

/**
 * Asset node visibility for a lightweight import node, or null when the node is
 * not lightweight / its source asset is not cached yet.
 */
function resolveAssetNodeVisible(id: string): boolean | null {
  const node = sceneStore.getNodeById(id)
  if (!node || !isLightweightImportNode(node)) {
    return null
  }
  const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : ''
  if (!assetId) {
    return null
  }
  const cached = getCachedModelObject(assetId)
  if (!cached) {
    return null
  }
  const target = findObjectByPath(cached.object, node.importMetadata?.objectPath ?? null)
  if (!target) {
    return null
  }
  return target.visible !== false
}

function isNodeEffectivelyVisible(id: string) {
  if (!sceneStore.isNodeVisible(id)) {
    return false
  }
  return resolveAssetNodeVisible(id) !== false
}

function resolveNodeVisibilityTitle(id: string) {
  const node = sceneStore.getNodeById(id)
  if (node && isLightweightImportNode(node)) {
    if (resolveAssetNodeVisible(id) === false && typeof node.visible !== 'boolean') {
      return '源模型隐藏了该节点（点击可覆盖为显示）'
    }
    return isNodeEffectivelyVisible(id) ? 'Hide' : 'Show'
  }
  const localVisible = sceneStore.isNodeLocallyVisible(id)
  const effectiveVisible = sceneStore.isNodeVisible(id)
  if (!effectiveVisible && localVisible) {
    return 'Hidden by parent'
  }
  return localVisible ? 'Hide' : 'Show'
}

function toggleNodeSelectionLock(id: string) {
  const node = sceneStore.getNodeById(id)
  const willLock = !sceneStore.isNodeSelectionLocked(id)
  const preserveSelection = shouldPreserveLandscapeRoadSelectionOnLock({
    willLock,
    activeBuildTool: activeBuildTool.value,
    selectedNodeIds: selectedNodeIds.value,
    nodeId: id,
    node,
  })
  sceneStore.toggleNodeSelectionLock(id, { preserveSelection })
}

function isNodeSelectionLocked(id: string) {
  return sceneStore.isNodeSelectionLocked(id)
}

function setActiveNode(id: string | null) {
  selectionAnchorId.value = id
  suppressSelectionSync.value = true
  sceneStore.selectNode(id)
}

function handleDeleteSelected() {
  if (!selectedNodeIds.value.length) return
  const idsToRemove = [...selectedNodeIds.value]
  sceneStore.removeSceneNodes(idsToRemove)
  selectionAnchorId.value = selectedNodeIds.value[selectedNodeIds.value.length - 1] ?? null
}

async function handleSavePrefab() {
  if (!canSavePrefab.value || isSavingPrefab.value) {
    return
  }
  const node = activeSceneNode.value
  if (!node) {
    return
  }
  isSavingPrefab.value = true
  try {
    await sceneStore.saveNodePrefab(node.id, { select: false })
    sceneStore.saveActiveScene({ force: true })
    } catch (error) {
    console.error('Failed to save prefab', error)
  } finally {
    isSavingPrefab.value = false
  }
}

async function handleUpdatePrefab() {
  if (!canUpdatePrefab.value || isUpdatingPrefab.value) {
    return
  }
  const node = activeSceneNode.value
  if (!node) {
    return
  }
  const assetId = resolvePrefabAssetId(node)
  if (!assetId) {
    return
  }
  isUpdatingPrefab.value = true
  try {
    await sceneStore.saveNodePrefab(node.id, { assetId, select: false })
    sceneStore.saveActiveScene({ force: true })
    } catch (error) {
    console.error('Failed to update prefab', error)
  } finally {
    isUpdatingPrefab.value = false
  }
}

function handleToggleAllVisibility() {
  if (!hasVisibilityToggleNodes.value) {
    return
  }
  // Mixed state rule: if any eligible node is hidden -> show all; else hide all.
  const nextVisible = anyNodeHidden.value ? true : false
  sceneStore.setAllUserNodesVisibility(nextVisible)
}

function handleToggleAllSelectionLock() {
  const nextLocked = !areAllNodesLocked.value
  sceneStore.setAllNodesSelectionLock(nextLocked)
}

function getNodeInteractionClasses(id: string) {
  return {
    ...getNodeDropClasses(id),
    'is-selected': isItemSelected(id),
    'is-active': isItemActive(id),
    'is-locked': isNodeSelectionLocked(id),
  }
}

function resolveNodeIcon(item: HierarchyTreeItem) {
  return getNodeIcon({
    nodeId: item.id,
    nodeType: item.nodeType,
    lightType: item.lightType,
    hasChildren: Boolean(item.children?.length),
    dynamicMeshType: item.dynamicMeshType,
  })
}

function resolveRowIcon(row: VisibleHierarchyRow): string {
  if (row.isGroup) {
    return row.expanded ? 'mdi-folder-open-outline' : 'mdi-folder-outline'
  }
  return resolveNodeIcon(row.item)
}

function findNodeById(tree: SceneNode[] | undefined, targetId: string): SceneNode | null {
  if (!tree?.length) {
    return null
  }
  for (const node of tree) {
    if (node.id === targetId) {
      return node
    }
    const nested = findNodeById(node.children, targetId)
    if (nested) {
      return nested
    }
  }
  return null
}

function canCompleteNodePick(nodeId: string): boolean {
  const node = findNodeById(sceneStore.nodes, nodeId)
  if (!node) {
    return false
  }
  if (nodePickerStore.owner === 'steer-target') {
    return isAnySteerTargetNode(node)
  }
  return true
}

function clearSelectedAssetForNodeSelectionChange() {
  if (sceneStore.selectedAssetId && selectedNodeIds.value.length) {
    if (uiStore.activeSelectionContext === 'asset-panel') {
      uiStore.setActiveSelectionContext(null)
    }
    sceneStore.selectAsset(null)
  }
}

function applyNodeSelection(nextSelection: string[]) {
  if (!nextSelection.length) {
    clearSelectedAssetForNodeSelectionChange()
    suppressSelectionSync.value = true
    sceneStore.clearSelection()
    selectionAnchorId.value = null
    return
  }

  if (sceneStore.selectedAssetId && !areSameSelection(nextSelection, selectedNodeIds.value)) {
    if (uiStore.activeSelectionContext === 'asset-panel') {
      uiStore.setActiveSelectionContext(null)
    }
    sceneStore.selectAsset(null)
  }
  suppressSelectionSync.value = true
  sceneStore.setSelection(nextSelection)
  selectionAnchorId.value = nextSelection[nextSelection.length - 1] ?? null
}

function selectNodeByInteraction(nodeId: string, options: { toggle: boolean; range: boolean }) {
  if (nodePickerStore.isActive) {
    if (canCompleteNodePick(nodeId)) {
      nodePickerStore.completePick(nodeId)
    }
    return
  }

  const currentlySelected = isItemSelected(nodeId)
  const currentSelection = [...selectedNodeIds.value]
  let nextSelection: string[] = currentSelection

  if (options.range) {
    const anchorId = selectionAnchorId.value
    const order = rangeOrderNodeIds.value
    const anchorIndex = anchorId ? order.indexOf(anchorId) : -1
    const targetIndex = order.indexOf(nodeId)
    if (anchorIndex !== -1 && targetIndex !== -1) {
      const [start, end] = anchorIndex < targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex]
      const rangeIds = order.slice(start, end + 1)
      const base = options.toggle ? currentSelection : []
      nextSelection = Array.from(new Set([...base, ...rangeIds]))
    } else {
      nextSelection = [nodeId]
    }
  } else if (options.toggle) {
    nextSelection = currentlySelected
      ? currentSelection.filter((id) => id !== nodeId)
      : [...currentSelection, nodeId]
  } else if (currentSelection.length !== 1 || !currentlySelected) {
    nextSelection = [nodeId]
  }

  applyNodeSelection(nextSelection)
}

function handleNodeClick(event: MouseEvent, nodeId: string) {
  event.stopPropagation()
  event.preventDefault()
  if (event.button !== 0) return

  selectNodeByInteraction(nodeId, {
    toggle: event.ctrlKey || event.metaKey,
    range: event.shiftKey && Boolean(selectionAnchorId.value),
  })
}

function handleNodeSecondaryPointerDown(event: PointerEvent, nodeId: string) {
  if (event.button !== 2) {
    return
  }
  event.stopPropagation()
  event.preventDefault()
  handleWindowRightClickPointerCancel()
  pendingRightClickSelection.value = {
    pointerId: event.pointerId,
    nodeId,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
  }
  window.addEventListener('pointermove', handleWindowRightClickPointerMove, true)
  window.addEventListener('pointerup', handleWindowRightClickPointerUp, true)
  window.addEventListener('pointercancel', handleWindowRightClickPointerCancel, true)
}

function handleNodeContextMenu(event: MouseEvent) {
  event.stopPropagation()
  event.preventDefault()
}

function handleTreeBackgroundMouseDown(event: MouseEvent) {
  if (event.button !== 0) {
    return
  }
  const target = event.target as HTMLElement | null
  if (!target) {
    return
  }
  const container = event.currentTarget as HTMLElement | null
  if (container) {
    const rect = container.getBoundingClientRect()
    const onVerticalScrollbar =
      container.scrollHeight > container.clientHeight &&
      event.clientX >= rect.left + container.clientWidth
    const onHorizontalScrollbar =
      container.scrollWidth > container.clientWidth &&
      event.clientY >= rect.top + container.clientHeight
    if (onVerticalScrollbar || onHorizontalScrollbar) {
      return
    }
  }
  if (target.closest('.node-label') || target.closest('.tree-node-trailing') || target.closest('.v-btn')) {
    return
  }
  if (!selectedNodeIds.value.length) {
    return
  }

  if (sceneStore.selectedAssetId) {
    if (uiStore.activeSelectionContext === 'asset-panel') {
      uiStore.setActiveSelectionContext(null)
    }
    sceneStore.selectAsset(null)
  }
  sceneStore.clearSelection()
  selectionAnchorId.value = null
}

function resetDragState() {
  dragState.value = { sourceIds: [], primaryId: null, targetId: null, position: null }
  dragSession.value = null
  if (dragHoverRaf !== null) {
    cancelAnimationFrame(dragHoverRaf)
    dragHoverRaf = null
  }
  pendingDragHover = null
  stopAutoScroll()
  materialDropTargetId.value = null
  assetDropTargetId.value = null
  assetRootDropActive.value = false
}

function clearPendingRightClickSelection() {
  pendingRightClickSelection.value = null
}

function handleWindowRightClickPointerMove(event: PointerEvent) {
  const pending = pendingRightClickSelection.value
  if (!pending || event.pointerId !== pending.pointerId) {
    return
  }
  const dx = Math.abs(event.clientX - pending.startX)
  const dy = Math.abs(event.clientY - pending.startY)
  if (dx >= RIGHT_CLICK_DRAG_THRESHOLD_PX || dy >= RIGHT_CLICK_DRAG_THRESHOLD_PX) {
    pending.moved = true
  }
}

function handleWindowRightClickPointerUp(event: PointerEvent) {
  const pending = pendingRightClickSelection.value
  if (!pending || event.pointerId !== pending.pointerId) {
    return
  }

  window.removeEventListener('pointermove', handleWindowRightClickPointerMove, true)
  window.removeEventListener('pointerup', handleWindowRightClickPointerUp, true)
  window.removeEventListener('pointercancel', handleWindowRightClickPointerCancel, true)

  const shouldSelect = !pending.moved
  const nodeId = pending.nodeId
  clearPendingRightClickSelection()
  if (!shouldSelect) {
    return
  }

  selectNodeByInteraction(nodeId, { toggle: false, range: false })
}

function handleWindowRightClickPointerCancel() {
  window.removeEventListener('pointermove', handleWindowRightClickPointerMove, true)
  window.removeEventListener('pointerup', handleWindowRightClickPointerUp, true)
  window.removeEventListener('pointercancel', handleWindowRightClickPointerCancel, true)
  clearPendingRightClickSelection()
}

function getNodeDropClasses(id: string) {
  const classes: Record<string, boolean> = {
    'material-drop-target': materialDropTargetId.value === id,
    'asset-drop-target': assetDropTargetId.value === id,
  }
  if (dragState.value.targetId !== id) {
    return classes
  }
  if (!dragState.value.position) {
    return { ...classes, 'drop-disabled': true }
  }
  return {
    ...classes,
    'drop-inside': dragState.value.position === 'inside',
    'drop-after': dragState.value.position === 'after',
  }
}

function handleDragStart(event: DragEvent, nodeId: string) {
  materialDropTargetId.value = null
  // Lightweight import nodes stay inside their source asset tree.
  const draggedNode = sceneStore.getNodeById(nodeId)
  if (draggedNode && isLightweightImportNode(draggedNode)) {
    event.preventDefault()
    return
  }
  const { primaryId, sourceIds } = resolveDragSources(nodeId)
  if (!sourceIds.length) {
    dragState.value = { sourceIds: [], primaryId: null, targetId: null, position: null }
    dragSession.value = null
    return
  }
  const transferableId = primaryId ?? nodeId
  dragState.value = {
    sourceIds,
    primaryId: transferableId,
    targetId: null,
    position: null,
  }

  dragSession.value = {
    sourceIds: [...sourceIds],
    sourceIdSet: new Set(sourceIds),
    draggingMultiuserNode: sourceIds.some((id) => sceneStore.isMultiuserNodeId(id)),
  }

  event.dataTransfer?.setData('text/plain', transferableId)
  event.dataTransfer?.setData('application/x-harmony-node', transferableId)
  event.dataTransfer?.setData(NODE_DRAG_LIST_MIME, JSON.stringify(sourceIds))
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copyMove'
  }
}

function handleDragEnd() {
  resetDragState()
}

function handleDragOver(event: DragEvent, targetId: string) {
  updateAutoScrollFromDragEvent(event)
  const materialAsset = resolveMaterialAssetFromEvent(event)
  if (materialAsset) {
    if (!supportsMaterialDrop(targetId)) {
      if (materialDropTargetId.value !== null) {
        materialDropTargetId.value = null
      }
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'none'
      }
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy'
    }
    if (materialDropTargetId.value !== targetId) {
      materialDropTargetId.value = targetId
    }
    return
  }
  const hierarchyAsset = resolveHierarchyAssetFromEvent(event)
  if (hierarchyAsset) {
    if (materialDropTargetId.value !== null) {
      materialDropTargetId.value = null
    }
    const isSupported = hierarchyAsset.type === 'model' || hierarchyAsset.type === 'prefab'
    if (!isSupported) {
      if (assetDropTargetId.value !== null) {
        assetDropTargetId.value = null
      }
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'none'
      }
      return
    }
    if (!sceneStore.nodeAllowsChildCreation(targetId)) {
      if (assetDropTargetId.value !== null) {
        assetDropTargetId.value = null
      }
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'none'
      }
      return
    }
    if (assetDropTargetId.value !== targetId) {
      assetDropTargetId.value = targetId
    }
    if (assetRootDropActive.value) {
      assetRootDropActive.value = false
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy'
    }
    return
  }
  if (materialDropTargetId.value !== null) {
    materialDropTargetId.value = null
  }
  if (assetDropTargetId.value === targetId) {
    assetDropTargetId.value = null
  }

  const session = dragSession.value
  const { sourceIds } = dragState.value
  const sourceIdSet = session?.sourceIdSet ?? new Set(sourceIds)
  const draggingMultiuserNode = session?.draggingMultiuserNode ?? sourceIds.some((id: string) => isMultiuserNodeId(id))

  if (!sourceIds.length || sourceIdSet.has(targetId)) {
    return
  }

  if (draggingMultiuserNode) {
    scheduleDragHoverUpdate({ targetId, position: null })
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'none'
    }
    event.preventDefault()
    event.stopPropagation()
    return
  }

  // Invalid if target is inside any dragged subtree.
  let isInvalid = false
  let current = sceneStore.getParentNodeId(targetId)
  while (current) {
    if (sourceIdSet.has(current)) {
      isInvalid = true
      break
    }
    current = sceneStore.getParentNodeId(current)
  }

  const resolvedTarget = resolveHierarchyNodeDropTarget(targetId)
  if (isInvalid || !resolvedTarget) {
    scheduleDragHoverUpdate({ targetId, position: null })
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'none'
    }
    event.preventDefault()
    event.stopPropagation()
    return
  }
  scheduleDragHoverUpdate({ targetId: resolvedTarget.targetId, position: resolvedTarget.position })
  event.preventDefault()
  event.stopPropagation()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move'
  }
}

function handleDragLeave(event: DragEvent, targetId: string) {
  const related = event.relatedTarget as Node | null
  const current = event.currentTarget as HTMLElement | null
  if (current && related && current.contains(related)) return
  if (materialDropTargetId.value === targetId) {
    materialDropTargetId.value = null
  }
  if (assetDropTargetId.value === targetId) {
    assetDropTargetId.value = null
  }
  if (!dragState.value.sourceIds.length) return
  if (dragState.value.targetId === targetId) {
    dragState.value = {
      sourceIds: [...dragState.value.sourceIds],
      primaryId: dragState.value.primaryId,
      targetId: null,
      position: null,
    }
  }
}

async function handleDrop(event: DragEvent, targetId: string) {
  const materialAsset = resolveMaterialAssetFromEvent(event)
  if (materialAsset) {
    materialDropTargetId.value = null
    if (!supportsMaterialDrop(targetId)) {
      event.preventDefault()
      event.stopPropagation()
      resetDragState()
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const applied = await applyMaterialAssetToNode(targetId, materialAsset)
    if (!applied) {
      console.warn('Failed to apply material asset to node', materialAsset.id, targetId)
    }
    resetDragState()
    return
  }
  materialDropTargetId.value = null
  const hierarchyAsset = resolveHierarchyAssetFromEvent(event)
  if (hierarchyAsset) {
    assetDropTargetId.value = null
    assetRootDropActive.value = false
    event.preventDefault()
    event.stopPropagation()
    if (hierarchyAsset.type !== 'prefab' && !sceneStore.nodeAllowsChildCreation(targetId)) {
      resetDragState()
      return
    }
    if (hierarchyAsset.type === 'model' || hierarchyAsset.type === 'prefab') {
      await handleAssetDropOnNode(hierarchyAsset, targetId)
    } else {
      console.warn('Unsupported asset type for hierarchy drop', hierarchyAsset.type)
    }
    resetDragState()
    return
  }
  const { sourceIds } = dragState.value
  if (!sourceIds.length) {
    resetDragState()
    return
  }
  const draggingMultiuserNode = dragSession.value?.draggingMultiuserNode ?? sourceIds.some((id: string) => isMultiuserNodeId(id))
  if (draggingMultiuserNode) {
    event.preventDefault()
    event.stopPropagation()
    resetDragState()
    return
  }
  event.preventDefault()
  event.stopPropagation()
  const resolvedTarget = resolveHierarchyNodeDropTarget(targetId)
  if (!resolvedTarget) {
    resetDragState()
    return
  }
  let movedAny = false
  let afterAnchorId = resolvedTarget.targetId
  for (const nodeId of sourceIds) {
    if (nodeId === targetId) {
      continue
    }
    const moveTargetId = resolvedTarget.position === 'after' ? afterAnchorId : resolvedTarget.targetId
    const moved = sceneStore.moveNode({
      nodeId,
      targetId: moveTargetId,
      position: resolvedTarget.position,
      recenterSkipGroupIds: [resolvedTarget.parentId ?? resolvedTarget.targetId],
    })
    movedAny = movedAny || moved
    if (moved && resolvedTarget.position === 'after') {
      afterAnchorId = nodeId
    }
  }
  if (movedAny && resolvedTarget.position === 'inside') {
    sceneStore.setGroupExpanded(resolvedTarget.targetId, true, { captureHistory: false })
  }
  resetDragState()
}

function handleNodeDoubleClick(nodeId: string) {
  if (nodePickerStore.isActive) {
    if (canCompleteNodePick(nodeId)) {
      nodePickerStore.completePick(nodeId)
    }
    return
  }
  const houseRigNode = sceneStore.getNodeById(nodeId)
  if (
    !activeBuildTool.value
    && resolveEditableHouseRigComponent(
      houseRigNode,
      sceneStore.isNodeSelectionLocked(nodeId),
    )
  ) {
    setActiveNode(nodeId)
    sceneStore.requestCameraFocus(nodeId)
    emit('activate-house-rig', nodeId)
    return
  }
  const nextSelection = sceneStore.handleNodeDoubleClick(nodeId)
  if (Array.isArray(nextSelection) && nextSelection.length) {
    suppressSelectionSync.value = true
    sceneStore.setSelection(nextSelection, { primaryId: nextSelection[nextSelection.length - 1] })
    selectionAnchorId.value = nextSelection[nextSelection.length - 1] ?? null
  } else {
    setActiveNode(nodeId)
  }
  sceneStore.requestCameraFocus(nodeId)
}

function handleTreeDragOver(event: DragEvent) {
  updateAutoScrollFromDragEvent(event)
  if (resolveMaterialAssetFromEvent(event)) {
    if (materialDropTargetId.value !== null) {
      materialDropTargetId.value = null
    }
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'none'
    }
    return
  }
  const hierarchyAsset = resolveHierarchyAssetFromEvent(event)
  if (hierarchyAsset) {
    if (materialDropTargetId.value !== null) {
      materialDropTargetId.value = null
    }
    const isSupported = hierarchyAsset.type === 'model' || hierarchyAsset.type === 'prefab'
    if (!isSupported) {
      if (assetRootDropActive.value) {
        assetRootDropActive.value = false
      }
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'none'
      }
      return
    }
    assetDropTargetId.value = null
    if (!assetRootDropActive.value) {
      assetRootDropActive.value = true
    }
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy'
    }
    return
  }
  if (assetRootDropActive.value) {
    assetRootDropActive.value = false
  }
  const { sourceIds } = dragState.value
  if (!sourceIds.length) return
  scheduleDragHoverUpdate({ targetId: null, position: 'inside' })
  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move'
  }
}

function isDragEventOnNodeRow(event: DragEvent): boolean {
  const target = event.target
  if (!(target instanceof Element)) {
    return false
  }
  // Any element inside the row label should be handled by the row handlers.
  return Boolean(target.closest('.node-label'))
}

function handleVirtualListDragOverCapture(event: DragEvent) {
  // Always keep edge auto-scroll responsive.
  updateAutoScrollFromDragEvent(event)
  if (isDragEventOnNodeRow(event)) {
    return
  }
  handleTreeDragOver(event)
}

async function handleVirtualListDropCapture(event: DragEvent) {
  if (isDragEventOnNodeRow(event)) {
    return
  }
  await handleTreeDrop(event)
}

async function handleTreeDrop(event: DragEvent) {
  if (resolveMaterialAssetFromEvent(event)) {
    materialDropTargetId.value = null
    event.preventDefault()
    event.stopPropagation()
    resetDragState()
    return
  }
  const hierarchyAsset = resolveHierarchyAssetFromEvent(event)
  if (hierarchyAsset) {
    assetDropTargetId.value = null
    assetRootDropActive.value = false
    event.preventDefault()
    event.stopPropagation()
    if (hierarchyAsset.type === 'model' || hierarchyAsset.type === 'prefab') {
      await handleAssetDropOnRoot(hierarchyAsset)
    } else {
      console.warn('Unsupported asset type for hierarchy root drop', hierarchyAsset.type)
    }
    resetDragState()
    return
  }
  const { sourceIds } = dragState.value
  if (!sourceIds.length) {
    event.preventDefault()
    resetDragState()
    return
  }
  event.preventDefault()
  event.stopPropagation()

  // Dropping onto the blank area should behave like "move to end of root".
  const sourceIdSet = dragSession.value?.sourceIdSet ?? new Set(sourceIds)
  let anchorId: string | null = null
  for (let i = hierarchyItems.value.length - 1; i >= 0; i--) {
    const candidate = hierarchyItems.value[i]?.id
    if (candidate && !sourceIdSet.has(candidate)) {
      anchorId = candidate
      break
    }
  }

  for (const nodeId of sourceIds) {
    const { parentId } = findParentInfo(nodeId)
    if (parentId === null && anchorId === null) {
      continue
    }

    if (anchorId) {
      sceneStore.moveNode({ nodeId, targetId: anchorId, position: 'after' })
      anchorId = nodeId
    } else {
      sceneStore.moveNode({ nodeId, targetId: null, position: 'inside' })
      anchorId = nodeId
    }
  }
  resetDragState()
}

function handleTreeDragLeave(event: DragEvent) {
  stopAutoScroll()
  if (materialDropTargetId.value) {
    materialDropTargetId.value = null
  }
  if (assetDropTargetId.value) {
    assetDropTargetId.value = null
  }
  assetRootDropActive.value = false
  if (!dragState.value.sourceIds.length) return
  const container = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (container && related && container.contains(related)) return
  if (dragState.value.targetId === null) {
    dragState.value = {
      sourceIds: [...dragState.value.sourceIds],
      primaryId: dragState.value.primaryId,
      targetId: null,
      position: null,
    }
  }
}

function handleSearchIconClick() {
  if (isSearchVisible.value) {
    clearAndHideSearch()
  } else {
    showSearchAndFocus()
  }
}

function expandHierarchyAncestors(nodeId: string) {
  let currentParentId = sceneStore.getParentNodeId(nodeId)
  while (currentParentId) {
    sceneStore.setGroupExpanded(currentParentId, true, { captureHistory: false })
    currentParentId = sceneStore.getParentNodeId(currentParentId)
  }
}

function escapeAttributeSelectorValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

async function ensureHierarchyRowRendered(nodeId: string) {
  const rowIndex = visibleHierarchyRows.value.findIndex((row: VisibleHierarchyRow) => row.id === nodeId)
  if (rowIndex === -1) {
    return
  }
  const container = getHierarchyScrollContainer()
  if (!container) {
    return
  }

  const rowTop = rowIndex * HIERARCHY_ROW_HEIGHT
  const rowBottom = rowTop + HIERARCHY_ROW_HEIGHT
  const viewportTop = container.scrollTop
  const viewportBottom = viewportTop + container.clientHeight

  if (rowTop < viewportTop) {
    container.scrollTop = rowTop
  } else if (rowBottom > viewportBottom) {
    container.scrollTop = Math.max(0, rowBottom - container.clientHeight)
  }

  await nextTick()
}

async function revealNodeInHierarchy(nodeId: string) {
  if (!nodeId) {
    return
  }
  expandHierarchyAncestors(nodeId)
  const selector = `[data-node-id="${escapeAttributeSelectorValue(nodeId)}"]`
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await nextTick()
    await ensureHierarchyRowRendered(nodeId)
    await nextTick()
    const target = treeContainerRef.value?.querySelector<HTMLElement>(selector) ?? null
    if (target) {
      target.scrollIntoView({ block: 'nearest' })
      return
    }
    await waitForAnimationFrame()
  }
}

async function revealSelectedNodeInHierarchy() {
  const nodeId = selectedNodeId.value
  if (!nodeId) {
    return
  }
  await revealNodeInHierarchy(nodeId)
}

watch(
  () => props.revealRequest?.requestId,
  async () => {
    const request = props.revealRequest
    if (!request || !sceneStore.getNodeById(request.nodeId)) {
      return
    }
    clearAndHideSearch()
    await nextTick()
    await revealNodeInHierarchy(request.nodeId)
  },
  { immediate: true },
)

function handleAssetReferenceResultClick(result: AssetReferenceSearchResult) {
  if (!result.nodeId) {
    return
  }
  sceneStore.setSelection([result.nodeId], { primaryId: result.nodeId })
  sceneStore.requestCameraFocus(result.nodeId)
  void revealNodeInHierarchy(result.nodeId)
}

</script>

<template>
  <v-card
    ref="panelRef"
    :class="['panel-card', { 'is-floating': floating } ]"
    :elevation="floating ? 12 : 4"
  >
    <v-toolbar density="compact" title="Hierarchy" class="panel-toolbar" height="40px">

      <v-spacer />
      <v-btn
        icon="mdi-graph-outline"
        size="small"
        variant="text"
        title="Asset reference search"
        @click="openAssetReferenceSearchDialog"
      />
      <v-btn
        icon='mdi-magnify'
        size="small"
        variant="text"
        :title="isSearchVisible ? 'Close search' : 'Search nodes'"
        @click="handleSearchIconClick"
      />
      <v-btn
        class="placement-toggle"
        variant="text"
        size="small"
        :icon="placementIcon"
        :title="placementTitle"
        @click="emit('toggle-placement')"
      />
      <v-btn icon="mdi-window-minimize" size="small" variant="text" @click="emit('collapse')" />
    </v-toolbar>
    <v-divider />
    <div class="panel-body hierarchy-body" :style="{ '--hierarchy-scrollbar-gutter': `${scrollbarGutterPx}px` }">
      <v-toolbar density="compact" class="tree-toolbar" height="40px">
        <AddNodeMenu>
          <template #activator="{ props }">
            <v-btn
              icon="mdi-plus"
              variant="text"
              density="compact"
              color="primary"
              v-bind="props"
            />
          </template>
        </AddNodeMenu>
        <v-btn
          icon="mdi-cube"
          variant="text"
          density="compact"
          color="primary"
          :title="'Save as Prefab'"
          v-if="canSavePrefab"
          :disabled="isSavingPrefab"
          :loading="isSavingPrefab"
          @click="handleSavePrefab"
        />
        <v-btn
          icon="mdi-content-save-edit"
          variant="text"
          density="compact"
          color="primary"
          :title="'Update Prefab'"
          :disabled="!canUpdatePrefab || isUpdatingPrefab"
          :loading="isUpdatingPrefab"
          @click="handleUpdatePrefab"
        />
        <v-btn
          icon="mdi-delete-outline"
          variant="text"
          density="compact"
          color="error"
          :disabled="!canDelete"
          @click="handleDeleteSelected"
        />
        <v-btn
          :class="['global-toggle-btn', 'group-toggle-btn', { 'is-active': selectedGroupId && selectedGroupExpanded }]"
          :icon="groupToggleIcon"
          variant="text"
          density="compact"
          color="primary"
          :title="groupToggleTitle"
          :disabled="!selectedGroupId"
          @click="handleToggleSelectedGroupExpansion"
        />
        <v-btn
          icon="mdi-crosshairs-gps"
          variant="text"
          density="compact"
          color="primary"
          :title="revealSelectedNodeTitle"
          :disabled="!canRevealSelectedNode"
          @click="revealSelectedNodeInHierarchy"
        />
        <v-spacer />
        <div class="tree-toolbar-right">
        <v-btn
          class="global-toggle-btn"
          :class="{ 'is-active': anyNodeHidden }"
          :icon="visibilityToggleIcon"
          variant="text"
          density="compact"
          size="small"
          :title="visibilityToggleTitle"
          :disabled="!hasVisibilityToggleNodes"
          @click="handleToggleAllVisibility"
        />
        <v-btn
          class="global-toggle-btn"
          :class="{ 'is-active': anyNodeLocked }"
          :icon="lockToggleIcon"
          variant="text"
          density="compact"
          size="small"
          :title="lockToggleTitle"
          :disabled="!hasHierarchyNodes"
          @click="handleToggleAllSelectionLock"
        />
        </div>

      </v-toolbar>
      <div v-if="isSearchVisible" class="tree-search">
        <v-text-field
          ref="searchFieldRef"
          v-model="searchQuery"
          density="compact"
          variant="solo"
          hide-details
          clearable
          single-line
          placeholder="Search nodes"
          prepend-inner-icon="mdi-magnify"
          @keydown="handleSearchFieldKeydown"
        />
      </div>
      <div
        class="tree-container"
        :class="rootDropClasses"
        ref="treeContainerRef"
        tabindex="0"
        @keydown.capture="handleTreeContainerKeydown"
        @dragover="handleTreeDragOver"
        @drop="handleTreeDrop"
        @dragleave="handleTreeDragLeave"
        @mousedown="handleTreeBackgroundMouseDown"
      >
        <v-virtual-scroll
          :items="visibleHierarchyRows"
          item-key="id"
          :item-height="HIERARCHY_ROW_HEIGHT"
          class="hierarchy-virtual-list"
          @dragover.capture="handleVirtualListDragOverCapture"
          @drop.capture="handleVirtualListDropCapture"
          @dragleave.capture="handleTreeDragLeave"
        >
          <template #default="{ item: row }">
            <div class="hierarchy-row" :key="row.id">
              <div
                class="node-label"
                :data-node-id="row.id"
                :class="getNodeInteractionClasses(row.id)"
                :style="{ paddingLeft: `${row.depth * 16 + 30}px` }"
                :draggable="!isLightweightImportNode(sceneStore.getNodeById(row.id))"
                @dragstart="handleDragStart($event, row.id)"
                @dragend="handleDragEnd"
                @dragover="handleDragOver($event, row.id)"
                @dragleave="handleDragLeave($event, row.id)"
                @drop="handleDrop($event, row.id)"
                @click="handleNodeClick($event, row.id)"
                @pointerdown="handleNodeSecondaryPointerDown($event, row.id)"
                @contextmenu.stop.prevent="handleNodeContextMenu"
                @dblclick.stop.prevent="handleNodeDoubleClick(row.id)"
              >
                <v-btn
                  v-if="row.isGroup || row.hasChildren"
                  :icon="row.expanded ? 'mdi-chevron-down' : 'mdi-chevron-right'"
                  variant="text"
                  density="compact"
                  size="24"
                  class="group-expander-btn"
                  :disabled="!row.hasChildren || isSearchActive"
                  @pointerdown.stop
                  @click.stop="sceneStore.toggleGroupExpansion(row.id, { captureHistory: false })"
                />

                <v-icon size="small" class="node-icon" :icon="resolveRowIcon(row)" />
                <span class="node-label-text" :title="row.item.name">{{ row.item.name }}</span>

                <div class="tree-node-trailing" @mousedown.stop @pointerdown.stop @click.stop>
                  <v-btn
                    :icon="isNodeEffectivelyVisible(row.id) ? 'mdi-eye-outline' : 'mdi-eye-off-outline'"
                    variant="text"
                    density="compact"
                    size="26"
                    class="visibility-btn"
                    :class="{ 'is-visible': isNodeEffectivelyVisible(row.id) }"
                    :title="resolveNodeVisibilityTitle(row.id)"
                    @click.stop="toggleNodeVisibility(row.id)"
                  />
                  <v-btn
                    :icon="row.item.locked ? 'mdi-lock-outline' : 'mdi-lock-open-variant-outline'"
                    variant="text"
                    density="compact"
                    size="26"
                    class="selection-lock-btn"
                    :class="{ 'is-locked': row.item.locked }"
                    :disabled="isLightweightImportNode(sceneStore.getNodeById(row.id))"
                    :title="isLightweightImportNode(sceneStore.getNodeById(row.id))
                      ? '轻量子节点不支持锁定'
                      : (row.item.locked ? 'Enable mouse selection' : 'Disable mouse selection')"
                    @click.stop="toggleNodeSelectionLock(row.id)"
                  />
                </div>
              </div>
            </div>
          </template>
        </v-virtual-scroll>
      </div>
    </div>
    <AssetReferenceSearchDialog
      v-model="isAssetReferenceDialogOpen"
      v-model:query="assetReferenceSearchQuery"
      :summary="assetReferenceSearchSummary"
      :results="assetReferenceSearchResults"
      @select="handleAssetReferenceResultClick"
    />
  </v-card>
</template>

<style scoped>
.panel-card {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: rgba(18, 22, 28, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(14px);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
}

.panel-card.is-floating {
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.35);
}

.panel-toolbar {
  background-color: transparent;
  color: #e9ecf1;
  min-height: 20px;
  padding: 0 8px;
}

.placement-toggle {
  color: rgba(233, 236, 241, 0.72);
}

.panel-toolbar :deep(.v-toolbar-title) {
  font-size: 0.85rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  margin-inline-start: 0px;
}

.panel-toolbar :deep(.v-btn) {
  width: 32px;
  height: 32px;
}

.tree-toolbar-right {
    grid-auto-flow: column;
    grid-gap: 10px;
    display: inline-grid;
  /* Keep toolbar right controls aligned with row trailing controls even when
     the virtual list shows a vertical scrollbar (which shrinks content width). */
  margin-right: calc(1px + var(--hierarchy-scrollbar-gutter, 0px));
}

.panel-body {
  flex: 1;
  overflow: hidden;
  padding: 0;
}

.hierarchy-body {
  padding: 0.2rem;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tree-toolbar {
  background: rgba(255, 255, 255, 0.02);
  border-radius: 2px;
  padding-inline: 1px;
  gap: 2px;
}

.tree-search {
  margin-right: calc(1px + var(--hierarchy-scrollbar-gutter, 0px));
}

.tree-search :deep(.v-field) {
  background: rgba(255, 255, 255, 0.04);
}

.global-toggle-btn {
  color: rgba(233, 236, 241, 0.64);
  transition: color 120ms ease;
}

.global-toggle-btn.is-active {
  color: #4dd0e1;
}

.global-toggle-btn:disabled {
  color: rgba(233, 236, 241, 0.28);
}


.tree-toolbar-separator {
  margin: 0 4px;
  opacity: 0.12;
}

.tree-toolbar-divider {
  margin: 0px;
  opacity: 0.08;
}

.hierarchy-virtual-list {
  height: 100%;
  /* Reserve a stable scrollbar gutter so row content doesn't "jump" when the
     scrollbar appears/disappears. */
  scrollbar-gutter: stable;
}

.tree-container {
  position: relative;
  flex: 1;
  overflow-x: hidden;
  overflow-y: hidden;
  border-radius: 6px;
}

/* Remove focus ring applied when the container is programmatically focused */
.tree-container:focus,
.tree-container:focus-visible {
  outline: none !important;
  box-shadow: none !important;
}

.tree-container.root-drop-active {
  background: rgba(77, 208, 225, 0.08);
}

.hierarchy-row {
  min-height: 30px;
  padding-inline: 0px;
  position: relative;
}

.node-label {
  display: flex;
  align-items: center;
  position: relative;
  padding: 1px 1px 1px 1px;
  border-radius: 6px;
  cursor: grab;
  user-select: none;
  color: rgba(233, 236, 241, 0.8);
  transition: background-color 140ms ease, color 140ms ease;
  width: 100%;
}

.node-label:active {
  cursor: grabbing;
}

.node-label-text {
  flex: 1;
  min-width: 0;
  color: inherit;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  margin-left: 2px;
}

.group-expander-btn {
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  opacity: 0.72;
}

.node-label.is-selected {
  color: #4dd0e1;
}

/* Make selection/active states clearly visible.
   Do not override explicit drop/material/asset highlight backgrounds. */
.node-label.is-selected:not(.drop-inside):not(.drop-after):not(.material-drop-target):not(.asset-drop-target):not(.drop-disabled) {
  background: rgba(77, 208, 225, 0.08);
}

.node-label.is-active {
  color: #fafafa;
}

.node-label.is-active:not(.drop-inside):not(.drop-after):not(.material-drop-target):not(.asset-drop-target):not(.drop-disabled) {
  background: rgba(77, 208, 225, 0.14);
  box-shadow: inset 0 0 0 1px rgba(77, 208, 225, 0.35);
}

.node-label.is-active::before {
  content: '';
  position: absolute;
  left: 0px;
  top: 4px;
  bottom: 4px;
  width: 3px;
  border-radius: 3px;
  background: rgba(77, 208, 225, 0.95);
  opacity: 0.95;
}

.node-label.drop-inside {
  background: rgba(77, 208, 225, 0.12);
}

.node-label.drop-after {
  box-shadow: inset 0 -2px 0 rgba(77, 208, 225, 0.95);
  background: rgba(77, 208, 225, 0.08);
}

.node-label.material-drop-target {
  background: rgba(90, 148, 255, 0.18);
  color: #fafafa;
}

.node-label.asset-drop-target {
  background: rgba(77, 208, 225, 0.12);
  color: #fafafa;
}

.node-label.drop-disabled {
  background: rgba(244, 67, 54, 0.1);
}


.tree-node-trailing {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  min-width: 24px;
  transition: opacity 120ms ease;
}


.visibility-btn {
  margin-right: 0;
  color: rgba(233, 236, 241, 0.58);
  transition: color 120ms ease;

  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

.node-label:hover .tree-node-trailing .visibility-btn,
.tree-node-trailing:hover .visibility-btn,
.tree-node-trailing:focus-within .visibility-btn {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}
.visibility-btn.is-hidden {
  color: rgba(233, 236, 241, 0.38);
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.visibility-btn.is-visible {
  color: rgba(233, 236, 241, 0.9);
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.visibility-btn:disabled {
  color: rgba(233, 236, 241, 0.28);
  cursor: not-allowed;
}

.visibility-btn :deep(.v-icon) {
  font-size: 18px;
}

.selection-lock-btn {
  margin-right: 0;
  color: rgba(233, 236, 241, 0.58);
  transition: color 120ms ease;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

.node-label:hover .tree-node-trailing .selection-lock-btn,
.tree-node-trailing:hover .selection-lock-btn,
.tree-node-trailing:focus-within .selection-lock-btn {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}
.selection-lock-btn.is-locked {
  color: rgba(233, 236, 241, 0.9);
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.selection-lock-btn :deep(.v-icon) {
  font-size: 18px;
}

.node-icon {
  opacity: 0.7;
}

</style>
