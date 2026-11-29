import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'
import type { SceneNode, SceneNodeComponentState } from '../../index'
import { CHARACTER_CONTROLLER_COMPONENT_TYPE } from './characterControllerComponent'
import { VEHICLE_COMPONENT_TYPE } from './vehicleComponent'

export const CAMERA_AVOIDANCE_COMPONENT_TYPE = 'cameraAvoidance'

export interface CameraAvoidanceComponentProps {
  probeRadius: number
  minimumDistance: number
  pivotHeight: number
  raiseEnabled: boolean
  raiseHeight: number
  shoulderEnabled: boolean
  shoulderOffset: number
  returnDelaySeconds: number
  returnSpeed: number
}

export const DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS: CameraAvoidanceComponentProps = {
  probeRadius: 0.3,
  minimumDistance: 1,
  pivotHeight: 1.2,
  raiseEnabled: true,
  raiseHeight: 1.2,
  shoulderEnabled: true,
  shoulderOffset: 0.75,
  returnDelaySeconds: 0.2,
  returnSpeed: 3,
}

function clampNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return fallback
  }
  return Math.min(maximum, Math.max(minimum, numeric))
}

function clampBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') {
    return value
  }
  if (value === 1 || value === '1' || value === 'true') {
    return true
  }
  if (value === 0 || value === '0' || value === 'false') {
    return false
  }
  return fallback
}

export function clampCameraAvoidanceComponentProps(
  props: Partial<CameraAvoidanceComponentProps> | null | undefined,
): CameraAvoidanceComponentProps {
  return {
    probeRadius: clampNumber(props?.probeRadius, DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.probeRadius, 0.05, 1),
    minimumDistance: clampNumber(props?.minimumDistance, DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.minimumDistance, 0.2, 5),
    pivotHeight: clampNumber(props?.pivotHeight, DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.pivotHeight, 0, 4),
    raiseEnabled: clampBoolean(props?.raiseEnabled, DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.raiseEnabled),
    raiseHeight: clampNumber(props?.raiseHeight, DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.raiseHeight, 0, 3),
    shoulderEnabled: clampBoolean(props?.shoulderEnabled, DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.shoulderEnabled),
    shoulderOffset: clampNumber(
      props?.shoulderOffset,
      DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.shoulderOffset,
      0,
      3,
    ),
    returnDelaySeconds: clampNumber(
      props?.returnDelaySeconds,
      DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.returnDelaySeconds,
      0,
      2,
    ),
    returnSpeed: clampNumber(props?.returnSpeed, DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS.returnSpeed, 0.1, 20),
  }
}

export function cloneCameraAvoidanceComponentProps(
  props: CameraAvoidanceComponentProps,
): CameraAvoidanceComponentProps {
  return {
    probeRadius: props.probeRadius,
    minimumDistance: props.minimumDistance,
    pivotHeight: props.pivotHeight,
    raiseEnabled: props.raiseEnabled,
    raiseHeight: props.raiseHeight,
    shoulderEnabled: props.shoulderEnabled,
    shoulderOffset: props.shoulderOffset,
    returnDelaySeconds: props.returnDelaySeconds,
    returnSpeed: props.returnSpeed,
  }
}

export function resolveCameraAvoidanceComponent(
  node: SceneNode | null | undefined,
): SceneNodeComponentState<CameraAvoidanceComponentProps> | null {
  const component = node?.components?.[CAMERA_AVOIDANCE_COMPONENT_TYPE] as
    | SceneNodeComponentState<CameraAvoidanceComponentProps>
    | undefined
  return component ?? null
}

class CameraAvoidanceComponent extends Component<CameraAvoidanceComponentProps> {
  constructor(context: ComponentRuntimeContext<CameraAvoidanceComponentProps>) {
    super(context)
  }
}

const cameraAvoidanceComponentDefinition: ComponentDefinition<CameraAvoidanceComponentProps> = {
  type: CAMERA_AVOIDANCE_COMPONENT_TYPE,
  label: 'Camera Avoidance',
  description: 'Keeps a character or vehicle follow camera clear of walls and other obstacles.',
  icon: 'mdi-camera-wireless-outline',
  order: 166,
  inspector: [
    {
      id: 'basic',
      label: 'Camera avoidance',
      fields: [
        {
          kind: 'number',
          key: 'probeRadius',
          label: 'Probe radius (m)',
          min: 0.05,
          max: 1,
          step: 0.05,
          precision: 2,
        },
        {
          kind: 'number',
          key: 'minimumDistance',
          label: 'Minimum distance (m)',
          min: 0.2,
          max: 5,
          step: 0.1,
          precision: 2,
        },
        { kind: 'boolean', key: 'raiseEnabled', label: 'Raise in tight spaces' },
        { kind: 'boolean', key: 'shoulderEnabled', label: 'Use shoulder views' },
        {
          kind: 'number',
          key: 'returnDelaySeconds',
          label: 'Return delay (s)',
          min: 0,
          max: 2,
          step: 0.05,
          precision: 2,
        },
        {
          kind: 'number',
          key: 'returnSpeed',
          label: 'Return speed',
          min: 0.1,
          max: 20,
          step: 0.1,
          precision: 2,
        },
      ],
    },
    {
      id: 'advanced',
      label: 'Advanced',
      fields: [
        {
          kind: 'number',
          key: 'pivotHeight',
          label: 'Pivot height (m)',
          min: 0,
          max: 4,
          step: 0.1,
          precision: 2,
        },
        {
          kind: 'number',
          key: 'raiseHeight',
          label: 'Raise height (m)',
          min: 0,
          max: 3,
          step: 0.1,
          precision: 2,
        },
        {
          kind: 'number',
          key: 'shoulderOffset',
          label: 'Shoulder offset (m)',
          min: 0,
          max: 3,
          step: 0.05,
          precision: 2,
        },
      ],
    },
  ],
  canAttach(node: SceneNode) {
    return Boolean(
      node.components?.[CHARACTER_CONTROLLER_COMPONENT_TYPE]
      || node.components?.[VEHICLE_COMPONENT_TYPE],
    )
  },
  createDefaultProps() {
    return clampCameraAvoidanceComponentProps(null)
  },
  createInstance(context) {
    return new CameraAvoidanceComponent(context)
  },
}

componentManager.registerDefinition(cameraAvoidanceComponentDefinition)

export function createCameraAvoidanceComponentState(
  node: SceneNode,
  overrides?: Partial<CameraAvoidanceComponentProps>,
  options: { id?: string; enabled?: boolean } = {},
): SceneNodeComponentState<CameraAvoidanceComponentProps> {
  return {
    id: options.id ?? '',
    type: CAMERA_AVOIDANCE_COMPONENT_TYPE,
    enabled: options.enabled ?? true,
    props: clampCameraAvoidanceComponentProps({
      ...cameraAvoidanceComponentDefinition.createDefaultProps(node),
      ...overrides,
    }),
  }
}

export { cameraAvoidanceComponentDefinition }
