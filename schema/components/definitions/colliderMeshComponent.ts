import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'
import type { SceneNode, SceneNodeComponentState } from '../../index'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  clampColliderComponentProps,
  type ColliderComponentProps,
} from './colliderComponent'

export type ColliderMeshComponentProps = ColliderComponentProps

class ColliderMeshComponent extends Component<ColliderMeshComponentProps> {
  constructor(context: ComponentRuntimeContext<ColliderMeshComponentProps>) {
    super(context)
  }
}

const colliderMeshComponentDefinition: ComponentDefinition<ColliderMeshComponentProps> = {
  type: COLLIDER_MESH_COMPONENT_TYPE,
  label: 'Collider Mesh',
  description: 'Provides a non-physics collision mesh for character and vehicle movement.',
  icon: 'mdi-vector-polygon',
  order: 149,
  inspector: [],
  canAttach(node: SceneNode) {
    const nodeType = node.nodeType?.toLowerCase?.() ?? ''
    if (nodeType === 'light' || nodeType === 'environment') {
      return false
    }
    return true
  },
  createDefaultProps(node: SceneNode) {
    return clampColliderComponentProps({
      targetNodeId: node.id ?? null,
    })
  },
  createInstance(context) {
    return new ColliderMeshComponent(context)
  },
}

componentManager.registerDefinition(colliderMeshComponentDefinition)

export function createColliderMeshComponentState(
  node: SceneNode,
  overrides?: Partial<ColliderMeshComponentProps>,
  options: { id?: string; enabled?: boolean } = {},
): SceneNodeComponentState<ColliderMeshComponentProps> {
  const defaults = colliderMeshComponentDefinition.createDefaultProps(node)
  return {
    id: options.id ?? '',
    type: COLLIDER_MESH_COMPONENT_TYPE,
    enabled: options.enabled ?? true,
    props: clampColliderComponentProps({
      ...defaults,
      ...overrides,
    }),
  }
}

export { colliderMeshComponentDefinition }
