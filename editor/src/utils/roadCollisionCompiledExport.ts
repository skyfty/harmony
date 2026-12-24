import {
  ROAD_COLLISION_COMPILED_MANIFEST_VERSION,
  buildRoadCollisionCompiledManifestPath,
  serializeRoadCollisionCompiledManifest,
  type RoadCollisionCompiledManifest,
  type RoadCollisionCompiledPackage,
  type SceneJsonExportDocument,
} from '@schema/core'

type CompiledRoadCollisionExportResult = {
  manifest: RoadCollisionCompiledManifest
  manifestPath: string
  packagesByNodeId: Record<string, RoadCollisionCompiledPackage>
  files: Record<string, Uint8Array>
}

/**
 * Road collision is now queried directly from scene geometry. Compiled solver
 * bodies are no longer generated or shipped with scene packages.
 */
export function buildRoadCollisionCompiledExport(
  document: SceneJsonExportDocument,
): CompiledRoadCollisionExportResult {
  const sceneId = typeof document.id === 'string' && document.id.trim()
    ? document.id.trim()
    : 'unknown'
  const manifestPath = buildRoadCollisionCompiledManifestPath(sceneId)
  const manifest: RoadCollisionCompiledManifest = {
    version: ROAD_COLLISION_COMPILED_MANIFEST_VERSION,
    sceneId,
    revision: Math.max(0, Math.trunc(new Date(document.updatedAt).getTime()) || Date.now()),
    roads: [],
  }
  return {
    manifest,
    manifestPath,
    packagesByNodeId: {},
    files: {
      [manifestPath]: serializeRoadCollisionCompiledManifest(manifest),
    },
  }
}

export function attachRoadCollisionCompiledExportToDocument(
  document: SceneJsonExportDocument,
): RoadCollisionCompiledPackage[] {
  buildRoadCollisionCompiledExport(document)
  return []
}
