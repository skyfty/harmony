import type {
  TerrainBounds,
  TerrainQualityPreset,
  TerrainRegion,
} from './protocol'
import { cloneTerrainBounds } from './protocol'

export interface StreamedTerrainComponentProps {
  assetId: string
  descriptorUrl: string
  descriptor: import('./protocol').TerrainDescriptorV1 | null
  activeRegion: TerrainRegion | null
  maxDepth: number | null
  maxQuality: TerrainQualityPreset | 'unlimited'
  enableRender: boolean
  enableQueries: boolean
  enableCollision: boolean
  priority: number
  verticalOffset: number
  preloadRevision: string | null
}

export const DEFAULT_TERRAIN_BOUNDS: TerrainBounds = {
  min: [-1000, -1000, -1000],
  max: [1000, 1000, 1000],
}

export function createDefaultStreamedTerrainComponentProps(): StreamedTerrainComponentProps {
  return {
    assetId: '',
    descriptorUrl: '',
    descriptor: null,
    activeRegion: null,
    maxDepth: null,
    maxQuality: 'high',
    enableRender: true,
    enableQueries: true,
    enableCollision: true,
    priority: 0,
    verticalOffset: 0,
    preloadRevision: null,
  }
}

export function clampStreamedTerrainComponentProps(
  value: Partial<StreamedTerrainComponentProps> | null | undefined,
  fallbackAssetId = '',
  fallbackDescriptorUrl = '',
): StreamedTerrainComponentProps {
  const defaults = createDefaultStreamedTerrainComponentProps()
  const rawMaxDepth = value?.maxDepth
  const maxDepth = typeof rawMaxDepth === 'number' && Number.isFinite(rawMaxDepth)
    ? Math.max(0, Math.floor(rawMaxDepth))
    : null
  const maxQuality = value?.maxQuality === 'low'
    || value?.maxQuality === 'medium'
    || value?.maxQuality === 'high'
    || value?.maxQuality === 'ultra'
    || value?.maxQuality === 'unlimited'
    ? value.maxQuality
    : defaults.maxQuality
  const priority = typeof value?.priority === 'number' && Number.isFinite(value.priority)
    ? value.priority
    : defaults.priority
  const verticalOffset = typeof value?.verticalOffset === 'number' && Number.isFinite(value.verticalOffset)
    ? value.verticalOffset
    : defaults.verticalOffset
  const activeRegion = value?.activeRegion?.bounds
    ? {
        bounds: cloneTerrainBounds(value.activeRegion.bounds),
        excludedPolygons: value.activeRegion.excludedPolygons?.map((polygon) => (
          polygon.map(([x, z]) => [x, z] as [number, number])
        )),
      }
    : null
  return {
    assetId: typeof value?.assetId === 'string' && value.assetId.trim()
      ? value.assetId.trim()
      : fallbackAssetId,
    descriptorUrl: typeof value?.descriptorUrl === 'string' && value.descriptorUrl.trim()
      ? value.descriptorUrl.trim()
      : fallbackDescriptorUrl,
    descriptor: value?.descriptor ?? null,
    activeRegion,
    maxDepth,
    maxQuality,
    enableRender: value?.enableRender !== false,
    enableQueries: value?.enableQueries !== false,
    enableCollision: value?.enableCollision !== false,
    priority,
    verticalOffset,
    preloadRevision: typeof value?.preloadRevision === 'string' && value.preloadRevision
      ? value.preloadRevision
      : null,
  }
}
