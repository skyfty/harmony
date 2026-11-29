import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'
import type { SceneNode, SceneNodeComponentState } from '../../index'

export const CAMERA_BLOCKER_COMPONENT_TYPE = 'cameraBlocker'

export type CameraBlockerComponentProps = Record<string, never>

class CameraBlockerComponent extends Component<CameraBlockerComponentProps> {
  constructor(context: ComponentRuntimeContext<CameraBlockerComponentProps>) {
    super(context)
  }
}

const cameraBlockerComponentDefinition: ComponentDefinition<CameraBlockerComponentProps> = {
  type: CAMERA_BLOCKER_COMPONENT_TYPE,
  label: 'Camera Blocker',
  description: 'Marks a visible wall or model as an obstacle for component-enabled follow cameras.',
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
