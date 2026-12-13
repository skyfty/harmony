import { computed, reactive, ref, shallowRef, watch } from 'vue'
import * as THREE from 'three'
import { useSceneStore } from '@/stores/sceneStore'
import { useAssetCacheStore } from '@/stores/assetCacheStore'
import { findSceneNode } from '@/components/editor/sceneUtils'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  COLLIDER_METADATA_KEY,
  RIGIDBODY_COMPONENT_TYPE,
  DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_CONFIG,
  DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_LEVEL,
  clampColliderConvexDecompositionConfig,
  clampRigidbodyComponentProps,
  type ColliderComponentMetadata,
  type ColliderComponentProps,
  type ColliderConvexDecompositionConfig,
  type ColliderConvexDecompositionCustomConfig,
  type ColliderConvexDecompositionLevel,
  type ColliderConvexSimplifyConfig,
  type ColliderPhysicsShape,
  type RigidbodyComponentProps,
} from '@schema/components'
import type { SceneNode, SceneNodeComponentState } from '@schema/core'
import {
  buildExportConvexShape,
  buildRigidbodySamplingObject,
  buildSceneNodeLookup,
  buildSceneNodeWorldTransformMap,
  findGroundNode,
  mergeColliderMetadata,
  resolveColliderSamplingNode,
  type SceneNodeWorldTransform,
} from '@/utils/rigidbodyShapeBuild'
import {
  buildStaticMeshShapeFromObject,
  isDegenerateConvexRigidbodyShape,
  shouldUseExactFlatFloorCollider,
} from '@/utils/rigidbodySurfaceCollision'
import {
  applyEditableColliderShape,
  buildColliderMetadataPayload,
  buildConvexShapeOverlay,
  buildDefaultColliderShape,
  constrainColliderGroupTransform,
  convertColliderMetadataShape,
  createColliderGeometryForKind,
  disposeColliderGeometry,
  normalizeColliderKind,
  resolveColliderScaleFactors,
  updateEditableColliderStateFromGroup,
  type ColliderShapeKind,
  type ConvertedEditableColliderShape,
  type EditableColliderShape,
} from '@/utils/rigidbodyColliderEdit'
import { composeColliderFrameMatrix } from '@/utils/rigidbodyCollider'

export type ColliderTransformMode = 'translate' | 'rotate' | 'scale'

type ColliderSceneEditorOptions = {
  getOverlayParent: () => THREE.Object3D | null
  getTargetObject: (nodeId: string) => THREE.Object3D | null
  onActiveChange?: (active: boolean) => void
  onTransformModeChange?: (mode: ColliderTransformMode) => void
}

type ConvexShapeState = {
  shape: ColliderPhysicsShape
  convexSimplify?: ColliderConvexSimplifyConfig
  convexDecomposition?: ColliderConvexDecompositionConfig
}

const COLLIDER_FRAME_NAME = '__HarmonyRigidbodyColliderFrame'
const COLLIDER_PREVIEW_NAME = '__HarmonyRigidbodyColliderPreview'

function normalizeScaleComponent(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.abs(value) : 1
  return Math.max(1e-4, numeric || 1)
}

export function useColliderSceneEditor(options: ColliderSceneEditorOptions) {
  const sceneStore = useSceneStore()

  const active = ref(false)
  const ready = ref(false)
  const error = ref<string | null>(null)
  const nodeLabel = ref('')
  const colliderKind = ref<ColliderShapeKind>('convex')
  const convexDetailLevel = ref<ColliderConvexDecompositionLevel>(
    DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_LEVEL,
  )
  const convexDecompositionConfig = ref<ColliderConvexDecompositionCustomConfig>(
    clampColliderConvexDecompositionConfig(DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_CONFIG),
  )
  const transformMode = ref<ColliderTransformMode>('translate')
  const colliderDimensions = reactive({ x: 1, y: 1, z: 1 })
  const colliderOffset = reactive({ x: 0, y: 0, z: 0 })
  const colliderRotation = reactive({ x: 0, y: 0, z: 0 })
  const canTransform = computed(() => ready.value && colliderKind.value !== 'convex')

  const selectedNode = computed(() => sceneStore.selectedNode)
  const colliderComponent = computed<SceneNodeComponentState<ColliderComponentProps> | null>(() => {
    const components = selectedNode.value?.components
    const rigidbody = components?.[RIGIDBODY_COMPONENT_TYPE] as
      | SceneNodeComponentState<RigidbodyComponentProps>
      | undefined
    if (rigidbody) {
      return rigidbody
    }
    const colliderMesh = components?.[COLLIDER_MESH_COMPONENT_TYPE]
    return (colliderMesh as SceneNodeComponentState<ColliderComponentProps> | undefined) ?? null
  })
  const colliderComponentType = computed(() => (
    selectedNode.value?.components?.[RIGIDBODY_COMPONENT_TYPE]
      ? RIGIDBODY_COMPONENT_TYPE
      : selectedNode.value?.components?.[COLLIDER_MESH_COMPONENT_TYPE]
        ? COLLIDER_MESH_COMPONENT_TYPE
        : null
  ))
  const targetNodeId = computed(() => {
    const raw = colliderComponent.value?.props.targetNodeId
    if (typeof raw === 'string' && raw.trim().length) {
      return raw.trim()
    }
    return selectedNode.value?.id ?? null
  })
  const targetNode = computed<SceneNode | null>(() => {
    const id = targetNodeId.value
    if (!id) {
      return null
    }
    return findSceneNode(sceneStore.nodes, id)
  })
  const available = computed(() => {
    void sceneStore.sceneGraphStructureVersion
    void sceneStore.sceneNodePropertyVersion
    return Boolean(
      colliderComponent.value?.enabled
      && targetNode.value
      && (targetNode.value.nodeType === 'Group' || options.getTargetObject(targetNode.value.id)),
    )
  })

  let frame: THREE.Group | null = null
  let previewGroup: THREE.Group | null = null
  const previewGroupRef = shallowRef<THREE.Group | null>(null)
  let previewMesh: THREE.Mesh | null = null
  let previewEdges: THREE.LineSegments | null = null
  let convexGeometry: THREE.BufferGeometry | null = null
  let convexShapeState: ConvexShapeState | null = null
  let samplingObject: THREE.Object3D | null = null
  let samplingNode: SceneNode | null = null
  let sourceWorldTransform: SceneNodeWorldTransform | null = null
  let hostWorldTransform: SceneNodeWorldTransform | null = null
  let activeComponentProps: RigidbodyComponentProps | null = null
  let activeNodeId: string | null = null
  let activeComponentId: string | null = null
  let activeComponentType: string | null = null
  let activeMetadata: ColliderComponentMetadata | undefined
  let buildToken = 0
  let convexConfigRegenerateTimer: number | null = null
  const activeScale = new THREE.Vector3(1, 1, 1)
  const activeFrameMatrix = new THREE.Matrix4()

  function replaceConvexGeometry(next: THREE.BufferGeometry | null): void {
    if (convexGeometry && convexGeometry !== previewMesh?.geometry) {
      convexGeometry.dispose()
    }
    convexGeometry = next
  }

  function clearPreviewObjects(): void {
    buildToken += 1
    if (convexConfigRegenerateTimer !== null) {
      window.clearTimeout(convexConfigRegenerateTimer)
      convexConfigRegenerateTimer = null
    }
    if (previewEdges) {
      previewGroup?.remove(previewEdges)
      previewEdges.geometry.dispose()
      ;(previewEdges.material as THREE.Material).dispose?.()
      previewEdges = null
    }
    if (previewMesh) {
      previewGroup?.remove(previewMesh)
      disposeColliderGeometry(previewMesh.geometry, convexGeometry)
      ;(previewMesh.material as THREE.Material).dispose?.()
      previewMesh = null
    }
    if (convexGeometry) {
      convexGeometry.dispose()
      convexGeometry = null
    }
    convexShapeState = null
    if (previewGroup) {
      frame?.remove(previewGroup)
      previewGroup = null
    }
    previewGroupRef.value = null
    if (frame) {
      frame.removeFromParent()
      frame = null
    }
    samplingObject = null
    samplingNode = null
    sourceWorldTransform = null
    hostWorldTransform = null
    activeComponentProps = null
    activeNodeId = null
    activeComponentId = null
    activeComponentType = null
    activeMetadata = undefined
    activeScale.set(1, 1, 1)
    activeFrameMatrix.identity()
    ready.value = false
  }

  function setActive(nextActive: boolean): void {
    if (active.value === nextActive) {
      return
    }
    active.value = nextActive
    options.onActiveChange?.(nextActive)
  }

  function updateState(): void {
    if (!previewGroup) {
      return
    }
    updateEditableColliderStateFromGroup({
      colliderGroup: previewGroup,
      kind: colliderKind.value,
      dimensions: colliderDimensions,
      offset: colliderOffset,
      rotation: colliderRotation,
      convexGeometry,
    })
  }

  function syncStateFromGroup(): void {
    if (!previewGroup) {
      return
    }
    updateEditableColliderStateFromGroup({
      colliderGroup: previewGroup,
      kind: colliderKind.value,
      dimensions: colliderDimensions,
      offset: colliderOffset,
      rotation: colliderRotation,
      convexGeometry,
    })
  }

  function clearPreviewGeometryObjects(): void {
    if (previewEdges) {
      previewGroup?.remove(previewEdges)
      previewEdges.geometry.dispose()
      ;(previewEdges.material as THREE.Material).dispose?.()
      previewEdges = null
    }
    if (previewMesh) {
      previewGroup?.remove(previewMesh)
      disposeColliderGeometry(previewMesh.geometry, convexGeometry)
      ;(previewMesh.material as THREE.Material).dispose?.()
      previewMesh = null
    }
  }

  function rebuildPreviewGeometry(kind: ColliderShapeKind): boolean {
    if (!previewGroup) {
      return false
    }
    clearPreviewGeometryObjects()

    if (kind === 'convex' && !convexGeometry) {
      error.value = 'Unable to build convex collider geometry.'
      return false
    }

    const geometry = createColliderGeometryForKind(kind, convexGeometry)
    if (!geometry) {
      error.value = 'Unable to build collider geometry.'
      return false
    }

    const fillMaterial = new THREE.MeshStandardMaterial({
      color: 0x4cc9f0,
      opacity: 0.2,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    previewMesh = new THREE.Mesh(geometry, fillMaterial)
    previewMesh.name = `${COLLIDER_PREVIEW_NAME}:mesh`
    previewMesh.castShadow = false
    previewMesh.receiveShadow = false
    previewMesh.renderOrder = 500
    previewGroup.add(previewMesh)

    previewEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: 0x4cc9f0 }),
    )
    previewEdges.name = `${COLLIDER_PREVIEW_NAME}:edges`
    previewEdges.renderOrder = 501
    previewGroup.add(previewEdges)
    return true
  }

  function applyShape(shape: EditableColliderShape): void {
    if (!previewGroup) {
      return
    }
    colliderKind.value = shape.kind
    if (!rebuildPreviewGeometry(shape.kind)) {
      return
    }
    if (!previewGroup) {
      return
    }
    applyEditableColliderShape(previewGroup, shape)
    updateState()
    if (shape.kind === 'sphere' && transformMode.value === 'rotate') {
      transformMode.value = 'translate'
    }
    previewGroup.updateMatrixWorld(true)
    options.onTransformModeChange?.(transformMode.value)
    ready.value = true
  }

  function applyConvexShapeState(state: ConvexShapeState): void {
    if (!previewGroup) {
      return
    }
    const overlay = buildConvexShapeOverlay({ shape: state.shape, scale: activeScale })
    if (!overlay) {
      error.value = 'Unable to build convex collider geometry.'
      return
    }
    const previousState = convexShapeState
    convexShapeState = state
    replaceConvexGeometry(overlay.geometry)
    colliderKind.value = 'convex'
    if (!rebuildPreviewGeometry('convex')) {
      convexShapeState = previousState
      return
    }
    if (!previewGroup) {
      return
    }
    previewGroup.position.copy(overlay.offset)
    previewGroup.rotation.set(0, 0, 0)
    previewGroup.scale.set(1, 1, 1)
    previewGroup.updateMatrixWorld(true)
    transformMode.value = 'translate'
    updateState()
    options.onTransformModeChange?.(transformMode.value)
    ready.value = true
  }

  function readStoredConvexState(): ConvexShapeState | null {
    const shape = activeMetadata?.shape
    if (
      !shape
      || (shape.kind !== 'convex' && shape.kind !== 'convex-mesh' && shape.kind !== 'static-mesh')
    ) {
      return null
    }
    if (
      selectedNode.value
      && shouldUseExactFlatFloorCollider(
        selectedNode.value,
        clampRigidbodyComponentProps(readActiveComponentProps() ?? undefined),
      )
      && shape.kind !== 'static-mesh'
      && isDegenerateConvexRigidbodyShape(shape)
    ) {
      return null
    }
    return {
      shape,
      convexSimplify: activeMetadata?.convexSimplify,
      convexDecomposition: activeMetadata?.convexDecomposition,
    }
  }

  async function ensureSamplingObject(): Promise<THREE.Object3D | null> {
    if (samplingObject) {
      return samplingObject
    }
    if (!samplingNode) {
      return null
    }
    const assetCacheStore = useAssetCacheStore()
    const groundNode = findGroundNode(sceneStore.nodes)
    const built = await buildRigidbodySamplingObject(
      samplingNode,
      assetCacheStore,
      groundNode,
      sourceWorldTransform,
    )
    if (!built) {
      return null
    }
    samplingObject = built
    return samplingObject
  }

  async function buildConvexStateFromExportLogic(): Promise<ConvexShapeState | null> {
    const object = await ensureSamplingObject()
    if (!object || !samplingNode) {
      return null
    }
    const props = clampRigidbodyComponentProps(readActiveComponentProps() ?? undefined)
    if (selectedNode.value && shouldUseExactFlatFloorCollider(selectedNode.value, props)) {
      const shape = buildStaticMeshShapeFromObject(object, hostWorldTransform)
      return shape ? { shape } : null
    }
    const built = await buildExportConvexShape({
      samplingObject: object,
      samplingNode,
      nodeScale: { x: activeScale.x, y: activeScale.y, z: activeScale.z },
      sourceWorldTransform,
      hostWorldTransform,
      decompositionLevel: props.convexDecompositionLevel,
      decompositionCustomConfig: props.convexDecompositionConfig,
    })
    if (!built) {
      return null
    }
    return {
      shape: built.shape,
      convexSimplify: built.convexSimplify,
      convexDecomposition: built.convexDecomposition,
    }
  }

  /** Reads the live component props so level changes in either Collider panel are honored. */
  function readActiveComponentProps(): RigidbodyComponentProps | null {
    if (activeNodeId && activeComponentType) {
      const node = sceneStore.getNodeById(activeNodeId)
      const component = node?.components?.[activeComponentType] as
        | SceneNodeComponentState<ColliderComponentProps>
        | undefined
      if (component?.props) {
        return clampRigidbodyComponentProps(component.props)
      }
    }
    return activeComponentProps
  }

  function invalidateConvexShape(): void {
    convexShapeState = null
  }

  function handleConvexDetailChange(level: ColliderConvexDecompositionLevel | null): void {
    if (!level || level === convexDetailLevel.value) {
      return
    }
    convexDetailLevel.value = level
    if (activeNodeId && activeComponentId) {
      sceneStore.updateNodeComponentProps(activeNodeId, activeComponentId, {
        convexDecompositionLevel: level,
      })
    }
    if (activeComponentProps) {
      activeComponentProps = { ...activeComponentProps, convexDecompositionLevel: level }
    }
    if (active.value && colliderKind.value === 'convex') {
      invalidateConvexShape()
      void prepareShape('convex', true)
    }
  }

  function cancelPendingConvexConfigRegeneration(): void {
    if (convexConfigRegenerateTimer !== null) {
      window.clearTimeout(convexConfigRegenerateTimer)
      convexConfigRegenerateTimer = null
    }
  }

  /** Custom decomposition inputs fire per keystroke, so regeneration is debounced. */
  function scheduleConvexConfigRegeneration(): void {
    cancelPendingConvexConfigRegeneration()
    convexConfigRegenerateTimer = window.setTimeout(() => {
      convexConfigRegenerateTimer = null
      if (!active.value || colliderKind.value !== 'convex' || convexDetailLevel.value !== 'custom') {
        return
      }
      invalidateConvexShape()
      void prepareShape('convex', true)
    }, 350)
  }

  function handleConvexDecompositionConfigChange(
    config: ColliderConvexDecompositionCustomConfig,
  ): void {
    const next = clampColliderConvexDecompositionConfig(config)
    convexDecompositionConfig.value = next
    if (activeNodeId && activeComponentId) {
      sceneStore.updateNodeComponentProps(activeNodeId, activeComponentId, {
        convexDecompositionConfig: next,
      })
    }
    if (activeComponentProps) {
      activeComponentProps = { ...activeComponentProps, convexDecompositionConfig: next }
    }
    if (active.value && colliderKind.value === 'convex' && convexDetailLevel.value === 'custom') {
      scheduleConvexConfigRegeneration()
    }
  }

  watch(
    () => colliderComponent.value?.props?.convexDecompositionLevel,
    (level) => {
      if (!level || level === convexDetailLevel.value) {
        return
      }
      convexDetailLevel.value = level
      if (active.value && colliderKind.value === 'convex') {
        invalidateConvexShape()
        void prepareShape('convex', true)
      }
    },
  )

  watch(
    () => colliderComponent.value?.props?.convexDecompositionConfig,
    (config) => {
      const next = clampColliderConvexDecompositionConfig(config)
      if (JSON.stringify(next) === JSON.stringify(convexDecompositionConfig.value)) {
        return
      }
      convexDecompositionConfig.value = next
      if (active.value && colliderKind.value === 'convex' && convexDetailLevel.value === 'custom') {
        scheduleConvexConfigRegeneration()
      }
    },
    { deep: true },
  )

  async function resolveEditableShapeFromSamplingObject(
    kind: ColliderShapeKind,
    forceRegenerate: boolean,
  ): Promise<EditableColliderShape | null> {
    if (!forceRegenerate) {
      const metadataShape = activeMetadata?.shape
      if (metadataShape) {
        const converted = convertColliderMetadataShape(
          metadataShape,
          kind,
          activeScale,
        ) as ConvertedEditableColliderShape | null
        if (converted) {
          return converted
        }
      }
    }
    const object = await ensureSamplingObject()
    if (!object) {
      return null
    }
    return buildDefaultColliderShape({
      kind,
      samplingObject: object,
      frameMatrix: activeFrameMatrix,
    })
  }

  async function prepareShape(kind: ColliderShapeKind, forceRegenerate = false): Promise<void> {
    const token = buildToken + 1
    buildToken = token
    error.value = null
    ready.value = false

    try {
      if (kind === 'convex') {
        if (!forceRegenerate) {
          const stored = convexShapeState ?? readStoredConvexState()
          if (stored) {
            if (token !== buildToken) {
              return
            }
            applyConvexShapeState(stored)
            return
          }
        }
        const generated = await buildConvexStateFromExportLogic()
        if (token !== buildToken || !previewGroup) {
          return
        }
        if (!generated) {
          error.value = 'Unable to build convex collider geometry.'
          return
        }
        applyConvexShapeState(generated)
        return
      }

      const shape = await resolveEditableShapeFromSamplingObject(kind, forceRegenerate)
      if (token !== buildToken || !previewGroup) {
        return
      }
      if (!shape) {
        error.value = 'Unable to build collider geometry from the selected node.'
        return
      }
      applyShape(shape)
    } catch (buildError) {
      if (token !== buildToken) {
        return
      }
      console.warn('[SceneViewport] Failed to build collider preview geometry', buildError)
      error.value = 'Unable to build collider geometry from the selected node.'
    }
  }

  function activate(): boolean {
    if (active.value) {
      return true
    }
    clearPreviewObjects()
    error.value = null
    transformMode.value = 'translate'

    const node = selectedNode.value
    const component = colliderComponent.value
    if (!node || !component || !component.enabled || !colliderComponentType.value) {
      error.value = 'Select a node with an enabled Collider Mesh or Rigidbody component.'
      return false
    }
    const target = targetNode.value
    if (!target) {
      error.value = 'No target node available for collider editing.'
      return false
    }
    const parent = options.getOverlayParent()
    if (!parent) {
      error.value = 'Scene viewport is not ready for collider editing.'
      return false
    }

    const nodes = sceneStore.nodes
    const lookup = buildSceneNodeLookup(nodes)
    const resolvedSamplingNode = resolveColliderSamplingNode(node, component, lookup)
    if (!resolvedSamplingNode) {
      error.value = 'The collider sampling model is not available.'
      return false
    }
    const worldTransformMap = buildSceneNodeWorldTransformMap(nodes)
    const hostTransform = worldTransformMap.get(node.id) ?? null
    const sourceTransform = worldTransformMap.get(resolvedSamplingNode.id) ?? hostTransform
    // Auto-fit measures geometry in the collider frame (host frame plus host world scale), so the
    // box hugs the model even when a non-uniform node scale shears it via the asset's own rotations.
    const { frameMatrix, storageScale } = composeColliderFrameMatrix({
      hostTransform,
      sourceTransform,
      fallbackHostScale: resolveColliderScaleFactors(node),
    })
    const scale = new THREE.Vector3(
      normalizeScaleComponent(storageScale.x),
      normalizeScaleComponent(storageScale.y),
      normalizeScaleComponent(storageScale.z),
    )

    frame = new THREE.Group()
    frame.name = COLLIDER_FRAME_NAME
    if (hostTransform) {
      frame.position.copy(hostTransform.position)
      frame.quaternion.copy(hostTransform.quaternion)
    } else {
      frame.position.set(node.position.x, node.position.y, node.position.z)
      frame.quaternion.setFromEuler(
        new THREE.Euler(node.rotation.x, node.rotation.y, node.rotation.z, 'XYZ'),
      )
    }
    frame.scale.set(1, 1, 1)
    frame.userData.editorOnly = true
    ;(frame as any).raycast = () => {}
    parent.add(frame)

    previewGroup = new THREE.Group()
    previewGroup.name = COLLIDER_PREVIEW_NAME
    previewGroup.userData.editorOnly = true
    ;(previewGroup as any).raycast = () => {}
    frame.add(previewGroup)
    previewGroupRef.value = previewGroup

    samplingNode = resolvedSamplingNode
    sourceWorldTransform = sourceTransform
    hostWorldTransform = hostTransform
    activeComponentProps = clampRigidbodyComponentProps(component.props)
    activeNodeId = node.id
    activeComponentId = component.id
    activeComponentType = colliderComponentType.value
    activeMetadata = component.metadata?.[COLLIDER_METADATA_KEY] as ColliderComponentMetadata | undefined
    const clampedProps = clampRigidbodyComponentProps(component.props)
    convexDetailLevel.value = clampedProps.convexDecompositionLevel
    convexDecompositionConfig.value = clampColliderConvexDecompositionConfig(
      clampedProps.convexDecompositionConfig,
    )
    activeScale.copy(scale)
    activeFrameMatrix.copy(frameMatrix)
    nodeLabel.value = target.name ?? node.name ?? 'Current Node'

    const desiredKind = normalizeColliderKind(component.props.colliderType)
    // Mark the session active before resolving the shape: the stored-shape path of
    // `prepareShape` resolves synchronously, so it must not observe a stale inactive state.
    setActive(true)
    ready.value = false
    void prepareShape(desiredKind)
    return true
  }

  function deactivate(optionsArg: { save?: boolean } = {}): boolean {
    const shouldSave = optionsArg.save === true
    let saved = false
    if (
      shouldSave
      && active.value
      && previewGroup
      && activeNodeId
      && activeComponentId
      && activeComponentType
    ) {
      const node = sceneStore.getNodeById(activeNodeId)
      const currentComponent = node?.components?.[activeComponentType] as
        | SceneNodeComponentState<ColliderComponentProps>
        | undefined
      if (currentComponent) {
        let shape: ColliderPhysicsShape | null = null
        let convexSimplify: ColliderConvexSimplifyConfig | undefined
        let convexDecomposition: ColliderConvexDecompositionConfig | undefined
        if (colliderKind.value === 'convex') {
          if (convexShapeState) {
            shape = convexShapeState.shape
            convexSimplify = convexShapeState.convexSimplify
            convexDecomposition = convexShapeState.convexDecomposition
          }
        } else {
          const payload = buildColliderMetadataPayload({
            kind: colliderKind.value,
            colliderGroup: previewGroup,
            scale: activeScale,
          })
          shape = payload?.shape ?? null
        }
        if (shape) {
          const existingPayload = currentComponent.metadata?.[COLLIDER_METADATA_KEY] as
            | ColliderComponentMetadata
            | undefined
          const merged = mergeColliderMetadata(
            { ...(existingPayload ?? {}) },
            shape,
            convexSimplify,
            convexDecomposition,
          )
          const preservedMetadata = { ...(currentComponent.metadata ?? {}) }
          preservedMetadata[COLLIDER_METADATA_KEY] = merged[COLLIDER_METADATA_KEY]
          sceneStore.updateNodeComponentMetadata(activeNodeId, activeComponentId, preservedMetadata)
          sceneStore.updateNodeComponentProps(activeNodeId, activeComponentId, {
            colliderType: colliderKind.value,
          })
          saved = true
        }
      }
    }
    clearPreviewObjects()
    error.value = null
    setActive(false)
    return saved
  }

  function toggle(): boolean {
    if (active.value) {
      deactivate({ save: false })
      return false
    }
    return activate()
  }

  function setTransformMode(mode: ColliderTransformMode): void {
    if (colliderKind.value === 'convex') {
      return
    }
    if (mode === 'rotate' && colliderKind.value === 'sphere') {
      return
    }
    transformMode.value = mode
    options.onTransformModeChange?.(mode)
  }

  function handleShapeKindChange(kind: ColliderShapeKind | null): void {
    if (!kind || !active.value || kind === colliderKind.value) {
      return
    }
    void prepareShape(kind)
  }

  function handleAutoFit(): void {
    if (!active.value) {
      return
    }
    void prepareShape(colliderKind.value, true)
  }

  function handleTransformObjectChange(): void {
    if (!previewGroup || !active.value || colliderKind.value === 'convex') {
      return
    }
    constrainColliderGroupTransform(previewGroup, colliderKind.value)
    syncStateFromGroup()
  }

  function dispose(): void {
    clearPreviewObjects()
    error.value = null
    setActive(false)
  }

  return {
    active,
    ready,
    error,
    available,
    nodeLabel,
    colliderKind,
    convexDetailLevel,
    convexDecompositionConfig,
    transformMode,
    canTransform,
    dimensions: colliderDimensions,
    offset: colliderOffset,
    rotation: colliderRotation,
    previewGroup: previewGroupRef,
    activate,
    deactivate,
    toggle,
    dispose,
    setTransformMode,
    handleShapeKindChange,
    handleConvexDetailChange,
    handleConvexDecompositionConfigChange,
    handleAutoFit,
    handleTransformObjectChange,
    syncStateFromGroup,
  }
}
