import type { Object3D } from 'three'

import type { SceneNode, SceneNodeComponentState } from '../../core'
import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'

export const CAMERA_ZONE_COMPONENT_TYPE = 'cameraZone'

export interface CameraZoneComponentProps {
  priority: number
  enterPadding: number
  exitPadding: number
  verticalMinOffset: number
  verticalMaxOffset: number
  cameraDistance: number
  cameraHeight: number
  targetLift: number
  targetForward: number
  fastFollowEnabled: boolean
  obstaclePullInRatio: number
}

export const DEFAULT_CAMERA_ZONE_PRIORITY = 0
export const DEFAULT_CAMERA_ZONE_ENTER_PADDING = 0
export const DEFAULT_CAMERA_ZONE_EXIT_PADDING = 0.25
export const DEFAULT_CAMERA_ZONE_VERTICAL_MIN_OFFSET = -0.75
export const DEFAULT_CAMERA_ZONE_VERTICAL_MAX_OFFSET = 6
export const DEFAULT_CAMERA_ZONE_CAMERA_DISTANCE = 5
export const DEFAULT_CAMERA_ZONE_CAMERA_HEIGHT = 3
export const DEFAULT_CAMERA_ZONE_TARGET_LIFT = 1
export const DEFAULT_CAMERA_ZONE_TARGET_FORWARD = 0.5
export const DEFAULT_CAMERA_ZONE_FAST_FOLLOW_ENABLED = true
export const DEFAULT_CAMERA_ZONE_OBSTACLE_PULL_IN_RATIO = 0.6

function finiteNumber(value: unknown, fallback: number): number {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : fallback
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

export function clampCameraZoneComponentProps(
  props: Partial<CameraZoneComponentProps> | null | undefined,
): CameraZoneComponentProps {
  const verticalMinOffset = clamp(
    finiteNumber(props?.verticalMinOffset, DEFAULT_CAMERA_ZONE_VERTICAL_MIN_OFFSET),
    -100,
    100,
  )
  return {
    priority: clamp(
      Math.round(finiteNumber(props?.priority, DEFAULT_CAMERA_ZONE_PRIORITY)),
      -1000,
      1000,
    ),
    enterPadding: clamp(
      finiteNumber(props?.enterPadding, DEFAULT_CAMERA_ZONE_ENTER_PADDING),
      0,
      100,
    ),
    exitPadding: clamp(
      finiteNumber(props?.exitPadding, DEFAULT_CAMERA_ZONE_EXIT_PADDING),
      0,
      100,
    ),
    verticalMinOffset,
    verticalMaxOffset: Math.max(
      verticalMinOffset,
      clamp(
        finiteNumber(props?.verticalMaxOffset, DEFAULT_CAMERA_ZONE_VERTICAL_MAX_OFFSET),
        -100,
        100,
      ),
    ),
    cameraDistance: clamp(
      finiteNumber(props?.cameraDistance, DEFAULT_CAMERA_ZONE_CAMERA_DISTANCE),
      0.1,
      100,
    ),
    cameraHeight: clamp(
      finiteNumber(props?.cameraHeight, DEFAULT_CAMERA_ZONE_CAMERA_HEIGHT),
      0,
      100,
    ),
    targetLift: clamp(
      finiteNumber(props?.targetLift, DEFAULT_CAMERA_ZONE_TARGET_LIFT),
      -100,
      100,
    ),
    targetForward: clamp(
      finiteNumber(props?.targetForward, DEFAULT_CAMERA_ZONE_TARGET_FORWARD),
      -100,
      100,
    ),
    fastFollowEnabled: props?.fastFollowEnabled !== false,
    obstaclePullInRatio: clamp(
      finiteNumber(
        props?.obstaclePullInRatio,
        DEFAULT_CAMERA_ZONE_OBSTACLE_PULL_IN_RATIO,
      ),
      0.1,
      1,
    ),
  }
}

export function cloneCameraZoneComponentProps(
  props: CameraZoneComponentProps,
): CameraZoneComponentProps {
  return { ...props }
}

class CameraZoneComponent extends Component<CameraZoneComponentProps> {
  private runtimeObject: Object3D | null = null

  constructor(context: ComponentRuntimeContext<CameraZoneComponentProps>) {
    super(context)
  }

  onRuntimeAttached(object: Object3D | null): void {
    if (this.runtimeObject && this.runtimeObject !== object) {
      this.applyRuntimeMarker(this.runtimeObject, false)
    }
    this.runtimeObject = object
    if (object) {
      this.applyRuntimeMarker(object, this.context.isEnabled())
    }
  }

  onEnabledChanged(enabled: boolean): void {
    if (this.runtimeObject) {
      this.applyRuntimeMarker(this.runtimeObject, enabled)
    }
  }

  onDestroy(): void {
    if (this.runtimeObject) {
      this.applyRuntimeMarker(this.runtimeObject, false)
    }
    this.runtimeObject = null
  }

  private applyRuntimeMarker(object: Object3D, enabled: boolean): void {
    object.userData.cameraZoneEnabled = enabled
    object.userData.cameraZoneComponentId = enabled
      ? this.context.componentId
      : null
  }
}

const cameraZoneComponentDefinition: ComponentDefinition<CameraZoneComponentProps> = {
  type: CAMERA_ZONE_COMPONENT_TYPE,
  label: 'Camera Zone',
  description: 'Overrides character follow-camera distance, height, follow speed, and obstacle pull-in inside a Region.',
  icon: 'mdi-camera-marker',
  category: 'camera',
  order: 168,
  inspector: [
    {
      id: 'activation',
      label: 'Activation',
      fields: [
        { kind: 'number', key: 'priority', label: 'Priority', min: -1000, max: 1000, step: 1, precision: 0 },
        { kind: 'number', key: 'enterPadding', label: 'Enter Padding (m)', min: 0, max: 100, step: 0.05, precision: 2 },
        { kind: 'number', key: 'exitPadding', label: 'Exit Padding (m)', min: 0, max: 100, step: 0.05, precision: 2 },
        { kind: 'number', key: 'verticalMinOffset', label: 'Lower Edge (m)', min: -100, max: 100, step: 0.1, precision: 2 },
        { kind: 'number', key: 'verticalMaxOffset', label: 'Upper Edge (m)', min: -100, max: 100, step: 0.1, precision: 2 },
      ],
    },
    {
      id: 'camera',
      label: 'Camera',
      fields: [
        { kind: 'number', key: 'cameraDistance', label: 'Distance (m)', min: 0.1, max: 100, step: 0.1, precision: 2 },
        { kind: 'number', key: 'cameraHeight', label: 'Height (m)', min: 0, max: 100, step: 0.1, precision: 2 },
        { kind: 'number', key: 'targetLift', label: 'Target Lift (m)', min: -100, max: 100, step: 0.1, precision: 2 },
        { kind: 'number', key: 'targetForward', label: 'Look Ahead (m)', min: -100, max: 100, step: 0.1, precision: 2 },
        { kind: 'boolean', key: 'fastFollowEnabled', label: 'Fast Follow' },
        { kind: 'number', key: 'obstaclePullInRatio', label: 'Obstacle Pull-in Ratio', min: 0.1, max: 1, step: 0.01, precision: 2 },
      ],
    },
  ],
  canAttach(node: SceneNode) {
    return node.dynamicMesh?.type === 'Region'
      && Array.isArray(node.dynamicMesh.vertices)
      && node.dynamicMesh.vertices.length >= 3
  },
  createDefaultProps() {
    return clampCameraZoneComponentProps(null)
  },
  createInstance(context) {
    return new CameraZoneComponent(context)
  },
}

componentManager.registerDefinition(cameraZoneComponentDefinition)

export function createCameraZoneComponentState(
  node: SceneNode,
  overrides?: Partial<CameraZoneComponentProps>,
  options: { id?: string; enabled?: boolean } = {},
): SceneNodeComponentState<CameraZoneComponentProps> {
  return {
    id: options.id ?? '',
    type: CAMERA_ZONE_COMPONENT_TYPE,
    enabled: options.enabled ?? true,
    props: cloneCameraZoneComponentProps(clampCameraZoneComponentProps({
      ...cameraZoneComponentDefinition.createDefaultProps(node),
      ...overrides,
    })),
  }
}

export { cameraZoneComponentDefinition }
