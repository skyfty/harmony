export const RIGIDBODY_COMPONENT_TYPE = 'rigidbody'
export const COLLIDER_MESH_COMPONENT_TYPE = 'colliderMesh'

export type RigidbodyBodyType = 'DYNAMIC' | 'STATIC' | 'KINEMATIC'
export type ColliderType = 'box' | 'convex' | 'sphere' | 'cylinder' | 'capsule'
export type ColliderConvexDecompositionLevel = 'default' | 'fine' | 'coarse' | 'ultra' | 'custom'

const VALID_COLLIDER_TYPES: readonly ColliderType[] = [
  'box',
  'convex',
  'sphere',
  'cylinder',
  'capsule',
] as const

const VALID_COLLIDER_CONVEX_DECOMPOSITION_LEVELS: readonly ColliderConvexDecompositionLevel[] = [
  'default',
  'fine',
  'coarse',
  'ultra',
  'custom',
] as const

function isColliderType(value: unknown): value is ColliderType {
  return typeof value === 'string' && (VALID_COLLIDER_TYPES as readonly string[]).includes(value)
}

function isColliderConvexDecompositionLevel(value: unknown): value is ColliderConvexDecompositionLevel {
  return typeof value === 'string'
    && (VALID_COLLIDER_CONVEX_DECOMPOSITION_LEVELS as readonly string[]).includes(value)
}

export interface ColliderComponentProps {
  colliderType: ColliderType
  targetNodeId: string | null
  convexDecompositionLevel: ColliderConvexDecompositionLevel
  convexDecompositionConfig?: ColliderConvexDecompositionCustomConfig
}

export type ColliderVector3Tuple = [number, number, number]

export type ColliderConvexSimplifyPass = {
  pointTarget: number
  decimalPrecision: number
  vertexMergeTolerance: number
  inflate: number
}

export type ColliderConvexSimplifyLimits = {
  maxVertices: number
  maxFaces: number
}

export type ColliderConvexSimplifyConfig = {
  version: 1
  primary: ColliderConvexSimplifyPass
  fallback: ColliderConvexSimplifyPass
  limits: ColliderConvexSimplifyLimits
  usedPass?: 'primary' | 'fallback'
}

export type ColliderConvexMeshPart = {
  vertices: ColliderVector3Tuple[]
  faces: number[][]
  offset?: ColliderVector3Tuple
  rotation?: ColliderVector3Tuple
}

export type ColliderConvexDecompositionFillMode = 'flood' | 'surface' | 'raycast'

export type ColliderConvexDecompositionCustomConfig = {
  /** The maximum number of convex hulls to produce. */
  maxHulls: number
  /** The voxel resolution to use. */
  voxelResolution: number
  /** The maximum number of vertices allowed in any output convex hull. */
  maxVerticesPerHull: number
  /** If the voxels are within this percentage of the hull volume, stop splitting. */
  minVolumePercentError: number
  /** The maximum recursion depth. */
  maxRecursionDepth: number
  /** Whether to shrinkwrap the voxel positions to the source mesh on output. */
  shrinkWrap: boolean
  /** How to fill the interior of the voxelized mesh. */
  fillMode: ColliderConvexDecompositionFillMode
  /** Whether to attempt to split planes along the best location. */
  findBestPlane: boolean
}

export type ColliderConvexDecompositionConfig = ColliderConvexDecompositionCustomConfig & {
  version: 1
  /** The actual number of hulls produced by the last run. */
  usedHulls?: number
}

export const DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_CONFIG: ColliderConvexDecompositionConfig = {
  version: 1,
  maxHulls: 16,
  voxelResolution: 100000,
  maxVerticesPerHull: 32,
  minVolumePercentError: 1,
  maxRecursionDepth: 2,
  shrinkWrap: true,
  fillMode: 'flood',
  findBestPlane: true,
}

export const FINE_COLLIDER_CONVEX_DECOMPOSITION_CONFIG: ColliderConvexDecompositionConfig = {
  ...DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_CONFIG,
  maxHulls: 32,
  voxelResolution: 200000,
  maxRecursionDepth: 4,
}

export const COARSE_COLLIDER_CONVEX_DECOMPOSITION_CONFIG: ColliderConvexDecompositionConfig = {
  ...DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_CONFIG,
  maxHulls: 4,
  maxRecursionDepth: 1,
}

export const ULTRA_COLLIDER_CONVEX_DECOMPOSITION_CONFIG: ColliderConvexDecompositionConfig = {
  ...DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_CONFIG,
  maxHulls: 64,
  voxelResolution: 400000,
  minVolumePercentError: 0.5,
  maxRecursionDepth: 6,
}

const clampInteger = (value: unknown, fallback: number, min: number, max: number): number => {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
  return Math.min(max, Math.max(min, numeric))
}

const clampNumber = (value: unknown, fallback: number, min: number, max: number): number => {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.min(max, Math.max(min, numeric))
}

export function clampColliderConvexDecompositionConfig(
  config: Partial<ColliderConvexDecompositionCustomConfig> | null | undefined,
): ColliderConvexDecompositionCustomConfig {
  const defaults = DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_CONFIG
  return {
    maxHulls: clampInteger(config?.maxHulls, defaults.maxHulls, 1, 128),
    voxelResolution: clampInteger(config?.voxelResolution, defaults.voxelResolution, 10000, 800000),
    maxVerticesPerHull: clampInteger(config?.maxVerticesPerHull, defaults.maxVerticesPerHull, 4, 64),
    minVolumePercentError: clampNumber(config?.minVolumePercentError, defaults.minVolumePercentError, 0.01, 100),
    maxRecursionDepth: clampInteger(config?.maxRecursionDepth, defaults.maxRecursionDepth, 0, 8),
    shrinkWrap: typeof config?.shrinkWrap === 'boolean' ? config.shrinkWrap : defaults.shrinkWrap,
    fillMode: config?.fillMode === 'surface' || config?.fillMode === 'raycast' || config?.fillMode === 'flood'
      ? config.fillMode
      : defaults.fillMode,
    findBestPlane: typeof config?.findBestPlane === 'boolean' ? config.findBestPlane : defaults.findBestPlane,
  }
}

export function resolveColliderConvexDecompositionConfig(
  level: ColliderConvexDecompositionLevel | null | undefined,
  customConfig?: Partial<ColliderConvexDecompositionCustomConfig> | null,
): ColliderConvexDecompositionConfig {
  if (level === 'fine') {
    return FINE_COLLIDER_CONVEX_DECOMPOSITION_CONFIG
  }
  if (level === 'coarse') {
    return COARSE_COLLIDER_CONVEX_DECOMPOSITION_CONFIG
  }
  if (level === 'ultra') {
    return ULTRA_COLLIDER_CONVEX_DECOMPOSITION_CONFIG
  }
  if (level === 'custom') {
    return {
      version: 1,
      ...clampColliderConvexDecompositionConfig(customConfig),
    }
  }
  return DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_CONFIG
}

type ColliderPhysicsShapeBase = {
  offset?: ColliderVector3Tuple
  rotation?: ColliderVector3Tuple
  applyScale: boolean
}

export type ColliderPhysicsShape =
  | ({
      kind: 'box'
      halfExtents: ColliderVector3Tuple
    } & ColliderPhysicsShapeBase)
  | ({
      kind: 'convex'
      vertices: ColliderVector3Tuple[]
      faces: number[][]
    } & ColliderPhysicsShapeBase)
  | ({
      kind: 'convex-mesh'
      parts: ColliderConvexMeshPart[]
    } & ColliderPhysicsShapeBase)
  | ({
      kind: 'heightfield'
      matrix: number[][]
      elementSize: number
      width: number
      depth: number
    } & ColliderPhysicsShapeBase)
  | ({
      kind: 'static-mesh'
      vertices: ColliderVector3Tuple[]
      indices: number[]
    } & ColliderPhysicsShapeBase)
  | ({
      kind: 'sphere'
      radius: number
    } & ColliderPhysicsShapeBase)
  | ({
      kind: 'capsule'
      radius: number
      height: number
    } & ColliderPhysicsShapeBase)
  | ({
      kind: 'cylinder'
      radiusTop: number
      radiusBottom: number
      height: number
      segments?: number
    } & ColliderPhysicsShapeBase)

export const COLLIDER_METADATA_KEY = '__harmonyCollider'

export interface ColliderComponentMetadata {
  shape?: ColliderPhysicsShape | null
  generatedAt?: string
  convexSimplify?: ColliderConvexSimplifyConfig
  convexDecomposition?: ColliderConvexDecompositionConfig
}

export const DEFAULT_COLLIDER_TYPE: ColliderType = 'convex'
export const DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_LEVEL: ColliderConvexDecompositionLevel = 'default'

export function clampColliderComponentProps(
  props: Partial<ColliderComponentProps> | null | undefined,
): ColliderComponentProps {
  const normalizedColliderType: ColliderType = isColliderType(props?.colliderType)
    ? props.colliderType
    : DEFAULT_COLLIDER_TYPE
  const normalizedConvexDecompositionLevel: ColliderConvexDecompositionLevel =
    isColliderConvexDecompositionLevel(props?.convexDecompositionLevel)
      ? props.convexDecompositionLevel
      : DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_LEVEL
  const normalizedConvexDecompositionConfig = props?.convexDecompositionConfig
    ? clampColliderConvexDecompositionConfig(props.convexDecompositionConfig)
    : undefined

  let normalizedTargetNodeId: string | null = null
  if (typeof props?.targetNodeId === 'string') {
    const trimmed = props.targetNodeId.trim()
    normalizedTargetNodeId = trimmed.length ? trimmed : null
  } else if (props?.targetNodeId === null) {
    normalizedTargetNodeId = null
  }

  return {
    colliderType: normalizedColliderType,
    targetNodeId: normalizedTargetNodeId,
    convexDecompositionLevel: normalizedConvexDecompositionLevel,
    convexDecompositionConfig: normalizedConvexDecompositionConfig,
  }
}

export function cloneColliderComponentProps(props: ColliderComponentProps): ColliderComponentProps {
  return {
    colliderType: props.colliderType,
    targetNodeId: props.targetNodeId ?? null,
    convexDecompositionLevel: props.convexDecompositionLevel ?? DEFAULT_COLLIDER_CONVEX_DECOMPOSITION_LEVEL,
    convexDecompositionConfig: props.convexDecompositionConfig
      ? { ...clampColliderConvexDecompositionConfig(props.convexDecompositionConfig) }
      : undefined,
  }
}
