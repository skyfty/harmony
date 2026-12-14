import type { SceneNode } from './core'
import type { ColliderPhysicsShape } from './components'
import { resolveRegionShape } from './physicsShapeResolvers'

/**
 * Builds the same thin polygon-prism collision shape used by the physics
 * exporter from a Region node's current outline.
 */
export function buildRegionColliderShape(
  node: SceneNode | null | undefined,
): Extract<ColliderPhysicsShape, { kind: 'convex-mesh' }> | null {
  if (!node || node.dynamicMesh?.type !== 'Region') {
    return null
  }
  const resolved = resolveRegionShape(node, node.dynamicMesh, new Map())
  if (!resolved?.segments.length) {
    return null
  }
  return {
    kind: 'convex-mesh',
    parts: resolved.segments.map(({ shape }) => ({
      vertices: shape.vertices,
      faces: shape.faces,
      offset: shape.offset ?? [0, 0, 0],
      rotation: shape.rotation ?? [0, 0, 0],
    })),
    offset: [0, 0, 0],
    rotation: [0, 0, 0],
    applyScale: false,
  }
}
