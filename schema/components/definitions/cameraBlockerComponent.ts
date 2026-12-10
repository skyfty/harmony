import type { Object3D } from 'three'

import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'
import type { SceneNode, SceneNodeComponentState } from '../../index'

export const CAMERA_BLOCKER_COMPONENT_TYPE = 'cameraBlocker'

export type CameraBlockerComponentProps = Record<string, never>

class CameraBlockerComponent extends Component<CameraBlockerComponentProps> {
  private runtimeObject: Object3D | null = null

  constructor(context: ComponentRuntimeContext<CameraBlockerComponentProps>) {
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
    object.userData.cameraBlockerEnabled = enabled
    object.userData.cameraBlockerComponentId = enabled
      ? this.context.componentId
      : null
  }
}

const cameraBlockerComponentDefinition: ComponentDefinition<CameraBlockerComponentProps> = {
  type: CAMERA_BLOCKER_COMPONENT_TYPE,
  label: 'Camera Blocker',
  description: 'Marks a visible wall or model as an obstacle for character follow-camera and camera shot collision checks.',
  icon: 'mdi-wall',
  order: 167,
  inspector: [],
  canAttach(node: SceneNode) {
    return node.nodeType === 'Mesh' || node.nodeType === 'Group'
  },
  createDefaultProps() {
    return {}
  },
  createInstance(context) {
    return new CameraBlockerComponent(context)
  },
}

componentManager.registerDefinition(cameraBlockerComponentDefinition)

export function createCameraBlockerComponentState(
  node: SceneNode,
  options: { id?: string; enabled?: boolean } = {},
): SceneNodeComponentState<CameraBlockerComponentProps> {
  return {
    id: options.id ?? '',
    type: CAMERA_BLOCKER_COMPONENT_TYPE,
    enabled: options.enabled ?? true,
    props: cameraBlockerComponentDefinition.createDefaultProps(node),
  }
}

export { cameraBlockerComponentDefinition }
