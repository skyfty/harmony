import * as THREE from 'three'
import type {
  CameraShotBehaviorParams,
  SceneNode,
  SceneNodeComponentState,
} from '@schema/core'
import { createCameraShotTimeline } from '@schema/behaviors/cameraShotRuntime'
import {
  CAMERA_BLOCKER_COMPONENT_TYPE,
  VIEW_POINT_COMPONENT_TYPE,
  resolveViewPointComponentProps,
  resolveViewPointWorldCameraPose,
  type ViewPointComponentProps,
} from '@schema/components'

export interface CameraShotCollisionDependencies {
  camera: {
    position: { x: number; y: number; z: number }
    target: { x: number; y: number; z: number }
    fov: number
  } | null
  nodes: SceneNode[]
  getNodeById: (nodeId: string) => SceneNode | null
  getRuntimeObject: (nodeId: string) => THREE.Object3D | null
}

export function countCameraShotCollisionRisks(
  params: CameraShotBehaviorParams,
  deps: CameraShotCollisionDependencies,
): number {
  if (!deps.camera) {
    return 0
  }
  const startPose = {
    position: new THREE.Vector3(
      deps.camera.position.x,
      deps.camera.position.y,
      deps.camera.position.z,
    ),
    quaternion: new THREE.Quaternion(),
    target: new THREE.Vector3(
      deps.camera.target.x,
      deps.camera.target.y,
      deps.camera.target.z,
    ),
    fov: deps.camera.fov,
    near: 0.1,
    far: 5000,
    zoom: 1,
  }
  const direction = startPose.target.clone().sub(startPose.position)
  if (direction.lengthSq() > 1e-8) {
    const object = new THREE.Object3D()
    object.position.copy(startPose.position)
    object.lookAt(startPose.target)
    startPose.quaternion.copy(object.quaternion)
  }
  const resolveViewPoint = (nodeId: string) => {
    const node = deps.getNodeById(nodeId)
    const object = deps.getRuntimeObject(nodeId)
    if (!node || !object) {
      return null
    }
    const component = node.components?.[VIEW_POINT_COMPONENT_TYPE] as
      | SceneNodeComponentState<ViewPointComponentProps>
      | undefined
    const props = resolveViewPointComponentProps(component)
    if (!props) {
      return null
    }
    object.updateWorldMatrix(true, false)
    const pose = resolveViewPointWorldCameraPose(object.matrixWorld, props)
    return {
      ...pose,
      target: pose.target.clone(),
    }
  }
  const timeline = createCameraShotTimeline(params, {
    startPose,
    resolveViewPoint,
    resolveLookAtNode: (nodeId) => {
      const object = deps.getRuntimeObject(nodeId)
      if (!object) {
        return null
      }
      object.updateWorldMatrix(true, false)
      return object.getWorldPosition(new THREE.Vector3())
    },
  })
  if (!timeline.hasValidGeometry) {
    return 0
  }

  const blockerBoxes: THREE.Box3[] = []
  const stack = [...deps.nodes]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    if (Array.isArray(node.children)) {
      stack.push(...node.children)
    }
    const component = node.components?.[CAMERA_BLOCKER_COMPONENT_TYPE]
    if (!component || component.enabled === false) {
      continue
    }
    const object = deps.getRuntimeObject(node.id)
    if (!object) {
      continue
    }
    const box = new THREE.Box3().setFromObject(object)
    if (!box.isEmpty()) {
      blockerBoxes.push(box)
    }
  }
  if (!blockerBoxes.length) {
    return 0
  }

  let riskySamples = 0
  const sampleCount = 64
  for (let index = 0; index <= sampleCount; index += 1) {
    const sample = timeline.sampleAt(
      timeline.totalDurationSeconds * (index / sampleCount),
    )
    if (blockerBoxes.some((box) => box.containsPoint(sample.position))) {
      riskySamples += 1
    }
  }
  return riskySamples
}
