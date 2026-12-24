import type { SceneNode } from './core'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
} from './components/definitions/colliderComponent'
import { BOUNDARY_WALL_COMPONENT_TYPE } from './components/definitions/boundaryWallComponent'
import { FLOOR_COMPONENT_TYPE } from './components/definitions/floorComponent'
import { GROUND_COLLISION_SOURCE_COMPONENT_TYPE } from './components/definitions/groundCollisionSourceComponent'
import { MODEL_COLLISION_COMPONENT_TYPE } from './components/definitions/modelCollisionComponent'
import { ROAD_COMPONENT_TYPE } from './components/definitions/roadComponent'
import { WALL_COMPONENT_TYPE } from './components/definitions/wallComponent'

export type CharacterCollisionSourceKind =
  | 'colliderMesh'
  | 'modelCollision'
  | 'boundaryWall'
  | 'builtInShape'
  | 'groundSampler'
  | 'none'

function isEnabledComponent(
  node: SceneNode,
  componentType: string,
): boolean {
  const component = node.components?.[componentType]
  return Boolean(component && component.enabled !== false)
}

function isBuiltInCollisionShapeSource(node: SceneNode): boolean {
  const type = node.dynamicMesh?.type
  if (type === 'Wall' || type === 'Floor' || type === 'Road') {
    return true
  }
  return isEnabledComponent(node, WALL_COMPONENT_TYPE)
    || isEnabledComponent(node, FLOOR_COMPONENT_TYPE)
    || isEnabledComponent(node, ROAD_COMPONENT_TYPE)
}

/**
 * Resolves the single authority that may provide non-physics character
 * collision for a scene node. Ordinary render meshes are not implicit sources.
 */
export function resolveCharacterCollisionSource(node: SceneNode): CharacterCollisionSourceKind {
  if (isEnabledComponent(node, COLLIDER_MESH_COMPONENT_TYPE)) {
    return 'colliderMesh'
  }

  if (
    isEnabledComponent(node, MODEL_COLLISION_COMPONENT_TYPE)
    || node.dynamicMesh?.type === 'ModelCollision'
  ) {
    return 'modelCollision'
  }

  if (isEnabledComponent(node, BOUNDARY_WALL_COMPONENT_TYPE)) {
    return 'boundaryWall'
  }

  if (isBuiltInCollisionShapeSource(node)) {
    return 'builtInShape'
  }

  if (isEnabledComponent(node, GROUND_COLLISION_SOURCE_COMPONENT_TYPE)) {
    return 'groundSampler'
  }

  return 'none'
}

export function isCharacterCollisionMeshSource(
  kind: CharacterCollisionSourceKind,
): boolean {
  return kind !== 'none' && kind !== 'groundSampler'
}

export function collectCharacterCollisionSourceNodeIds(
  nodes: SceneNode[] | null | undefined,
): string[] {
  if (!Array.isArray(nodes) || !nodes.length) {
    return []
  }
  const ids: string[] = []
  const stack = [...nodes]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    if (isCharacterCollisionMeshSource(resolveCharacterCollisionSource(node))) {
      ids.push(node.id)
    }
    if (node.children?.length) {
      stack.push(...node.children)
    }
  }
  return ids
}
