import type {
  FloorVertex2D,
  GeometryType,
  SceneMaterialProps,
  SceneMaterialTextureSlot,
  SceneMaterialType,
  SceneAssetRegistryEntry,
  Vector3Like,
} from './core'

export const HARMONY_AGENT_PROTOCOL_VERSION = 1 as const
export const HARMONY_AGENT_DEFAULT_PORT = 8790
export const HARMONY_AGENT_MAX_OPERATIONS = 100
export const HARMONY_AGENT_MAX_ITEM_BYTES = 1_048_576
export const HARMONY_AGENT_MAX_ASSET_IMPORT_FILES = 20
export const HARMONY_AGENT_MAX_ASSET_IMPORT_FILE_BYTES = 16 * 1024 * 1024
export const HARMONY_AGENT_MAX_ASSET_IMPORT_TOTAL_BYTES = 32 * 1024 * 1024
export const HARMONY_AGENT_MAX_ASSET_IMPORT_REQUEST_BYTES = 48 * 1024 * 1024
export const HARMONY_AGENT_OPERATING_POLICY =
  'For every Harmony scene-data read or modification, use the Harmony Editor MCP semantic tools first. '
  + 'Do not replace MCP operations with mouse or coordinate automation, arbitrary JavaScript, direct scene-file edits, or raw JSON Patch. '
  + 'If the required scene operation is missing, first implement or extend the typed MCP/editor command with validation, transaction/history behavior, and tests; then use that operation to complete the task. '
  + 'Use revision checks, read back changed data, verify with a viewport screenshot when visual behavior matters, save explicitly, and undo temporary verification changes.'

export type HarmonyAgentEditMode = 'generic' | 'domain' | 'readonly'
export type HarmonyAgentDomain =
  | 'builder'
  | 'behavior'
  | 'guideRoute'
  | 'terrain'
  | 'actor'
  | 'houseRig'

export type HarmonyAgentErrorCode =
  | 'BAD_REQUEST'
  | 'SESSION_UNAVAILABLE'
  | 'SESSION_CHANGED'
  | 'SCENE_NOT_READY'
  | 'STALE_REVISION'
  | 'WRITE_LEASE_DENIED'
  | 'AUTH_REQUIRED'
  | 'OPERATION_NOT_SUPPORTED'
  | 'FIELD_REQUIRES_DOMAIN_TOOL'
  | 'NODE_NOT_FOUND'
  | 'COMPONENT_NOT_FOUND'
  | 'COMPONENT_NOT_ALLOWED'
  | 'ASSET_IN_USE'
  | 'VALIDATION_FAILED'
  | 'TRANSACTION_FAILED'
  | 'TIMEOUT'
  | 'INTERNAL_ERROR'

export interface HarmonyAgentError {
  code: HarmonyAgentErrorCode
  message: string
  details?: unknown
}

export interface HarmonyAgentComponentProfile {
  type: string
  label: string
  description?: string
  category?: string
  editMode: HarmonyAgentEditMode
  domain: HarmonyAgentDomain | null
  tool: string | null
  actions: string[]
  safeFields: string[]
  protectedFields: string[]
  inspector: unknown[]
  notes: string[]
}

export interface HarmonyAgentCapabilities {
  protocolVersion: typeof HARMONY_AGENT_PROTOCOL_VERSION
  operatingPolicy: string
  operations: string[]
  domains: HarmonyAgentDomain[]
  tools: string[]
  componentProfiles: HarmonyAgentComponentProfile[]
  screenshots: boolean
  previewRefresh: boolean
  previewState: boolean
  previewControl: boolean
  previewPerformance: boolean
  previewScreenshot: boolean
  maxOperations: number
  maxRequestBytes: number
  maxAssetImportBytes: number
}

export interface HarmonyEditorSessionHello {
  type: 'hello'
  protocolVersion: typeof HARMONY_AGENT_PROTOCOL_VERSION
  sessionId: string
  editorUrl: string
  projectId: string | null
  sceneId: string | null
  sceneName: string | null
  sceneRevision: number
  sceneReady: boolean
  hasUnsavedChanges: boolean
  canUndo: boolean
  canRedo: boolean
  paused: boolean
  capabilities: HarmonyAgentCapabilities
}

export interface HarmonyEditorSessionState {
  sessionId: string
  editorUrl: string
  projectId: string | null
  sceneId: string | null
  sceneName: string | null
  sceneRevision: number
  sceneReady: boolean
  hasUnsavedChanges: boolean
  canUndo: boolean
  canRedo: boolean
  paused: boolean
  connectedAt: string
  lastSeenAt: string
}

export interface HarmonyEditorStatus {
  bridgeVersion: string
  protocolVersion: typeof HARMONY_AGENT_PROTOCOL_VERSION
  session: HarmonyEditorSessionState | null
  writeLease: string | null
}

export interface HarmonyAgentRequest {
  jsonrpc: '2.0'
  id: string
  method: string
  params?: Record<string, unknown>
}

export interface HarmonyAgentSuccess<T = unknown> {
  jsonrpc: '2.0'
  id: string
  result: T
}

export interface HarmonyAgentFailure {
  jsonrpc: '2.0'
  id: string
  error: HarmonyAgentError
}

export type HarmonyAgentResponse<T = unknown> =
  | HarmonyAgentSuccess<T>
  | HarmonyAgentFailure

export interface HarmonyEditorControlMessage {
  type: 'request' | 'response' | 'status' | 'paused'
  payload: unknown
}

export interface HarmonyWorldTransform {
  position?: Vector3Like
  rotation?: Vector3Like
  scale?: Vector3Like
}

export interface HarmonySceneQuery {
  text?: string
  parentId?: string | null
  nodeId?: string
  nodeType?: string
  componentType?: string
  assetId?: string
  includeComponents?: boolean
  includeMaterials?: boolean
  includeGeometry?: boolean
  depth?: number
  limit?: number
  cursor?: string
}

export interface HarmonySurfaceImageSummary {
  assetId: string
  targetNodeId: string
  attachmentMode: 'target' | 'ancestor' | 'world'
  widthMeters: number
  heightMeters: number
}

export interface HarmonyNodeSummary {
  id: string
  parentId: string | null
  name: string
  nodeType: string
  position: Vector3Like
  rotation: Vector3Like
  scale: Vector3Like
  visible: boolean
  locked: boolean
  childCount: number
  componentTypes: string[]
  sourceAssetId?: string
  components?: HarmonyComponentSnapshot[]
  materials?: HarmonyMaterialSummary[]
  geometry?: HarmonyGeometrySnapshot
  surfaceImage?: HarmonySurfaceImageSummary
}

export interface HarmonyBounds {
  min: Vector3Like
  max: Vector3Like
  center: Vector3Like
  size: Vector3Like
}

export interface HarmonyGeometrySnapshot {
  localBounds: HarmonyBounds | null
  worldBounds: HarmonyBounds | null
  floorVertices?: FloorVertex2D[]
  worldFloorVertices?: Vector3Like[]
  wallChains?: Array<{
    points: Vector3Like[]
    closed: boolean
  }>
  worldWallChains?: Array<{
    points: Vector3Like[]
    closed: boolean
  }>
  /** Selector stored on the wall before validating it against node materials. */
  wallBodyMaterialConfigId?: string | null
  /** Selector the renderer should use after applying the node material fallback. */
  wallBodyMaterialConfigResolvedId?: string | null
  /** False when the stored selector points at a material no longer on the node. */
  wallBodyMaterialConfigValid?: boolean
  regionVertices?: FloorVertex2D[]
  worldRegionVertices?: Vector3Like[]
}

export interface HarmonyMaterialSummary {
  id: string
  name: string | null
  type: SceneMaterialType | null
  color: string | null
  sourceMaterialAssetId: string | null
  textureAssetIds: string[]
  props: SceneMaterialProps
  textureOverrides?: SceneMaterialTextureSlot[]
  deviceProfileId?: string | null
}

export interface HarmonyComponentSnapshot {
  id: string
  type: string
  label: string
  enabled: boolean
  editMode: HarmonyAgentEditMode
  domain: HarmonyAgentDomain | null
  props: Record<string, unknown>
  metadata?: Record<string, unknown>
}

export interface HarmonySceneQueryResult {
  sceneId: string | null
  sceneName: string | null
  sceneRevision: number
  totalMatched: number
  nodes: HarmonyNodeSummary[]
  assets?: HarmonyAssetResolutionSnapshot[]
  nextCursor: string | null
}

export interface HarmonyAssetSearchQuery {
  text?: string
  type?: string
  limit?: number
  cursor?: string
}

export interface HarmonyAssetSummary {
  id: string
  name: string
  type: string
  extension: string | null
  category: string | null
  thumbnail: string | null
  downloadUrl: string | null
  source: string | null
}

export interface HarmonyAssetSearchResult {
  assets: HarmonyAssetSummary[]
  nextCursor: string | null
}

export interface HarmonyAssetRegistryEntrySnapshot {
  sourceType: string
  validForRuntime: boolean
  assetType: string | null
  name: string | null
  bytes: number | null
  serverAssetId: string | null
  fileKey: string | null
  zipPath: string | null
  hasInline: boolean
  hasUrl: boolean
  urlOrigin: string | null
  resolvedUrlOrigin: string | null
}

export interface HarmonyAssetCacheSnapshot {
  status: 'idle' | 'downloading' | 'cached' | 'error'
  hasData: boolean
  size: number
  mimeType: string | null
  filename: string | null
  downloadUrlOrigin: string | null
  contentHash: string | null
}

export interface HarmonyAssetResolutionSnapshot {
  requestedAssetId: string
  canonicalAssetId: string
  catalogAsset: HarmonyAssetSummary | null
  registryKey: string | null
  registryOrigin: 'scene-override' | 'project-override' | 'asset-registry' | null
  registryEntry: HarmonyAssetRegistryEntrySnapshot | null
  cache: HarmonyAssetCacheSnapshot
  runtimeValid: boolean
  diagnosticCode: 'missing-registry-entry' | 'invalid-registry-entry' | null
  diagnosticMessage: string | null
  referencePaths: string[]
}

export type HarmonyLocalAssetImportType =
  | 'auto'
  | 'image'
  | 'texture'
  | 'model'
  | 'mesh'
  | 'prefab'
  | 'file'

export interface HarmonyLocalAssetImportItem {
  path: string
  name?: string
  type?: HarmonyLocalAssetImportType
  mimeType?: string
  base64?: string
  size?: number
}

export interface HarmonyAssetImportLocalRequest {
  items: HarmonyLocalAssetImportItem[]
  expectedRevision?: number
  directoryId?: string
  select?: boolean
}

export interface HarmonyAssetImportLocalItemResult {
  path: string
  assetId: string
  name: string
  type: string
  extension: string | null
  size: number
  isNew: boolean
  imageWidth: number | null
  imageHeight: number | null
}

export interface HarmonyAssetImportLocalResult {
  beforeRevision: number
  afterRevision: number
  saved: boolean
  importedCount: number
  reusedCount: number
  items: HarmonyAssetImportLocalItemResult[]
}

export interface HarmonyAssetDeleteRequest {
  assetIds: string[]
  expectedRevision?: number
}

export interface HarmonyAssetDeleteResult {
  beforeRevision: number
  afterRevision: number
  deletedAssetIds: string[]
  retainedCacheAssetIds: string[]
  saved: false
}

export interface HarmonyAssetReferenceRepairRequest {
  mode: 'preview' | 'apply'
  expectedRevision?: number
  nodeIds?: string[]
}

export interface HarmonyAssetReferenceRepairChange {
  nodeId: string
  nodeName: string | null
  field: 'userData.__surfaceImage.assetId' | 'userData.instancedAssetId'
  fromAssetId: string
  toAssetId: string
}

export interface HarmonyAssetReferenceRepairUnresolved {
  nodeId: string
  nodeName: string | null
  assetId: string
  reason:
    | 'missing-albedo-reference'
    | 'albedo-reference-unresolved'
    | 'source-asset-reference-unresolved'
    | 'legacy-reference-still-required'
}

export interface HarmonyAssetReferenceRepairIssue {
  severity: 'error' | 'warning'
  code: string
  message: string
  assetId?: string
  locations: string[]
}

export interface HarmonyAssetReferenceRepairResult {
  mode: 'preview' | 'apply'
  changed: boolean
  beforeRevision: number
  afterRevision: number
  changes: HarmonyAssetReferenceRepairChange[]
  unresolved: HarmonyAssetReferenceRepairUnresolved[]
  blockingIssueCountBefore: number
  blockingIssueCountAfter: number
  issuesBefore: HarmonyAssetReferenceRepairIssue[]
  issuesAfter: HarmonyAssetReferenceRepairIssue[]
  saved: false
}

export interface HarmonyApplyRequest {
  expectedRevision?: number
  operations: HarmonyOperation[]
  label?: string
  atomic?: boolean
}

export interface HarmonyApplyResult {
  changeSetId: string
  sessionId: string
  sceneId: string
  beforeRevision: number
  afterRevision: number
  applied: number
  warnings: string[]
  pending: string[]
  results: unknown[]
  saved: boolean
  canUndo: boolean
}

export type HarmonyOperation =
  | {
      op: 'node.create'
      nodeId?: string
      nodeType: 'Group' | 'Light' | GeometryType
      lightType?: string
      name?: string
      parentId?: string | null
      local?: HarmonyWorldTransform
      world?: HarmonyWorldTransform
    }
  | {
      op: 'node.update'
      nodeId: string
      name?: string
      visible?: boolean
      locked?: boolean
      local?: HarmonyWorldTransform
      world?: HarmonyWorldTransform
    }
  | {
      op: 'surface_image.move'
      nodeId: string
      worldPosition: Vector3Like
    }
  | { op: 'node.delete'; nodeId: string }
  | { op: 'node.duplicate'; nodeIds: string[]; select?: boolean }
  | {
      op: 'node.move'
      nodeId: string
      targetId: string | null
      position: 'before' | 'after' | 'inside'
    }
  | { op: 'node.select'; nodeIds: string[]; primaryId?: string | null }
  | { op: 'camera.focus'; nodeId: string }
  | { op: 'camera.set'; request: HarmonyCameraSetRequest }
  | { op: 'tool.set_active'; request: HarmonyToolSetRequest }
  | { op: 'component.add'; nodeId: string; componentType: string }
  | {
      op: 'component.patch_simple'
      nodeId: string
      componentId?: string
      componentType?: string
      patch: Record<string, unknown>
    }
  | {
      op: 'animation.bind_assets'
      nodeId: string
      componentId?: string
      animationAssetIds: string[]
      defaultClipName?: string | null
    }
  | { op: 'component.remove'; nodeId: string; componentId: string }
  | { op: 'component.set_enabled'; nodeId: string; componentId: string; enabled: boolean }
  | {
      op: 'asset.place'
      assetId: string
      parentId?: string | null
      position: Vector3Like
      rotation?: Vector3Like
      scale?: Vector3Like
    }
  | {
      op: 'asset.registry.set'
      assetId: string
      entry: SceneAssetRegistryEntry
    }
  | {
      op: 'material.create'
      name?: string
      type?: SceneMaterialType
      props?: Partial<SceneMaterialProps>
    }
  | {
      op: 'material.update'
      nodeId: string
      nodeMaterialId: string
      type?: SceneMaterialType
      patch?: Partial<SceneMaterialProps> & {
        textureOverrides?: SceneMaterialTextureSlot[]
      }
    }
  | {
      op: 'material.apply_asset'
      nodeId: string
      nodeMaterialId: string
      assetId: string
    }
  | { op: 'scene.patch_environment'; patch: Record<string, unknown> }
  | { op: 'scene.set_device_adaptation'; settings: Record<string, unknown> }
  | { op: 'scene.set_shadows_enabled'; enabled: boolean }
  | {
      op: 'scene.update_ground_settings'
      patch: {
        chunkSizeMeters?: number
        baseHeight?: number
        renderRadiusChunks?: number
        farHorizonEnabled?: boolean
        farHorizonDistanceMeters?: number
        collisionRadiusChunks?: number
      }
    }
  | {
      op: 'domain.apply'
      domain: HarmonyAgentDomain
      action: string
      args: Record<string, unknown>
    }

export interface HarmonyHistoryRequest {
  action: 'undo' | 'redo'
  expectedRevision?: number
}

export interface HarmonyHistoryResult {
  changed: boolean
  beforeRevision: number
  afterRevision: number
  canUndo: boolean
  canRedo: boolean
}

export interface HarmonySaveResult {
  saved: boolean
  sceneId: string | null
  sceneRevision: number
  updatedAt: string | null
}

export interface HarmonyPreviewRefreshResult {
  broadcast: boolean
  sceneId: string | null
  sceneRevision: number
  timestamp: string
}

export interface HarmonyPreviewKinematicCharacterState {
  position: Vector3Like
  quaternion: {
    x: number
    y: number
    z: number
    w: number
  }
  velocity: Vector3Like
  grounded: boolean
  groundNormal: Vector3Like | null
  lastCollisionCount: number
  lastGroundProbeDistance: number | null
  lastGroundProbePointY: number | null
  lastGroundProbeNodeId: string | null
  lastGroundProbeMeshName: string | null
  lastGroundProbeNormalY: number | null
  lastVerticalCorrection: number
  yawRad: number
  lastYawErrorRad: number
  lastYawAlpha: number
  steeringProfile: 'summer-afternoon' | 'configured-turn-rate' | null
}

export interface HarmonyPreviewControlledCharacterState {
  nodeId: string
  name: string | null
  bindingNodeId: string | null
  authority: 'kinematic-player' | 'physics' | 'unavailable'
  controlLocked: boolean
  orientationOverrideActive: boolean
  objectPosition: Vector3Like | null
  objectQuaternion: {
    x: number
    y: number
    z: number
    w: number
  } | null
  kinematic: HarmonyPreviewKinematicCharacterState | null
}

export interface HarmonyPreviewCollisionSupport {
  nodeId: string | null
  meshName: string | null
  pointY: number | null
  normalY: number | null
  distance: number | null
}

export interface HarmonyPreviewCollisionContact {
  nodeId: string | null
  meshName: string
  normal: Vector3Like
  depth: number
}

export interface HarmonyPreviewCollisionTraceEntry {
  nodeId: string
  timestampMs: number
  input: {
    moveX: number
    moveZ: number
    jump: boolean
    gait: string
  }
  cameraForward: Vector3Like
  moveDirection: Vector3Like
  beforePosition: Vector3Like
  afterPosition: Vector3Like
  positionDelta: Vector3Like
  velocity: Vector3Like
  grounded: boolean
  support: HarmonyPreviewCollisionSupport | null
  collisionCount: number
  collisions: HarmonyPreviewCollisionContact[]
  verticalCorrection: number
}

export interface HarmonyPreviewFrameTimingSummary {
  avgMs: number
  p50Ms: number
  p95Ms: number
  maxMs: number
  longFrameCount: number
}

export interface HarmonyPreviewPerformanceSnapshot {
  available: boolean
  timestamp: string
  sampleCount: number
  fps: number
  frame: HarmonyPreviewFrameTimingSummary
  render: {
    calls: number
    triangles: number
    points: number
    lines: number
    geometries: number
    textures: number
    width: number
    height: number
    pixelRatio: number
  }
  scene: {
    objectCount: number
    meshCount: number
    instancedMeshCount: number
    instancedInstanceCount: number
    modelInstancingEligibleNodeCount: number
    gaussianSplatContainerCount: number
    gaussianSplatPlaceholderCount: number
    gaussianSplatLoadedCount: number
    gaussianSplatErrorCount: number
    gaussianSplatErrors: string[]
  }
  simulation: {
    playing: boolean
    physicsNeedsStep: boolean
    physicsPending: boolean
    totalMs: number
    componentMs: number
    characterMs: number
    animationMs: number
    footIKMs: number
    cameraSystemsMs: number
    physicsStepMs: number
    renderMs: number
  }
  physics: HarmonyPreviewPhysicsRuntimeState
}

export interface HarmonyPreviewPhysicsRuntimeState {
  bodyCount: number
  staticBodyCount: number
  dynamicBodyCount: number
  kinematicBodyCount: number
  vehicleCount: number
  characterCount: number
  needsStep: boolean
  pending: boolean
  lastStepMs: number
}

export interface HarmonyPreviewDebugState {
  traceCaptureRemainingMs: number
  rendererStats: boolean
  instancingStats: boolean
  runtimeBudget: boolean
  groundStreamingStats: boolean
  meshCollisionStats: boolean
  physicsCollisionDebug: boolean
}

export interface HarmonyPreviewTestInput {
  moveX: number
  moveZ: number
  turn: number
  jump: boolean
  run: boolean
  crouch: boolean
  interact: boolean
}

export interface HarmonyPreviewTestVehicleInput {
  throttle: number
  steering: number
  brake: number
}

export type HarmonyPreviewControlAction =
  | 'play'
  | 'pause'
  | 'set_input'
  | 'clear_input'
  | 'set_vehicle_input'
  | 'clear_vehicle_input'
  | 'set_debug'
  | 'capture_trace'

export interface HarmonyPreviewControlRequest {
  action: HarmonyPreviewControlAction
  input?: Partial<HarmonyPreviewTestInput>
  vehicleInput?: Partial<HarmonyPreviewTestVehicleInput>
  durationMs?: number
  traceDurationMs?: number
  debug?: Partial<Pick<
    HarmonyPreviewDebugState,
    | 'rendererStats'
    | 'instancingStats'
    | 'runtimeBudget'
    | 'groundStreamingStats'
    | 'meshCollisionStats'
    | 'physicsCollisionDebug'
  >>
}

export interface HarmonyPreviewControlResult {
  changed: boolean
  action: HarmonyPreviewControlAction
  playing: boolean
  debug: HarmonyPreviewDebugState
}

export interface HarmonyPreviewPerformanceRequest {
  action: 'snapshot' | 'reset'
}

export interface HarmonyPreviewPerformanceResult {
  changed: boolean
  performance: HarmonyPreviewPerformanceSnapshot
}

export interface HarmonyPreviewScreenshotResult {
  mimeType: 'image/png' | 'image/jpeg'
  base64: string
  width: number
  height: number
  sceneId: string | null
  snapshotRevision: number
}

export interface HarmonyPreviewRuntimeState {
  available: boolean
  timestamp: string
  sceneId: string | null
  snapshotRevision: number
  sceneUpdatedAt: string | null
  renderReady: boolean
  playing: boolean
  physics: HarmonyPreviewPhysicsRuntimeState
  performance: HarmonyPreviewPerformanceSnapshot
  controlledCharacter: HarmonyPreviewControlledCharacterState | null
  input: {
    moveX: number
    moveZ: number
    turn: number
    jump: boolean
    gait: string
    crouch: boolean
    interact: boolean
    desiredYawRad: number | null
    keyboard: {
      forward: boolean
      backward: boolean
      left: boolean
      right: boolean
      run: boolean
    }
    characterPadActive: boolean
    gameplayInputBlocked: boolean
    watchActive: boolean
    vehicleDriveActive: boolean
  }
  animation: {
    controllerRegistered: boolean
    animationNodeId: string | null
    activeClipName: string | null
    availableClipNames: string[]
    movementMagnitude: number
    desiredYawRad: number | null
  } | null
  camera: {
    position: Vector3Like
    quaternion: {
      x: number
      y: number
      z: number
      w: number
    }
    target: Vector3Like
    forward: Vector3Like
    fov: number
    near: number
    far: number
  } | null
  vehicleCameraFollow: HarmonyPreviewVehicleCameraFollowState | null
  vehicleCollision: HarmonyPreviewVehicleCollisionDiagnostics | null
  vehicleKinematicBlock: HarmonyPreviewVehicleKinematicBlockState | null
  cameraDebugLog: HarmonyPreviewCameraDebugEntry[]
  collision: {
    kinematicMeshCount: number
    candidateMeshCount: number
    bvhCount: number
    lastResolveMs: number
    lastProbeGroundMs: number
    groundSamples: number
    groundCacheHits: number
    traceRevision: number
    characterTrace: HarmonyPreviewCollisionTraceEntry[]
  }
}

export interface HarmonyPreviewVehicleCollisionHit {
  meshName: string
  meshUuid: string
  path: string[]
  normal: Vector3Like
  depth: number
}

export interface HarmonyPreviewVehicleCollisionDiagnostics {
  sequence: number
  ageMs: number
  blocked: boolean
  capsuleRadius: number
  capsuleHalfSegmentLength: number
  fromPosition: Vector3Like
  proposedPosition: Vector3Like
  resolvedPosition: Vector3Like
  hits: HarmonyPreviewVehicleCollisionHit[]
}

export interface HarmonyPreviewVehicleKinematicBlockState {
  supported: boolean
  blocked: boolean
  slopeFactor: number
  reason: 'unsupported-surface' | 'height-discontinuity' | 'collision' | null
  supportHeightDelta: number | null
  maximumContinuousDelta: number | null
  horizontalTravel: number | null
  supportProbeCount: number | null
  supportSamples: Array<{
    kind: string | null
    nodeId: string | null
    height: number | null
    normalY: number | null
  }>
}

export interface HarmonyPreviewVehicleCameraFollowState {
  mode: 'manual-drive' | 'auto-tour'
  nodeId: string | null
  comfortEnabled: boolean
  initialized: boolean
  rawAnchorWorld: Vector3Like
  rawForwardWorld: Vector3Like
  comfortAnchorWorld: Vector3Like
  comfortForwardWorld: Vector3Like
  rawPitchRadians: number
  comfortPitchRadians: number
  verticalRateMps: number
  pitchRateRadPerSec: number
  altitudeSnapCount: number
  pitchSnapCount: number
}

export interface HarmonyPreviewCameraDebugEntry {
  sequence: number
  timeMs: number
  timestamp: string
  event: string
  data: Record<string, unknown>
}

export interface HarmonyScreenshotResult {
  mimeType: 'image/png' | 'image/jpeg'
  base64: string
  width: number
  height: number
  sceneId: string | null
  sceneRevision: number
}

export type HarmonyCameraProjection = 'perspective' | 'orthographic'
export type HarmonyCameraControlMode = 'map' | 'orbit'
export type HarmonyCameraPreset = 'top' | 'front' | 'back' | 'left' | 'right' | 'isometric'

export interface HarmonyCameraState {
  position: Vector3Like
  target: Vector3Like
  forward: Vector3Like
  fov: number
  distance: number
  azimuthDeg: number
  polarDeg: number
  projection: HarmonyCameraProjection
  controlMode: HarmonyCameraControlMode
}

export interface HarmonyCameraSetRequest {
  position?: Vector3Like
  target?: Vector3Like
  fov?: number
  distance?: number
  azimuthDeg?: number
  polarDeg?: number
  projection?: HarmonyCameraProjection
  controlMode?: HarmonyCameraControlMode
  preset?: HarmonyCameraPreset
  expectedRevision?: number
}

export interface HarmonyCameraSetResult {
  changed: boolean
  beforeRevision: number
  afterRevision: number
  state: HarmonyCameraState
}

export type HarmonyTransformTool = 'select' | 'translate' | 'rotate' | 'scale' | 'transform'
export type HarmonyBuildTool =
  | 'terrain'
  | 'paint'
  | 'scatter'
  | 'wall'
  | 'floor'
  | 'landform'
  | 'region'
  | 'guideRoute'
  | 'road'
  | 'landscapeRoad'
  | 'water'
  | 'boundaryWall'
  | 'modelCollision'
  | 'displayBoard'
  | 'billboard'
  | 'warpGate'

export interface HarmonyToolState {
  activeTransformTool: HarmonyTransformTool
  activeBuildTool: HarmonyBuildTool | null
  buildToolsDisabled: boolean
  selectedNodeIds: string[]
  availableTransformTools: HarmonyTransformTool[]
  availableBuildTools: HarmonyBuildTool[]
}

export interface HarmonyToolSetRequest {
  group: 'transform' | 'build'
  tool: HarmonyTransformTool | HarmonyBuildTool | null
}

export interface HarmonyToolSetResult {
  changed: boolean
  state: HarmonyToolState
}

export const HARMONY_AGENT_METHODS = {
  status: 'editor.status',
  wait: 'editor.wait',
  sceneQuery: 'scene.query',
  assetDiagnostics: 'asset.diagnostics',
  assetRegistryEdit: 'asset.registry_edit',
  assetReferenceRepair: 'asset.reference_repair',
  catalogSearch: 'catalog.search',
  componentSchema: 'component.schema',
  sceneApply: 'scene.apply',
  history: 'history.apply',
  save: 'scene.save',
  previewRefresh: 'preview.refresh',
  previewState: 'preview.get_state',
  previewControl: 'preview.control',
  previewPerformance: 'preview.get_performance',
  previewScreenshot: 'preview.screenshot',
  screenshot: 'viewport.screenshot',
  cameraGet: 'camera.get',
  cameraSet: 'camera.set',
  toolGet: 'tool.get',
  toolSet: 'tool.set_active',
  assetImportLocal: 'asset.import_local',
  assetDelete: 'asset.delete',
} as const

export const HARMONY_AGENT_TOOLS = {
  status: 'harmony_editor_status',
  wait: 'harmony_editor_wait',
  sceneQuery: 'harmony_scene_query',
  assetDiagnostics: 'harmony_asset_diagnostics',
  assetRegistryEdit: 'harmony_asset_registry_edit',
  assetReferenceRepair: 'harmony_asset_reference_repair',
  catalogSearch: 'harmony_catalog_search',
  componentSchema: 'harmony_component_schema',
  apply: 'harmony_apply_operations',
  history: 'harmony_history',
  save: 'harmony_save_scene',
  previewRefresh: 'harmony_preview_refresh',
  previewState: 'harmony_preview_state',
  previewControl: 'harmony_preview_control',
  previewPerformance: 'harmony_preview_performance',
  previewScreenshot: 'harmony_preview_screenshot',
  screenshot: 'harmony_viewport_screenshot',
  camera: 'harmony_camera_control',
  tool: 'harmony_tool_control',
  builder: 'harmony_builder_edit',
  behavior: 'harmony_behavior_edit',
  guideRoute: 'harmony_guide_route_edit',
  terrain: 'harmony_terrain_edit',
  actor: 'harmony_actor_edit',
  houseRig: 'harmony_house_rig_edit',
  assetImportLocal: 'harmony_asset_import_local',
  assetDelete: 'harmony_asset_delete',
} as const

export const HARMONY_AGENT_OPERATION_NAMES = [
  'node.create',
  'node.update',
  'surface_image.move',
  'node.delete',
  'node.duplicate',
  'node.move',
  'node.select',
  'camera.focus',
  'camera.set',
  'tool.set_active',
  'component.add',
  'component.patch_simple',
  'animation.bind_assets',
  'component.remove',
  'component.set_enabled',
  'asset.place',
  'asset.registry.set',
  'material.create',
  'material.update',
  'material.apply_asset',
  'scene.patch_environment',
  'scene.set_device_adaptation',
  'scene.set_shadows_enabled',
  'scene.update_ground_settings',
  'domain.apply',
] as const
