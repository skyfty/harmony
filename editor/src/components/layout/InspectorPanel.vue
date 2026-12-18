<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import MaterialPanel from '@/components/inspector/MaterialPanel.vue'
import LightPanel from '@/components/inspector/LightPanel.vue'
import TransformPanel from '@/components/inspector/TransformPanel.vue'
import AssetModelPanel from '@/components/inspector/AssetModelPanel.vue'
import ModelCollisionPanel from '@/components/inspector/ModelCollisionPanel.vue'
import WallPanel from '@/components/inspector/WallPanel.vue'
import RoadPanel from '@/components/inspector/RoadPanel.vue'
import FloorPanel from '@/components/inspector/FloorPanel.vue'
import LandformPanel from '@/components/inspector/LandformPanel.vue'
import GuideboardPanel from '@/components/inspector/GuideboardPanel.vue'
import ViewPointPanel from '@/components/inspector/ViewPointPanel.vue'
import AnimationComponentPanel from '@/components/inspector/AnimationComponentPanel.vue'
import SkinComponentPanel from '@/components/inspector/SkinComponentPanel.vue'
import CharacterControllerPanel from '@/components/inspector/CharacterControllerPanel.vue'
import CameraBlockerPanel from '@/components/inspector/CameraBlockerPanel.vue'
import CameraZonePanel from '@/components/inspector/CameraZonePanel.vue'
import GroundAnchorPanel from '@/components/inspector/GroundAnchorPanel.vue'
import GroundCollisionSourcePanel from '@/components/inspector/GroundCollisionSourcePanel.vue'
import ParticleSystemPanel from '@/components/inspector/ParticleSystemPanel.vue'
import WarpGatePanel from '@/components/inspector/WarpGatePanel.vue'
import GroundPanel from '@/components/inspector/GroundPanel.vue'
import WaterPanel from '@/components/inspector/WaterPanel.vue'
import EnvironmentPanel from '@/components/inspector/EnvironmentPanel.vue'
import BehaviorPanel from '@/components/inspector/BehaviorPanel.vue'
import DisplayBoardPanel from '@/components/inspector/DisplayBoardPanel.vue'
import BillboardPanel from '@/components/inspector/BillboardPanel.vue'
import SignboardPanel from '@/components/inspector/SignboardPanel.vue'
import BoundaryWallPanel from '@/components/inspector/BoundaryWallPanel.vue'
import OnlinePanel from '@/components/inspector/OnlinePanel.vue'
import NetworkSyncPanel from '@/components/inspector/NetworkSyncPanel.vue'
import RigidbodyPanel from '@/components/inspector/RigidbodyPanel.vue'
import ColliderMeshPanel from '@/components/inspector/ColliderMeshPanel.vue'
import VehiclePanel from '@/components/inspector/VehiclePanel.vue'
import SteerPanel from '@/components/inspector/SteerPanel.vue'
import LodPanel from '@/components/inspector/LodPanel.vue'
import DeviceAdaptationPanel from '@/components/inspector/DeviceAdaptationPanel.vue'
import GuideRoutePanel from '@/components/inspector/GuideRoutePanel.vue'
import AutoTourPanel from '@/components/inspector/AutoTourPanel.vue'
import PreloadablePanel from '@/components/inspector/PreloadablePanel.vue'
import InstanceLayoutPanel from '@/components/inspector/InstanceLayoutPanel.vue'
import PlanningImagesPanel from '@/components/inspector/PlanningImagesPanel.vue'
import NominatePanel from '@/components/inspector/NominatePanel.vue'
import CouponPanel from '@/components/inspector/CouponPanel.vue'
import ProceduralCityPanel from '@/components/inspector/ProceduralCityPanel.vue'
import CityGeneratorPanel from '@/components/inspector/CityGeneratorPanel.vue'
import GeneralMeshPanel from '@/components/inspector/GeneralMeshPanel.vue'
import HouseRigPanel from '@/components/inspector/HouseRigPanel.vue'
import ProceduralLandscapePanel from '@/components/inspector/ProceduralLandscapePanel.vue'
import LandscapeExclusionZonePanel from '@/components/inspector/LandscapeExclusionZonePanel.vue'
import TerrainFlatteningPanel from '@/components/inspector/TerrainFlatteningPanel.vue'
import { useSceneStore, getRuntimeObject, GROUND_NODE_ID, ENVIRONMENT_NODE_ID, MULTIUSER_NODE_ID } from '@/stores/sceneStore'
import { getNodeIcon } from '@/types/node-icons'
import { findSceneNodeById } from '@/utils/animationClipCatalog'
import { isGeometryType, type BehaviorEventType, type SceneBehavior, type SceneNode, type SceneNodeComponentState } from '@schema/core'
import { isLightweightImportNode } from '@schema/core'
import type { BehaviorActionDefinition } from '@schema/behaviors/definitions'
import { collectAnimationClipCatalog } from '@schema/runtimeAnimationCatalog'
import { resolveCharacterControllerAnimationBindings } from '@schema/characterControllerAnimationRuntime'
import type { MaterialDetailsTarget } from '@/types/material-details'

import {
  BEHAVIOR_COMPONENT_TYPE,
  PARTICLE_SYSTEM_COMPONENT_TYPE,
  WARP_GATE_COMPONENT_TYPE,
  DISPLAY_BOARD_COMPONENT_TYPE,
  BILLBOARD_COMPONENT_TYPE,
  SIGNBOARD_COMPONENT_TYPE,
  BOUNDARY_WALL_COMPONENT_TYPE,
  GUIDEBOARD_COMPONENT_TYPE,
  GUIDE_ROUTE_COMPONENT_TYPE,
  AUTO_TOUR_COMPONENT_TYPE,
  ANIMATION_COMPONENT_TYPE,
  SKIN_COMPONENT_TYPE,
  CHARACTER_CONTROLLER_COMPONENT_TYPE,
  CAMERA_BLOCKER_COMPONENT_TYPE,
  CAMERA_ZONE_COMPONENT_TYPE,
  GROUND_ANCHOR_COMPONENT_TYPE,
  GROUND_COLLISION_SOURCE_COMPONENT_TYPE,
  PRELOADABLE_COMPONENT_TYPE,
  COUPON_COMPONENT_TYPE,
  ONLINE_COMPONENT_TYPE,
  NETWORK_SYNC_COMPONENT_TYPE,
  PLANNING_IMAGES_COMPONENT_TYPE,
  COLLIDER_MESH_COMPONENT_TYPE,
  RIGIDBODY_COMPONENT_TYPE,
  VEHICLE_COMPONENT_TYPE,
  STEER_COMPONENT_TYPE,
  VIEW_POINT_COMPONENT_TYPE,
  WALL_COMPONENT_TYPE,
  WATER_COMPONENT_TYPE,
  NOMINATE_COMPONENT_TYPE,
  componentManager,
  type ColliderType,
  type CharacterControllerComponentProps,
  FLOOR_COMPONENT_TYPE,
  LANDFORM_COMPONENT_TYPE,
  MODEL_COLLISION_COMPONENT_TYPE,
  resolveModelCollisionComponentPropsFromNode,
  
  LOD_COMPONENT_TYPE,
  DEVICE_ADAPTATION_COMPONENT_TYPE,
  PROCEDURAL_CITY_COMPONENT_TYPE,
  CITY_GENERATOR_COMPONENT_TYPE,
  GENERAL_MESH_COMPONENT_TYPE,
  HOUSE_RIG_COMPONENT_TYPE,
  PROCEDURAL_LANDSCAPE_COMPONENT_TYPE,
  LANDSCAPE_EXCLUSION_ZONE_COMPONENT_TYPE,
  TERRAIN_FLATTENING_COMPONENT_TYPE,
} from '@schema/components'

type BehaviorDetailsPayload = {
  mode: 'create' | 'edit'
  action: BehaviorEventType
  sequence: SceneBehavior[]
  actions: BehaviorActionDefinition[]
  sequenceId: string
  nodeId: string | null
}
const props = defineProps<{
  floating?: boolean
}>()


const emit = defineEmits<{
  (event: 'collapse'): void
  (event: 'toggle-placement'): void
  (event: 'open-material-details', payload: MaterialDetailsTarget): void
  (event: 'close-material-details'): void
  (event: 'open-vehicle-wheel-details', payload: { id: string }): void
  (event: 'close-vehicle-wheel-details'): void
  (event: 'open-suspension-editor'): void
  (event: 'close-suspension-editor'): void
  (event: 'open-scene-collider-editor'): void
  (event: 'open-behavior-details', payload: BehaviorDetailsPayload): void
  (event: 'close-behavior-details'): void
}>()

const sceneStore = useSceneStore()
const {
  selectedNode,
  selectedNodeId,
  selectedGuideRouteStop,
  guideRouteStopSelectionRequestId,
  activeTool,
} = storeToRefs(sceneStore)

const nodeName = ref('')
const materialDetailsTarget = ref<MaterialDetailsTarget | null>(null)
const activeNodeMaterialId = computed<string | null>({
  get: () => materialDetailsTarget.value?.kind === 'nodeMaterial'
    ? materialDetailsTarget.value.materialId
    : null,
  set: (value) => {
    if (!value) {
      if (materialDetailsTarget.value?.kind === 'nodeMaterial') {
        materialDetailsTarget.value = null
      }
      return
    }
    if (!selectedNodeId.value) {
      return
    }
    materialDetailsTarget.value = {
      kind: 'nodeMaterial',
      nodeId: selectedNodeId.value,
      materialId: value,
    }
  },
})
const activeHouseRigPartKey = computed<string | null>({
  get: () => materialDetailsTarget.value?.kind === 'houseRigPart'
    ? materialDetailsTarget.value.partKey
    : null,
  set: (value) => {
    if (!value) {
      if (materialDetailsTarget.value?.kind === 'houseRigPart') {
        materialDetailsTarget.value = null
      }
      return
    }
    const nodeId = selectedNodeId.value
    const componentId = materialDetailsTarget.value?.kind === 'houseRigPart'
      ? materialDetailsTarget.value.componentId
      : selectedNode.value?.components?.[HOUSE_RIG_COMPONENT_TYPE]?.id ?? ''
    if (!nodeId || !componentId) {
      return
    }
    materialDetailsTarget.value = {
      kind: 'houseRigPart',
      nodeId,
      componentId,
      partKey: value,
    }
  },
})
const vehicleWheelDetailsTargetId = ref<string | null>(null)
const suspensionEditorActive = ref(false)
const behaviorDetailsActive = ref(false)
const panelCardRef = ref<HTMLElement | { $el: HTMLElement } | null>(null)
const floating = computed(() => props.floating ?? false)
const placementIcon = computed(() => (floating.value ? 'mdi-dock-left' : 'mdi-arrow-expand'))
const placementTitle = computed(() => (floating.value ? 'Dock to left' : 'Float panel'))

const isLightNode = computed(() => selectedNode.value?.nodeType === 'Light')
const isGroundRoot = computed(() => selectedNode.value?.id === GROUND_NODE_ID)
const isEnvironmentNode = computed(() => selectedNode.value?.id === ENVIRONMENT_NODE_ID)
const isMultiuserNode = computed(() => selectedNode.value?.id === MULTIUSER_NODE_ID)
const isNominateNode = computed(() =>
  Boolean(selectedNode.value?.components?.[NOMINATE_COMPONENT_TYPE]),
)
const hasHouseRigComponent = computed(() =>
  Boolean(selectedNode.value?.components?.[HOUSE_RIG_COMPONENT_TYPE]),
)
const isRegionNode = computed(() => selectedNode.value?.dynamicMesh?.type === 'Region')
const isGroundNode = computed(() => selectedNode.value?.dynamicMesh?.type === 'Ground')
// Lightweight imported model nodes mirror the source asset tree and only expose
// material / transform / visibility editing.
const isLightweightImportModelNode = computed(() => isLightweightImportNode(selectedNode.value))
/**
 * Nodes that reference a single node inside an imported model asset may always
 * edit an inline material override, even when the lightweight marker is missing
 * (documents saved by older builds).
 */
function nodeSupportsImportedMaterialEdit(node: SceneNode | null | undefined): boolean {
  if (!node) {
    return false
  }
  if (isLightweightImportNode(node)) {
    return true
  }
  const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : ''
  const objectPath = node.importMetadata?.objectPath
  return Boolean(assetId) && Array.isArray(objectPath) && objectPath.length > 0
}
function isImportedModelOverrideNode(node: { nodeType?: string; sourceAssetId?: string; dynamicMesh?: unknown } | null | undefined): boolean {
  return Boolean(
    node
    && node.nodeType === 'Group'
    && typeof node.sourceAssetId === 'string'
    && node.sourceAssetId.trim().length > 0
    && !node.dynamicMesh,
  )
}
const showMaterialPanel = computed(
  () =>
    !isLightNode.value &&
    !isMultiuserNode.value &&
    !isNominateNode.value &&
    !hasHouseRigComponent.value &&
    !isRegionNode.value &&
    (
      isGroundNode.value
      || (selectedNode.value?.materials?.length ?? 0) > 0
      || isImportedModelOverrideNode(selectedNode.value)
      || nodeSupportsImportedMaterialEdit(selectedNode.value)
    ),
)
const showTransformPanel = computed(() => {
  return selectedNode.value?.id !== GROUND_NODE_ID && 
  selectedNode.value?.id !== MULTIUSER_NODE_ID &&
  selectedNode.value?.id !== ENVIRONMENT_NODE_ID &&
  !isNominateNode.value
})

const showAssetModelPanel = computed(() => {
  const assetId = selectedNode.value?.sourceAssetId
  if (!assetId || isLightweightImportModelNode.value) {
    return false
  }
  const asset = sceneStore.getAsset(assetId)
  return Boolean(asset && (asset.type === 'model' || asset.type === 'mesh'))
})

const showAddComponentButton = computed(() => {
  if (isLightweightImportModelNode.value) {
    return false
  }
  return selectedNode.value?.id !== ENVIRONMENT_NODE_ID &&
  selectedNode.value?.id !== MULTIUSER_NODE_ID
})

const showRoadPanel = computed(() => selectedNode.value?.dynamicMesh?.type === 'Road')

const nodeComponents = computed<SceneNodeComponentState[]>(() =>
  Object.values(selectedNode.value?.components ?? {}).filter(
    (entry): entry is SceneNodeComponentState => Boolean(entry),
  ),
)
const hasBehaviorComponent = computed(() =>
  nodeComponents.value.some((component) => component.type === BEHAVIOR_COMPONENT_TYPE),
)
const availableComponents = computed(() => {
  const node = selectedNode.value
  if (!node) {
    return []
  }
  const existingTypes = new Set(Object.keys(node.components ?? {}))
  return componentManager
    .listDefinitions()
    .filter((definition) =>
      definition.canAttach(node)
      && !existingTypes.has(definition.type)
      && definition.type !== 'warpGate'
      && definition.type !== 'effect',
    )
})
function computeDefaultExpandedPanels() {
  const node = selectedNode.value
  const panels: string[] = []

  if (node?.id === ENVIRONMENT_NODE_ID) {
    panels.push('environment')
  } else if (node?.id === GROUND_NODE_ID) {
    panels.push('ground')
  } else if (node?.nodeType === 'Light') {
    panels.push('light')
  }

  const hasComponents = Object.keys(node?.components ?? {}).length > 0
  if (hasComponents || !node) {
    panels.push('components')
  }

  // Imported model nodes host the "expand / collapse lightweight children"
  // action inside the Model Asset panel.
  const importedModelAssetId = typeof node?.sourceAssetId === 'string' ? node.sourceAssetId.trim() : ''
  if (importedModelAssetId && !node?.dynamicMesh) {
    const importedAsset = sceneStore.getAsset(importedModelAssetId)
    if (importedAsset && (importedAsset.type === 'model' || importedAsset.type === 'mesh')) {
      panels.push('asset-model')
    }
  }

  const shouldShowMaterial =
    (!node?.nodeType || (node?.nodeType !== 'Light' && (node?.materials?.length ?? 0) > 0)) &&
    (!node?.nodeType || node.nodeType !== 'Light') &&
    !Boolean(node?.components?.[NOMINATE_COMPONENT_TYPE]) &&
    !Boolean(node?.components?.[HOUSE_RIG_COMPONENT_TYPE]) &&
    node?.dynamicMesh?.type !== 'Region'
  if (
    !Boolean(node?.components?.[HOUSE_RIG_COMPONENT_TYPE])
    && (shouldShowMaterial || isImportedModelOverrideNode(node) || nodeSupportsImportedMaterialEdit(node))
    && node?.id !== GROUND_NODE_ID
  ) {
    panels.push('material')
  }

  if (node?.dynamicMesh?.type === 'Road') {
    panels.push('road')
  }

  Object.values(node?.components ?? {}).forEach((component) => {
    if (component?.type) {
      // GuideRoutePanel owns the "guide-route" panel value so opening a
      // GuideRoute node exposes its route legs and stops by default.
      panels.push(component.type === GUIDE_ROUTE_COMPONENT_TYPE ? 'guide-route' : component.type)
    }
  })

  return Array.from(new Set(panels))
}

const expandedPanels = ref<string[]>(computeDefaultExpandedPanels())
const inspectorIcon = computed(() =>
  getNodeIcon({
    nodeType: selectedNode.value?.nodeType ?? null,
    lightType: selectedNode.value?.light?.type ?? null,
    hasChildren: Boolean(selectedNode.value?.children?.length),
    dynamicMeshType: selectedNode.value?.dynamicMesh?.type ?? null,
  }),
)

watch(
  selectedNode,
  (node) => {
    if (!node) {
      nodeName.value = ''
      return
    }
    if (nodeName.value !== node.name) {
      nodeName.value = node.name
    }
  },
  { immediate: true },
)

function handleNameUpdate(value: string) {
  if (!selectedNodeId.value) return
  if (isLightweightImportModelNode.value) {
    // Lightweight nodes keep the name of their source asset node.
    nodeName.value = selectedNode.value?.name ?? ''
    return
  }
  nodeName.value = value
  const trimmed = value.trim()
  if (!trimmed) {
    nodeName.value = selectedNode.value?.name ?? ''
    return
  }
  if (trimmed === selectedNode.value?.name) {
    return
  }
  sceneStore.renameNode(selectedNodeId.value, trimmed)
}

function handleOpenNodeMaterialDetails(id: string) {
  const nodeId = selectedNodeId.value
  if (!nodeId) {
    return
  }
  const target: MaterialDetailsTarget = {
    kind: 'nodeMaterial',
    nodeId,
    materialId: id,
  }
  materialDetailsTarget.value = target
  emit('open-material-details', target)
}

function handleOpenHouseRigMaterialDetails(target: MaterialDetailsTarget) {
  materialDetailsTarget.value = target
  emit('open-material-details', target)
}

function closeMaterialDetails(options: { silent?: boolean; force?: boolean } = {}) {
  const hadTarget = materialDetailsTarget.value !== null
  materialDetailsTarget.value = null
  if ((hadTarget || options.force) && !options.silent) {
    emit('close-material-details')
  }
}

function handleMaterialPanelRequestCloseDetails() {
  closeMaterialDetails({ force: true })
}

function handleOpenVehicleWheelDetails(payload: { id: string }) {
  vehicleWheelDetailsTargetId.value = payload.id
  emit('open-vehicle-wheel-details', payload)
}

function closeVehicleWheelDetails(options: { silent?: boolean; force?: boolean } = {}) {
  const hadTarget = vehicleWheelDetailsTargetId.value !== null
  vehicleWheelDetailsTargetId.value = null
  if ((hadTarget || options.force) && !options.silent) {
    emit('close-vehicle-wheel-details')
  }
}

function handleOpenVehicleSuspensionEditor() {
  suspensionEditorActive.value = true
  emit('open-suspension-editor')
}

function closeVehicleSuspensionEditor(options: { silent?: boolean; force?: boolean } = {}) {
  const wasActive = suspensionEditorActive.value
  suspensionEditorActive.value = false
  if ((wasActive || options.force) && !options.silent) {
    emit('close-suspension-editor')
  }
}

function handleVehiclePanelRequestCloseWheelDetails() {
  closeVehicleWheelDetails({ force: true })
}


function handleOpenSceneColliderEditor() {
  emit('open-scene-collider-editor')
}

function handleOpenBehaviorDetails(payload: BehaviorDetailsPayload) {
  behaviorDetailsActive.value = true
  emit('open-behavior-details', payload)
}

function closeBehaviorDetails(options: { silent?: boolean } = {}) {
  if (!behaviorDetailsActive.value) {
    return
  }
  behaviorDetailsActive.value = false
  if (!options.silent) {
    emit('close-behavior-details')
  }
}

function getPanelRect(): DOMRect | null {
  const target = panelCardRef.value
  if (!target) {
    return null
  }
  const element = '$el' in target ? (target.$el as HTMLElement | null) : (target as HTMLElement | null)
  return element?.getBoundingClientRect() ?? null
}

watch(showMaterialPanel, (visible) => {
  if (!visible) {
    closeMaterialDetails()
  }
})

watch(hasBehaviorComponent, (present) => {
  if (!present) {
    closeBehaviorDetails()
  }
})

watch(selectedNodeId, () => {
  closeMaterialDetails()
  closeVehicleWheelDetails()
  closeVehicleSuspensionEditor({ force: true })
  closeBehaviorDetails()
})

watch(
  selectedNode,
  (node) => {
    if (!node) {
      return
    }
    if (node.components?.[MODEL_COLLISION_COMPONENT_TYPE]) {
      return
    }
    if (!resolveModelCollisionComponentPropsFromNode(node)) {
      return
    }
    sceneStore.addNodeComponent(node.id, MODEL_COLLISION_COMPONENT_TYPE)
  },
  { immediate: true },
)

defineExpose({
  getPanelRect,
  closeMaterialDetails,
  closeVehicleWheelDetails,
  closeVehicleSuspensionEditor,
  closeBehaviorDetails,
})

watch(selectedNodeId, () => {
  expandedPanels.value = computeDefaultExpandedPanels()
}, { immediate: true })

watch([selectedGuideRouteStop, guideRouteStopSelectionRequestId], ([selection]) => {
  if (!selection) {
    return
  }
  const next = new Set(expandedPanels.value)
  next.add('components')
  next.add('guide-route')
  expandedPanels.value = Array.from(next)
})

watch(
  nodeComponents,
  (components, previous) => {
    const currentSet = new Set(expandedPanels.value)
    let changed = false
    const componentTypes = components.map((component) => component.type)
    const previousTypes = (previous ?? []).map((component) => component.type)

    componentTypes.forEach((type) => {
      if (type && !currentSet.has(type)) {
        currentSet.add(type)
        changed = true
      }
    })

    previousTypes.forEach((type) => {
      if (!type) {
        return
      }
      if (!componentTypes.includes(type) && currentSet.has(type)) {
        currentSet.delete(type)
        changed = true
      }
    })

    const defaults = new Set(['transform'])
    if ((components.length > 0) || !selectedNode.value) {
      defaults.add('components')
    }
    if (selectedNode.value?.id === GROUND_NODE_ID) {
      defaults.add('ground')
      defaults.add('ground-terrain')
    } else if (selectedNode.value?.nodeType === 'Light') {
      defaults.add('light')
    }
    const materialVisible =
      !isLightNode.value &&
      !isRegionNode.value &&
      !hasHouseRigComponent.value &&
      (
        (selectedNode.value?.materials?.length ?? 0) > 0
        || isImportedModelOverrideNode(selectedNode.value)
        || nodeSupportsImportedMaterialEdit(selectedNode.value)
      )
    if (materialVisible) {
      defaults.add('material')
    }

    if (selectedNode.value?.dynamicMesh?.type === 'Road') {
      defaults.add('road')
    }

    defaults.forEach((key) => currentSet.add(key))

    if (changed) {
      expandedPanels.value = Array.from(currentSet)
    }
  },
  { deep: true }
)

watch(showMaterialPanel, (visible) => {
  const next = new Set(expandedPanels.value)
  let changed = false
  if (visible) {
    if (!next.has('material')) {
      next.add('material')
      changed = true
    }
  } else if (next.has('material')) {
    next.delete('material')
    changed = true
  }
  if (changed) {
    expandedPanels.value = Array.from(next)
  }
})


function handleAddComponent(type: string) {
  if (!selectedNode.value) {
    return
  }
  if (type !== RIGIDBODY_COMPONENT_TYPE && type !== CHARACTER_CONTROLLER_COMPONENT_TYPE) {
    // For components without custom post-processing, just add and return.
    sceneStore.addNodeComponent(selectedNode.value.id, type)
    return
  }

  if (type === CHARACTER_CONTROLLER_COMPONENT_TYPE) {
    const result = sceneStore.addNodeComponent<typeof CHARACTER_CONTROLLER_COMPONENT_TYPE>(selectedNode.value.id, CHARACTER_CONTROLLER_COMPONENT_TYPE)
    if (!result?.created) {
      return
    }
    applyCharacterControllerAnimationBindings(result.component.id)
    return
  }

  const result = sceneStore.addNodeComponent<typeof RIGIDBODY_COMPONENT_TYPE>(selectedNode.value.id, RIGIDBODY_COMPONENT_TYPE)
  if (!result || !result.created) {
    return
  }
  const created = result.component
  const preferredColliderType = resolvePreferredRigidbodyColliderType(selectedNode.value.nodeType)
  if (!preferredColliderType || created.props.colliderType === preferredColliderType) {
    return
  }
  sceneStore.updateNodeComponentProps(selectedNode.value.id, created.id, { colliderType: preferredColliderType })
}

function applyCharacterControllerAnimationBindings(componentId: string) {
  const node = selectedNode.value
  if (!node) {
    return
  }
  const component = node.components?.[CHARACTER_CONTROLLER_COMPONENT_TYPE] as SceneNodeComponentState<{
    targetNodeId: CharacterControllerComponentProps['targetNodeId']
    animationBindings: CharacterControllerComponentProps['animationBindings']
  }> | undefined
  if (!component) {
    return
  }
  const targetNodeId = component.props?.targetNodeId?.trim() ?? ''
  if (!targetNodeId) {
    return
  }
  const targetNode = findSceneNodeById([node], targetNodeId)
  if (!targetNode) {
    return
  }
  const runtimeObject = getRuntimeObject(targetNodeId)
  if (!runtimeObject) {
    return
  }
  const clipCatalog = collectAnimationClipCatalog(runtimeObject)
  if (!clipCatalog.length) {
    return
  }
  const animationBindings = resolveCharacterControllerAnimationBindings(clipCatalog.map((entry) => entry.value))
  if (!animationBindings.some((binding) => binding.clipName)) {
    return
  }
  sceneStore.updateNodeComponentProps(node.id, componentId, {
    animationBindings,
  })
}

function resolvePreferredRigidbodyColliderType(nodeType: string | null | undefined): ColliderType | null {
  if (!nodeType) {
    return null
  }
  if (nodeType === 'Sphere') {
    return 'sphere'
  }
  if (isGeometryType(nodeType)) {
    return 'convex'
  }
  return null
}

function ensureTransformPanelExpanded() {
  if (expandedPanels.value.includes('transform')) {
    return
  }
  expandedPanels.value = [...expandedPanels.value, 'transform']
}

watch(
  activeTool,
  (tool) => {
    if (tool !== 'select') {
      ensureTransformPanelExpanded()
    }
  },
  { immediate: true }
)

watch(
  expandedPanels,
  () => {
    if (activeTool.value !== 'select') {
      ensureTransformPanelExpanded()
    }
  },
  { deep: true }
)

</script>

<template>
  <v-card
    ref="panelCardRef"
    :class="['panel-card', { 'is-floating': floating } ]"
    :elevation="floating ? 12 : 4"
  >
    <v-toolbar density="compact" title="Inspector" class="panel-toolbar" height="40px">
      <v-spacer />
      <v-btn
        class="placement-toggle"
        variant="text"
        size="small"
        :icon="placementIcon"
        :title="placementTitle"
        @click="emit('toggle-placement')"
      />
      <v-btn icon="mdi-window-minimize"  size="small" variant="text" @click="emit('collapse')" />
    </v-toolbar>
    <v-divider />
    <div class="panel-content">
      <div class="panel-body" v-if="selectedNode">
          <div style="display: flex; align-items: center; gap: 0.2rem; padding: 0.2rem 0.7rem;">
            <v-icon color="primary" size="40">{{ inspectorIcon }}</v-icon>
            <v-text-field
              :model-value="nodeName"
              variant="solo"
              density="compact"
              hide-details
              :readonly="isLightweightImportModelNode"
              @update:modelValue="handleNameUpdate"
            />
          </div>

          <v-expansion-panels
            v-model="expandedPanels"
            multiple
            variant="accordion"
            class="inspector-panels"
          >
          <AssetModelPanel v-if="showAssetModelPanel" />
          <InstanceLayoutPanel v-if="showAssetModelPanel" />
          <TransformPanel v-if="showTransformPanel"/>
          <LightPanel v-if="isLightNode"/>
          <MaterialPanel
            v-else-if="showMaterialPanel"
            v-model:active-node-material-id="activeNodeMaterialId"
            @open-details="handleOpenNodeMaterialDetails"
            @close-details="handleMaterialPanelRequestCloseDetails"
          />
          <RoadPanel v-if="showRoadPanel" />
          <GroundPanel v-if="isGroundRoot" />
          <EnvironmentPanel v-if="isEnvironmentNode" />

          <div v-if="nodeComponents.length" class="component-list">
            <div v-for="component in nodeComponents" :key="component.id" class="component-entry" >
              <DisplayBoardPanel v-if="component.type === DISPLAY_BOARD_COMPONENT_TYPE" />
              <BillboardPanel v-else-if="component.type === BILLBOARD_COMPONENT_TYPE" />
              <SignboardPanel v-else-if="component.type === SIGNBOARD_COMPONENT_TYPE" />
              <BoundaryWallPanel v-else-if="component.type === BOUNDARY_WALL_COMPONENT_TYPE" />
              <GuideboardPanel v-else-if="component.type === GUIDEBOARD_COMPONENT_TYPE" />
              <ViewPointPanel v-else-if="component.type === VIEW_POINT_COMPONENT_TYPE" />
              <OnlinePanel v-else-if="component.type === ONLINE_COMPONENT_TYPE" />
              <NetworkSyncPanel v-else-if="component.type === NETWORK_SYNC_COMPONENT_TYPE" />
              <AnimationComponentPanel v-else-if="component.type === ANIMATION_COMPONENT_TYPE" />
              <SkinComponentPanel v-else-if="component.type === SKIN_COMPONENT_TYPE" />
              <CharacterControllerPanel v-else-if="component.type === CHARACTER_CONTROLLER_COMPONENT_TYPE" />
              <CameraBlockerPanel v-else-if="component.type === CAMERA_BLOCKER_COMPONENT_TYPE" />
              <CameraZonePanel v-else-if="component.type === CAMERA_ZONE_COMPONENT_TYPE" />
              <GroundAnchorPanel v-else-if="component.type === GROUND_ANCHOR_COMPONENT_TYPE" />
              <GroundCollisionSourcePanel
                v-else-if="component.type === GROUND_COLLISION_SOURCE_COMPONENT_TYPE"
              />
              <PreloadablePanel v-else-if="component.type === PRELOADABLE_COMPONENT_TYPE" />
              <CouponPanel v-else-if="component.type === COUPON_COMPONENT_TYPE" />
              <PlanningImagesPanel v-else-if="component.type === PLANNING_IMAGES_COMPONENT_TYPE" />
              <ParticleSystemPanel v-else-if="component.type === PARTICLE_SYSTEM_COMPONENT_TYPE" />
              <WarpGatePanel v-else-if="component.type === WARP_GATE_COMPONENT_TYPE" />
              <RigidbodyPanel
                v-else-if="component.type === RIGIDBODY_COMPONENT_TYPE"
                @open-scene-collider-editor="handleOpenSceneColliderEditor"
              />
              <ColliderMeshPanel
                v-else-if="component.type === COLLIDER_MESH_COMPONENT_TYPE"
                @open-scene-collider-editor="handleOpenSceneColliderEditor"
              />
              <VehiclePanel
                v-else-if="component.type === VEHICLE_COMPONENT_TYPE"
                @open-wheel-details="handleOpenVehicleWheelDetails"
                @close-wheel-details="handleVehiclePanelRequestCloseWheelDetails"
                @open-suspension-editor="handleOpenVehicleSuspensionEditor"
              />
              <SteerPanel v-else-if="component.type === STEER_COMPONENT_TYPE" />
              <FloorPanel v-else-if="component.type === FLOOR_COMPONENT_TYPE" />
              <LandformPanel v-else-if="component.type === LANDFORM_COMPONENT_TYPE" />
              <ModelCollisionPanel v-else-if="component.type === MODEL_COLLISION_COMPONENT_TYPE" />
              <LodPanel v-else-if="component.type === LOD_COMPONENT_TYPE" />
              <DeviceAdaptationPanel v-else-if="component.type === DEVICE_ADAPTATION_COMPONENT_TYPE" />
              <GuideRoutePanel v-else-if="component.type === GUIDE_ROUTE_COMPONENT_TYPE" />
              <AutoTourPanel v-else-if="component.type === AUTO_TOUR_COMPONENT_TYPE" />
              <NominatePanel v-else-if="component.type === NOMINATE_COMPONENT_TYPE" />
              <WallPanel v-else-if="component.type === WALL_COMPONENT_TYPE" />
              <WaterPanel v-else-if="component.type === WATER_COMPONENT_TYPE" />
              <ProceduralCityPanel v-else-if="component.type === PROCEDURAL_CITY_COMPONENT_TYPE" />
              <CityGeneratorPanel v-else-if="component.type === CITY_GENERATOR_COMPONENT_TYPE" />
              <GeneralMeshPanel v-else-if="component.type === GENERAL_MESH_COMPONENT_TYPE" />
              <HouseRigPanel
                v-else-if="component.type === HOUSE_RIG_COMPONENT_TYPE"
                v-model:active-material-key="activeHouseRigPartKey"
                @open-details="handleOpenHouseRigMaterialDetails"
              />
              <ProceduralLandscapePanel v-else-if="component.type === PROCEDURAL_LANDSCAPE_COMPONENT_TYPE" />
              <LandscapeExclusionZonePanel
                v-else-if="component.type === LANDSCAPE_EXCLUSION_ZONE_COMPONENT_TYPE"
              />
              <TerrainFlatteningPanel
                v-else-if="component.type === TERRAIN_FLATTENING_COMPONENT_TYPE"
              />
              <BehaviorPanel
                v-else-if="component.type === BEHAVIOR_COMPONENT_TYPE"
                @open-details="handleOpenBehaviorDetails"
              />
            </div>
          </div>

          <div class="component-actions" v-if="showAddComponentButton">
            <v-menu location="top" origin="auto" transition="null" v-if="availableComponents.length">
              <template #activator="{ props }">
                <v-btn v-bind="props"
                      size="small" prepend-icon="mdi-plus">
                  Add Component
                </v-btn>
              </template>
              <v-list density="compact"  class="menu-list">
                <v-list-item
                  v-for="definition in availableComponents"
                  :key="definition.type"
                  :value="definition.type"
                  @click="handleAddComponent(definition.type)"
                >
                  <v-list-item-title>{{ definition.label }}</v-list-item-title>
                </v-list-item>
              </v-list>
            </v-menu>
            <v-btn
              v-else
              size="small"
              prepend-icon="mdi-check"
              disabled
            >
              All Components Added
            </v-btn>
          </div>
          </v-expansion-panels>
        </div>
        <div v-else class="placeholder">
          <div class="placeholder-inner">
            <v-icon color="primary" size="48">mdi-magnify</v-icon>
            <div class="placeholder-title">No object selected</div>
            <div class="placeholder-subtitle">Select an object in the scene to view and edit its properties.</div>
            <div class="placeholder-hint">Tip: press V to switch to the selection tool.</div>
          </div>
        </div>
    </div>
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
  position: relative;
}

.panel-card.is-floating {
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.35);
}

.panel-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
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

.panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 0.2rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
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


.inspector-panels {
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.04);
  background-color: rgba(14, 16, 18, 0.35);
}

.inspector-panels :deep(.v-expansion-panel-title) {
  font-size: 0.8rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  min-height: 34px;
  padding-block: 2px;
  padding: 0 10px;
}

.v-expansion-panel--active > .v-expansion-panel-title:not(.v-expansion-panel-title--static) {
  min-height: 34px;
}
.inspector-panels :deep(.v-expansion-panel-text__wrapper) {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 8px 10px 16px;
}

.component-list {
  
  width: 100%;
}

.component-header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.component-icon {
  color: #8ab4f8;
}

.component-name {
  font-weight: 600;
  letter-spacing: 0.02em;
}

.component-body {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.component-fields {
  display: grid;
  gap: 0.4rem;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
}

.component-actions {
  margin-top: 1rem;
  margin-bottom: 1rem;
  display: flex;
  justify-content: flex-start;
}

.component-empty {
  color: rgba(233, 236, 241, 0.7);
  font-size: 0.85rem;
  padding: 0.4rem 0;
}

.component-placeholder {
  color: rgba(233, 236, 241, 0.6);
  font-style: italic;
  font-size: 0.85rem;
}


.menu-list {
  padding: 6px 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.menu-list :deep(.v-list-item) {
  min-height: 26px;
  border-radius: 8px;
  padding-inline: 12px;
  transition: background-color 160ms ease;
}

.menu-list :deep(.v-list-item:hover) {
  background-color: rgba(255, 255, 255, 0.08);
}

.placeholder {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.placeholder-inner {
  text-align: center;
  color: rgba(233, 236, 241, 0.7);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
}

.placeholder-title {
  font-weight: 600;
  font-size: 0.95rem;
  color: #e9ecf1;
}

.placeholder-subtitle {
  font-size: 0.86rem;
  color: rgba(233, 236, 241, 0.72);
}

.placeholder-hint {
  font-size: 0.78rem;
  color: rgba(233, 236, 241, 0.6);
  background: rgba(255, 255, 255, 0.02);
  padding: 6px 10px;
  border-radius: 6px;
  margin-top: 6px;
}
</style>
