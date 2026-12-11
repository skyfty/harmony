export type CharacterMotionAuthority = 'kinematic-player' | 'physics'

type CharacterOwnedSceneNode = {
  id: string
  children?: readonly CharacterOwnedSceneNode[] | null
  components?: Record<string, { props?: unknown } | null | undefined> | null
}

export type ResolveCharacterMotionAuthorityOptions = {
  nodeId: string
  controlledNodeId: string | null | undefined
  hasCharacterController: boolean
  hasRigidbody: boolean
}

/**
 * The active local player always owns its motion in the render runtime.
 * Character controllers without a rigidbody also use the local controller so
 * authored scenes remain playable when physics is disabled.
 */
export function resolveCharacterMotionAuthority(
  options: ResolveCharacterMotionAuthorityOptions,
): CharacterMotionAuthority {
  if (!options.hasCharacterController) {
    return 'physics'
  }
  if (options.controlledNodeId === options.nodeId) {
    return 'kinematic-player'
  }
  return options.hasRigidbody ? 'physics' : 'kinematic-player'
}

/**
 * Collision worlds must omit the controller root, its render target and all
 * descendants. Harmony tracks nested runtime nodes in nodeObjectMap
 * independently, so excluding only the controller node lets a character
 * collide with its own skinned/render meshes.
 */
export function collectKinematicCharacterOwnedNodeIds(
  nodes: readonly CharacterOwnedSceneNode[] | null | undefined,
  characterControllerType = 'characterController',
): Set<string> {
  const ownedNodeIds = new Set<string>()
  if (!nodes?.length) {
    return ownedNodeIds
  }

  const nodesById = new Map<string, CharacterOwnedSceneNode>()
  const stack = [...nodes]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    nodesById.set(node.id, node)
    if (node.children?.length) {
      stack.push(...node.children)
    }
  }

  const addSubtree = (nodeId: string): void => {
    const root = nodesById.get(nodeId)
    if (!root) {
      return
    }
    const subtree = [root]
    while (subtree.length) {
      const node = subtree.pop()
      if (!node || ownedNodeIds.has(node.id)) {
        continue
      }
      ownedNodeIds.add(node.id)
      if (node.children?.length) {
        subtree.push(...node.children)
      }
    }
  }

  for (const node of nodesById.values()) {
    const component = node.components?.[characterControllerType]
    if (!component) {
      continue
    }
    addSubtree(node.id)
    const targetNodeId = component.props && typeof component.props === 'object'
      && 'targetNodeId' in component.props
      && typeof component.props.targetNodeId === 'string'
      ? component.props.targetNodeId.trim()
      : ''
    if (targetNodeId) {
      addSubtree(targetNodeId)
    }
  }

  return ownedNodeIds
}
