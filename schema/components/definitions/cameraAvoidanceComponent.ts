import type { Object3D } from 'three'

import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'
import type { SceneNode, SceneNodeComponentState } from '../../index'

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

function finite(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback
}

export function clampCameraAvoidanceComponentProps(
  props: Partial<CameraAvoidanceComponentProps> | null | undefined,
): CameraAvoidanceComponentProps {
  return {
    probeRadius: finite(props?.probeRadius, 0.3, 0.01, 5),
    minimumDistance: finite(props?.minimumDistance, 1, 0, 20),
    pivotHeight: finite(props?.pivotHeight, 1.2, 0, 10),
    raiseEnabled: props?.raiseEnabled !== false,
    raiseHeight: finite(props?.raiseHeight, 1.2, 0, 10),
    shoulderEnabled: props?.shoulderEnabled !== false,
    shoulderOffset: finite(props?.shoulderOffset, 0.75, 0, 5),
    returnDelaySeconds: finite(props?.returnDelaySeconds, 0.2, 0, 10),
    returnSpeed: finite(props?.returnSpeed, 3, 0.01, 30),
  }
}

export function cloneCameraAvoidanceComponentProps(
  props: CameraAvoidanceComponentProps,
): CameraAvoidanceComponentProps {
  return clampCameraAvoidanceComponentProps(props)
}

class CameraAvoidanceComponent extends Component<CameraAvoidanceComponentProps> {
  private runtimeObject: Object3D | null = null

  constructor(context: ComponentRuntimeContext<CameraAvoidanceComponentProps>) {
    super(context)
  }

  private applyRuntimeState(object: Object3D | null): void {
    if (!object) {
      return
    }
    if (!this.context.isEnabled()) {
      delete object.userData.cameraAvoidance
      return
    }
    object.userData.cameraAvoidance = {
      ...clampCameraAvoidanceComponentProps(this.context.getProps()),
      componentId: this.context.componentId,
    }
  }

  onRuntimeAttached(object: Object3D | null): void {
    if (this.runtimeObject && this.runtimeObject !== object) {
      delete this.runtimeObject.userData.cameraAvoidance
    }
    this.runtimeObject = object
    this.applyRuntimeState(object)
  }

  onPropsUpdated(): void {
    this.applyRuntimeState(this.context.getRuntimeObject())
  }

  onEnabledChanged(): void {
    this.applyRuntimeState(this.context.getRuntimeObject())
  }

  onDestroy(): void {
    if (this.runtimeObject) {
      delete this.runtimeObject.userData.cameraAvoidance
    }
    this.runtimeObject = null
  }
}

const cameraAvoidanceComponentDefinition: ComponentDefinition<CameraAvoidanceComponentProps> = {
  type: CAMERA_AVOIDANCE_COMPONENT_TYPE,
  label: 'Camera Avoidance',
  description: 'Configures follow-camera obstacle avoidance, vertical raise and shoulder offset for a character.',
  icon: 'mdi-camera-control',
  order: 168,
  inspector: [
    {
      id: 'detection',
      label: 'Detection',
      fields: [
        { kind: 'number', key: 'probeRadius', label: 'Probe Radius (m)', min: 0.01, max: 5, step: 0.05 },
        { kind: 'number', key: 'minimumDistance', label: 'Minimum Distance (m)', min: 0, max: 20, step: 0.1 },
        { kind: 'number', key: 'pivotHeight', label: 'Pivot Height (m)', min: 0, max: 10, step: 0.1 },
      ],
    },
    {
      id: 'response',
      label: 'Response',
      fields: [
        { kind: 'boolean', key: 'raiseEnabled', label: 'Raise Camera' },
        { kind: 'number', key: 'raiseHeight', label: 'Raise Height (m)', min: 0, max: 10, step: 0.1 },
        { kind: 'boolean', key: 'shoulderEnabled', label: 'Shoulder Offset' },
        { kind: 'number', key: 'shoulderOffset', label: 'Shoulder Offset (m)', min: 0, max: 5, step: 0.05 },
        { kind: 'number', key: 'returnDelaySeconds', label: 'Return Delay (s)', min: 0, max: 10, step: 0.05 },
        { kind: 'number', key: 'returnSpeed', label: 'Return Speed', min: 0.01, max: 30, step: 0.1 },
      ],
    },
  ],
  canAttach(node: SceneNode) {
    return Boolean(node.components?.characterController)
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
