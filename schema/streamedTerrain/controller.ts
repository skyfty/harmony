import type * as THREE from 'three'
import type {
  TerrainBounds,
  TerrainDescriptorV1,
  TerrainRegion,
  TerrainSurfaceQueryResult,
} from './protocol'

export type TerrainMaterialMode = 'base' | 'replace' | 'aerial' | 'blend'

export interface TerrainStreamingStats {
  revision: string | null
  pageCount: number
  loadedRenderBlockCount: number
  loadedQueryBlockCount: number
  loadedTextureCount: number
  pendingRequestCount: number
  residentGeometryBytes: number
  residentTextureBytes: number
  lastError: string | null
}

export interface TerrainPreloadOptions {
  bounds: TerrainBounds
  maxDepth: number | null
  maxQuality: 'low' | 'medium' | 'high' | 'ultra' | 'unlimited'
  includeRender: boolean
  includeQueries: boolean
  signal?: AbortSignal
  onProgress?: (completed: number, total: number, phase: string) => void
}

export interface TerrainStreamingController {
  readonly descriptor: TerrainDescriptorV1 | null
  readonly activeRegion: TerrainRegion | null
  readonly stats: Readonly<TerrainStreamingStats>
  setMaterialMode(mode: TerrainMaterialMode): void
  setMaterialFactory(factory: ((mesh: THREE.Mesh, mode: TerrainMaterialMode) => THREE.Material) | null): void
  setTileProceduralFactory(
    factory: ((mesh: THREE.Mesh, nodeId: string) => THREE.Object3D | null) | null,
  ): void
  setProceduralOverlay(key: string, object: THREE.Object3D | null): void
  setGeneratedCollisionSurface(key: string, object: THREE.Object3D | null): void
  refresh(): Promise<void>
  querySurface(x: number, z: number): Promise<TerrainSurfaceQueryResult | null>
  queryRegion(bounds: TerrainBounds): Promise<TerrainSurfaceQueryResult[]>
  preload(options: TerrainPreloadOptions): Promise<void>
  clearPersistentCache(): Promise<void>
  dispose(): void
  onStats(listener: (stats: Readonly<TerrainStreamingStats>) => void): () => void
}
