import type { Object3D } from 'three'
import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'
import type { SceneNode, SceneNodeComponentState } from '../../index'
import {
  SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE,
  SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE_MAX,
  SIGNBOARD_NEAR_HIDE_DISTANCE,
  SIGNBOARD_NEAR_HIDE_DISTANCE_MAX,
  resolveSignboardDirectionGuidanceMinDistance,
  resolveSignboardNearHideDistance,
  type SignboardPresentationOptions,
} from '../../signboardOverlay'

export const SIGNBOARD_COMPONENT_TYPE = 'signboard'

export interface SignboardComponentProps extends SignboardPresentationOptions {
  label: string
}

export function clampSignboardComponentProps(
  props: Partial<SignboardComponentProps> | null | undefined,
): SignboardComponentProps {
  return {
    label: typeof props?.label === 'string' ? props.label : '',
    showLabel: props?.showLabel !== false,
    showDistance: props?.showDistance !== false,
    showPunchBadge: props?.showPunchBadge !== false,
    showDirectionGuidance: props?.showDirectionGuidance !== false,
    hideWhenNotVisible: props?.hideWhenNotVisible !== false,
    nearHideDistance: resolveSignboardNearHideDistance(props?.nearHideDistance),
    directionGuidanceMinDistance: resolveSignboardDirectionGuidanceMinDistance(
      props?.directionGuidanceMinDistance,
    ),
  }
}

export function cloneSignboardComponentProps(props: SignboardComponentProps): SignboardComponentProps {
  return {
    label: props.label,
    showLabel: props.showLabel !== false,
    showDistance: props.showDistance !== false,
    showPunchBadge: props.showPunchBadge !== false,
    showDirectionGuidance: props.showDirectionGuidance !== false,
    hideWhenNotVisible: props.hideWhenNotVisible !== false,
    nearHideDistance: resolveSignboardNearHideDistance(props.nearHideDistance),
    directionGuidanceMinDistance: resolveSignboardDirectionGuidanceMinDistance(
      props.directionGuidanceMinDistance,
    ),
  }
}

class SignboardComponent extends Component<SignboardComponentProps> {
  constructor(context: ComponentRuntimeContext<SignboardComponentProps>) {
    super(context)
  }

  private applyRuntimeState(object: Object3D | null): void {
    if (!object) {
      return
    }

    const userData = object.userData ?? (object.userData = {})
    if (!this.context.isEnabled()) {
      if (userData.signboard) {
        userData.signboard = false
      }
      return
    }

    userData.signboard = true
  }

  onRuntimeAttached(object: Object3D | null): void {
    this.applyRuntimeState(object)
  }

  onPropsUpdated(): void {
    this.applyRuntimeState(this.context.getRuntimeObject())
  }

  onEnabledChanged(_enabled: boolean): void {
    this.applyRuntimeState(this.context.getRuntimeObject())
  }
}

const signboardComponentDefinition: ComponentDefinition<SignboardComponentProps> = {
  type: SIGNBOARD_COMPONENT_TYPE,
  label: 'Signboard',
  icon: 'mdi-sign-direction',
  order: 47,
  inspector: [
    {
      id: 'content',
      label: 'Content',
      fields: [
        {
          kind: 'text',
          key: 'label',
          label: 'Display / scenic name',
          placeholder: 'Shown on the signboard and scenic guide',
        },
      ],
    },
    {
      id: 'display',
      label: 'Display',
      fields: [
        { kind: 'boolean', key: 'showLabel', label: 'Show Name' },
        { kind: 'boolean', key: 'showDistance', label: 'Show Distance' },
        { kind: 'boolean', key: 'showPunchBadge', label: 'Show Completion Badge' },
        { kind: 'boolean', key: 'showDirectionGuidance', label: 'Show Direction Guidance' },
        {
          kind: 'number',
          key: 'directionGuidanceMinDistance',
          label: 'Direction Guidance Min Distance (m)',
          min: 0,
          max: SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE_MAX,
          step: 0.5,
        },
        { kind: 'boolean', key: 'hideWhenNotVisible', label: 'Hide When Not Visible' },
        {
          kind: 'number',
          key: 'nearHideDistance',
          label: 'Near Hide Distance (m)',
          min: 0,
          max: SIGNBOARD_NEAR_HIDE_DISTANCE_MAX,
          step: 0.5,
        },
      ],
    },
  ],
  canAttach(_node: SceneNode) {
    return true
  },
  createDefaultProps(_node: SceneNode) {
    return {
      label: '',
      showLabel: true,
      showDistance: true,
      showPunchBadge: true,
      showDirectionGuidance: true,
      hideWhenNotVisible: true,
      nearHideDistance: SIGNBOARD_NEAR_HIDE_DISTANCE,
      directionGuidanceMinDistance: SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE,
    }
  },
  createInstance(context) {
    return new SignboardComponent(context)
  },
}

componentManager.registerDefinition(signboardComponentDefinition)

export function createSignboardComponentState(
  node: SceneNode,
  overrides?: Partial<SignboardComponentProps>,
  options: { id?: string; enabled?: boolean } = {},
): SceneNodeComponentState<SignboardComponentProps> {
  const defaults = signboardComponentDefinition.createDefaultProps(node)
  const merged = clampSignboardComponentProps({
    label: overrides?.label ?? defaults.label,
    showLabel: overrides?.showLabel ?? defaults.showLabel,
    showDistance: overrides?.showDistance ?? defaults.showDistance,
    showPunchBadge: overrides?.showPunchBadge ?? defaults.showPunchBadge,
    showDirectionGuidance: overrides?.showDirectionGuidance ?? defaults.showDirectionGuidance,
    hideWhenNotVisible: overrides?.hideWhenNotVisible ?? defaults.hideWhenNotVisible,
    nearHideDistance: overrides?.nearHideDistance ?? defaults.nearHideDistance,
    directionGuidanceMinDistance:
      overrides?.directionGuidanceMinDistance ?? defaults.directionGuidanceMinDistance,
  })
  return {
    id: options.id ?? '',
    type: SIGNBOARD_COMPONENT_TYPE,
    enabled: options.enabled ?? true,
    props: merged,
  }
}

export { signboardComponentDefinition }
