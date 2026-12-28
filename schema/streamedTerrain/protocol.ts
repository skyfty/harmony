export const HARMONY_STREAMED_TERRAIN_KIND = 'harmony-streamed-terrain' as const
export const HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION = 1 as const
export const HARMONY_STREAMED_TERRAIN_EXTENSION = '.hterrain' as const

export type TerrainVector3 = [number, number, number]
export type TerrainBounds = {
  min: TerrainVector3
  max: TerrainVector3
}

export type TerrainHeightDatum = {
  kind: 'ellipsoid' | 'orthometric' | 'local'
  name: string
  offsetToEllipsoidMeters: number
}

export type TerrainCoordinateSystem = {
  kind: 'local-enu' | 'wgs84-ecef' | 'utm'
  origin: {
    longitude: number
    latitude: number
    ellipsoidHeight: number
  }
  sourceSrid: number | null
  heightDatum: TerrainHeightDatum
}

export type TerrainContentRef = {
  url: string
  sha256: string
  byteLength: number
  contentType: 'application/vnd.harmony.terrain-mesh+v1' | 'image/ktx2' | 'image/png' | 'image/jpeg'
}

export type TerrainRenderBlock = {
  geometry: TerrainContentRef
  baseColorTexture: TerrainContentRef | null
}

export type TerrainQueryBlock = {
  surface: TerrainContentRef
}

export type TerrainProceduralBlockRefs = {
  roads?: TerrainContentRef
  vegetation?: TerrainContentRef
  roadCollision?: TerrainContentRef
}

export type TerrainTreeNode = {
  id: string
  path: string
  depth: number
  bounds: TerrainBounds
  geometricError: number
  refine: 'replace' | 'add'
  render: TerrainRenderBlock | null
  query: TerrainQueryBlock | null
  procedural: TerrainProceduralBlockRefs
  childPageUrl: string | null
}

export type TerrainTreePage = {
  schemaVersion: typeof HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION
  assetId: string
  revision: string
  nodes: TerrainTreeNode[]
}

export type TerrainQualityProfile = {
  id: string
  maxScreenSpaceError: number
  memoryBudgetBytes: number
  persistentBudgetBytes: number
  concurrency: number
}

/**
 * The small, public config asset stored as `.hterrain`. It deliberately does
 * not contain the tile tree: consumers first read the root page and then fetch
 * only the branches selected by the camera and the scene's hard bounds.
 */
export type TerrainDescriptorV1 = {
  kind: typeof HARMONY_STREAMED_TERRAIN_KIND
  schemaVersion: typeof HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION
  assetId: string
  revision: string
  name: string
  baseUrl: string
  rootPageUrl: string
  bounds: TerrainBounds
  coordinateSystem: TerrainCoordinateSystem
  profiles: TerrainQualityProfile[]
  sourceArchiveSha256: string
  buildFingerprint: string
  public: true
}

export type TerrainAssetRevisionSummary = {
  revision: string
  descriptorUrl: string
  createdAt: string
  publishedAt: string | null
  sourceSha256: string
  buildFingerprint: string
  nodeCount: number
  renderBlockCount: number
  queryBlockCount: number
  textureCount: number
  sourceBytes: number
  builtBytes: number
}

export type TerrainBuildStatus =
  | 'queued'
  | 'preflighting'
  | 'building'
  | 'validating'
  | 'ready'
  | 'publishing'
  | 'published'
  | 'failed'
  | 'cancelled'

export type TerrainBuildJob = {
  id: string
  assetId: string
  revision: string | null
  status: TerrainBuildStatus
  progress: number
  phase: string
  message: string | null
  createdAt: string
  updatedAt: string
}

export type TerrainRegion = {
  bounds: TerrainBounds
  excludedPolygons?: Array<Array<[number, number]>>
}

export type TerrainQualityPreset = 'low' | 'medium' | 'high' | 'ultra'

export type TerrainSurfaceQueryResult = {
  height: number
  normal: TerrainVector3
  surface: 'base' | 'road'
  nodeId: string
  revision: string
}

export function isTerrainDescriptor(value: unknown): value is TerrainDescriptorV1 {
  if (!value || typeof value !== 'object') {
    return false
  }
  const candidate = value as Partial<TerrainDescriptorV1>
  return candidate.kind === HARMONY_STREAMED_TERRAIN_KIND
    && candidate.schemaVersion === HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION
    && typeof candidate.assetId === 'string'
    && typeof candidate.revision === 'string'
    && typeof candidate.rootPageUrl === 'string'
    && typeof candidate.baseUrl === 'string'
    && typeof candidate.sourceArchiveSha256 === 'string'
}

export function cloneTerrainBounds(bounds: TerrainBounds): TerrainBounds {
  return {
    min: [...bounds.min] as TerrainVector3,
    max: [...bounds.max] as TerrainVector3,
  }
}

export function emptyTerrainBounds(): TerrainBounds {
  return {
    min: [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
    max: [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY],
  }
}

export function expandTerrainBounds(target: TerrainBounds, source: TerrainBounds): void {
  for (let axis = 0; axis < 3; axis += 1) {
    target.min[axis] = Math.min(target.min[axis]!, source.min[axis]!)
    target.max[axis] = Math.max(target.max[axis]!, source.max[axis]!)
  }
}

export function terrainBoundsIntersect(a: TerrainBounds, b: TerrainBounds): boolean {
  return a.min[0] <= b.max[0] && a.max[0] >= b.min[0]
    && a.min[1] <= b.max[1] && a.max[1] >= b.min[1]
    && a.min[2] <= b.max[2] && a.max[2] >= b.min[2]
}

export function terrainBoundsContain(outer: TerrainBounds, inner: TerrainBounds): boolean {
  return outer.min[0] <= inner.min[0] && outer.max[0] >= inner.max[0]
    && outer.min[1] <= inner.min[1] && outer.max[1] >= inner.max[1]
    && outer.min[2] <= inner.min[2] && outer.max[2] >= inner.max[2]
}

export function terrainBoundsCenter(bounds: TerrainBounds): TerrainVector3 {
  return [
    (bounds.min[0] + bounds.max[0]) * 0.5,
    (bounds.min[1] + bounds.max[1]) * 0.5,
    (bounds.min[2] + bounds.max[2]) * 0.5,
  ]
}

export function pointInsideTerrainRegion(
  x: number,
  z: number,
  bounds: TerrainBounds,
  excludedPolygons: Array<Array<[number, number]>> = [],
): boolean {
  if (x < bounds.min[0] || x > bounds.max[0] || z < bounds.min[2] || z > bounds.max[2]) {
    return false
  }
  for (const polygon of excludedPolygons) {
    if (pointInPolygon(x, z, polygon)) {
      return false
    }
  }
  return true
}

export function terrainBoundsIntersectsRegion(
  bounds: TerrainBounds,
  regionBounds: TerrainBounds,
  excludedPolygons: Array<Array<[number, number]>> = [],
): boolean {
  if (!terrainBoundsIntersect(bounds, regionBounds)) {
    return false
  }
  if (!excludedPolygons.length) {
    return true
  }
  const corners: Array<[number, number]> = [
    [Math.max(bounds.min[0], regionBounds.min[0]), Math.max(bounds.min[2], regionBounds.min[2])],
    [Math.min(bounds.max[0], regionBounds.max[0]), Math.max(bounds.min[2], regionBounds.min[2])],
    [Math.max(bounds.min[0], regionBounds.min[0]), Math.min(bounds.max[2], regionBounds.max[2])],
    [Math.min(bounds.max[0], regionBounds.max[0]), Math.min(bounds.max[2], regionBounds.max[2])],
  ]
  const centerX = (Math.max(bounds.min[0], regionBounds.min[0]) + Math.min(bounds.max[0], regionBounds.max[0])) * 0.5
  const centerZ = (Math.max(bounds.min[2], regionBounds.min[2]) + Math.min(bounds.max[2], regionBounds.max[2])) * 0.5
  return corners.some(([x, z]) => pointInsideTerrainRegion(x, z, regionBounds, excludedPolygons))
    || pointInsideTerrainRegion(centerX, centerZ, regionBounds, excludedPolygons)
}

function pointInPolygon(x: number, z: number, polygon: Array<[number, number]>): boolean {
  if (polygon.length < 3) {
    return false
  }
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, zi] = polygon[i]!
    const [xj, zj] = polygon[j]!
    const intersects = (zi > z) !== (zj > z)
      && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi
    if (intersects) {
      inside = !inside
    }
  }
  return inside
}
