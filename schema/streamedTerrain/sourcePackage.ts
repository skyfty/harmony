import type {
  TerrainBounds,
  TerrainCoordinateSystem,
} from './protocol'

export const TERRAIN_SOURCE_PACKAGE_SCHEMA_VERSION = 1 as const
export const TERRAIN_SOURCE_MANIFEST_NAME = 'source.json' as const

export type TerrainSourceNode = {
  id: string
  bounds: TerrainBounds
  geometricError: number
  refine: 'replace' | 'add'
  mesh: string | null
  baseColorTexture: string | null
  children: TerrainSourceNode[]
}

/**
 * Offline export consumed by admin. Mesh files use the canonical `.hmesh`
 * stream format from `meshFormat.ts`; the exporter is responsible for turning
 * source glTF/3D Tiles geometry into that bounded local frame.
 */
export type TerrainSourcePackageManifest = {
  schemaVersion: typeof TERRAIN_SOURCE_PACKAGE_SCHEMA_VERSION
  name: string
  coordinateSystem: TerrainCoordinateSystem
  bounds: TerrainBounds
  root: TerrainSourceNode
  generator: {
    name: string
    version: string
  }
}
