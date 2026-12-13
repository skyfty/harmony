import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'
import type { SceneNode, SceneNodeComponentState } from '../../index'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  RIGIDBODY_COMPONENT_TYPE,
  clampColliderComponentProps,
  type ColliderComponentProps,
  type RigidbodyBodyType,
} from './colliderComponent'

export interface RigidbodyComponentProps extends ColliderComponentProps {
  mass: number
  bodyType: RigidbodyBodyType
  linearDamping: number
  angularDamping: number
  restitution: number
  friction: number
}

export const DEFAULT_RIGIDBODY_MASS = 1400
export const DEFAULT_RIGIDBODY_BODY_TYPE: RigidbodyBodyType = 'STATIC'
export const MIN_RIGIDBODY_MASS = 0
export const MAX_RIGIDBODY_MASS = 100000
export const DEFAULT_LINEAR_DAMPING = 0.01
export const DEFAULT_ANGULAR_DAMPING = 0.35
export const DEFAULT_RIGIDBODY_RESTITUTION = 0.1
export const DEFAULT_RIGIDBODY_FRICTION = 0.75

export function clampRigidbodyComponentProps(
  props: Partial<RigidbodyComponentProps> | null | undefined,
): RigidbodyComponentProps {
  const colliderProps = clampColliderComponentProps(props)
  const rawMass = typeof props?.mass === 'number' && Number.isFinite(props.mass) ? props.mass : DEFAULT_RIGIDBODY_MASS
  const normalizedMass = Math.min(MAX_RIGIDBODY_MASS, Math.max(MIN_RIGIDBODY_MASS, rawMass))
  const normalizedType: RigidbodyBodyType = props?.bodyType === 'DYNAMIC' || props?.bodyType === 'KINEMATIC'
    ? props.bodyType
    : DEFAULT_RIGIDBODY_BODY_TYPE
  const rawLinearDamping = typeof props?.linearDamping === 'number' && Number.isFinite(props.linearDamping) ? props.linearDamping : DEFAULT_LINEAR_DAMPING
  const normalizedLinearDamping = Math.max(0, Math.min(1, rawLinearDamping))

  const rawAngularDamping = typeof props?.angularDamping === 'number' && Number.isFinite(props.angularDamping) ? props.angularDamping : DEFAULT_ANGULAR_DAMPING
  const normalizedAngularDamping = Math.max(0, Math.min(1, rawAngularDamping))

  const rawRestitution = typeof props?.restitution === 'number' && Number.isFinite(props.restitution)
    ? props.restitution
    : DEFAULT_RIGIDBODY_RESTITUTION
  const normalizedRestitution = Math.max(0, Math.min(1, rawRestitution))

  const rawFriction = typeof props?.friction === 'number' && Number.isFinite(props.friction)
    ? props.friction
    : DEFAULT_RIGIDBODY_FRICTION
  const normalizedFriction = Math.max(0, Math.min(1, rawFriction))

  return {
    ...colliderProps,
    mass: normalizedMass,
    bodyType: normalizedType,
    linearDamping: normalizedLinearDamping,
    angularDamping: normalizedAngularDamping,
    restitution: normalizedRestitution,
    friction: normalizedFriction,
  }
}

export function cloneRigidbodyComponentProps(props: RigidbodyComponentProps): RigidbodyComponentProps {
  return {
    ...clampColliderComponentProps(props),
    mass: props.mass,
    bodyType: props.bodyType,
    linearDamping: props.linearDamping,
    angularDamping: props.angularDamping,
    restitution: props.restitution,
    friction: props.friction,
  }
}

class RigidbodyComponent extends Component<RigidbodyComponentProps> {
  constructor(context: ComponentRuntimeContext<RigidbodyComponentProps>) {
    super(context)
  }
}

const rigidbodyComponentDefinition: ComponentDefinition<RigidbodyComponentProps> = {
  type: RIGIDBODY_COMPONENT_TYPE,
  label: 'Rigidbody',
  icon: 'mdi-cube-scan',
  order: 150,
  inspector: [],
  canAttach(node: SceneNode) {
    const nodeType = node.nodeType?.toLowerCase?.() ?? ''
    if (nodeType === 'light' || nodeType === 'environment') {
      return false
    }
    return !node.components?.[COLLIDER_MESH_COMPONENT_TYPE]
  },
  createDefaultProps(node: SceneNode) {
    return clampRigidbodyComponentProps({
      bodyType: DEFAULT_RIGIDBODY_BODY_TYPE,
      mass: 0,
      targetNodeId: node.id ?? null,
    })
  },
  createInstance(context) {
    return new RigidbodyComponent(context)
  },
}

componentManager.registerDefinition(rigidbodyComponentDefinition)

export function createRigidbodyComponentState(
  node: SceneNode,
  overrides?: Partial<RigidbodyComponentProps>,
  options: { id?: string; enabled?: boolean } = {},
): SceneNodeComponentState<RigidbodyComponentProps> {
  const defaults = rigidbodyComponentDefinition.createDefaultProps(node)
  const props = clampRigidbodyComponentProps({
    ...defaults,
    ...overrides,
  })
  return {
    id: options.id ?? '',
    type: RIGIDBODY_COMPONENT_TYPE,
    enabled: options.enabled ?? true,
    props,
  }
}

export { rigidbodyComponentDefinition }
