import type { PhysicsSceneAsset } from '@harmony/physics-core'
import type { SceneJsonExportDocument } from './core'
import type { CooperativeTaskOptions } from './cooperativeTask'

export type PhysicsSceneAssetBuildProgressPhase = 'collecting' | 'building' | 'finalizing'

export interface PhysicsSceneAssetBuildProgress {
  phase: PhysicsSceneAssetBuildProgressPhase
  loaded: number
  total: number
  label: string
  detail: string
}

export interface PhysicsSceneAssetBuildOptions extends CooperativeTaskOptions {
  onProgress?: (progress: PhysicsSceneAssetBuildProgress) => void
}

/**
 * Solver-backed rigidbodies and vehicles were removed from Harmony. The empty
 * asset keeps the legacy bridge lifecycle type-safe while never synthesizing
 * bodies from scene components.
 */
export async function buildPhysicsSceneAsset(
  _document: SceneJsonExportDocument,
  options: PhysicsSceneAssetBuildOptions = {},
): Promise<PhysicsSceneAsset> {
  options.onProgress?.({
    phase: 'finalizing',
    loaded: 1,
    total: 1,
    label: 'Kinematic scene',
    detail: 'No physics bodies generated',
  })
  return {
    format: 'harmony-physics',
    materials: [],
    shapes: [],
    bodies: [],
    vehicles: [],
    characters: [],
  }
}
