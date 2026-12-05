import * as THREE from 'three'

export const IMPORTED_SHADOW_CASTER_MAX_TRIANGLES = 100_000

export interface ImportedMeshRenderPolicy {
  triangleCount: number
  castShadow: boolean
  receiveShadow: boolean
}

function resolveDrawElementCount(geometry: THREE.BufferGeometry): number {
  const availableCount = geometry.index?.count ?? geometry.getAttribute('position')?.count ?? 0
  if (!Number.isFinite(availableCount) || availableCount <= 0) {
    return 0
  }

  const drawRangeStart = Number.isFinite(geometry.drawRange.start)
    ? Math.max(0, Math.trunc(geometry.drawRange.start))
    : 0
  const remainingCount = Math.max(0, availableCount - drawRangeStart)
  const drawRangeCount = Number.isFinite(geometry.drawRange.count)
    ? Math.max(0, Math.trunc(geometry.drawRange.count))
    : remainingCount
  return Math.min(remainingCount, drawRangeCount)
}

export function resolveImportedMeshTriangleCount(mesh: THREE.Mesh): number {
  const elementCount = resolveDrawElementCount(mesh.geometry)
  const instanceCount = (mesh as THREE.InstancedMesh).isInstancedMesh
    ? Math.max(1, Math.trunc(mesh.count))
    : 1
  return Math.floor(elementCount / 3) * instanceCount
}

/**
 * Imported material side is intentionally left untouched. The asset author's
 * glTF/FBX double-sided choice is preserved, while oversized meshes stay out
 * of the shadow pass.
 */
export function applyImportedMeshRenderPolicy(mesh: THREE.Mesh): ImportedMeshRenderPolicy {
  const triangleCount = resolveImportedMeshTriangleCount(mesh)
  const policy = {
    triangleCount,
    castShadow: triangleCount > 0 && triangleCount <= IMPORTED_SHADOW_CASTER_MAX_TRIANGLES,
    receiveShadow: true,
  }
  mesh.castShadow = policy.castShadow
  mesh.receiveShadow = policy.receiveShadow
  return policy
}
