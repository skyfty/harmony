import * as THREE from 'three'
import type { SetCameraFromNodeBehaviorParams } from '../core'

/**
 * Scene nodes use local X+ as their forward axis. Three.js cameras look along
 * local -Z, so rotating the camera -90 degrees around Y inside the node frame
 * maps camera -Z to node X+ while preserving node Y+ as camera up.
 */
const NODE_FORWARD_AXIS = new THREE.Vector3(1, 0, 0)
const NODE_UP_AXIS = new THREE.Vector3(0, 1, 0)
const CAMERA_YAW_OFFSET = new THREE.Quaternion().setFromAxisAngle(
  NODE_UP_AXIS,
  -Math.PI * 0.5,
)
const CAMERA_LOCAL_FORWARD_AXIS = new THREE.Vector3(0, 0, -1)
const CAMERA_LOCAL_UP_AXIS = new THREE.Vector3(0, 1, 0)

export interface CameraNodeReferencePose {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  forward: THREE.Vector3
  up: THREE.Vector3
}

export function normalizeSetCameraFromNodeBehaviorParams(
  value: Partial<SetCameraFromNodeBehaviorParams> | null | undefined,
): SetCameraFromNodeBehaviorParams {
  const targetNodeId = typeof value?.targetNodeId === 'string'
    ? value.targetNodeId.trim()
    : ''
  return {
    targetNodeId: targetNodeId || null,
  }
}

export function cloneSetCameraFromNodeBehaviorParams(
  params: SetCameraFromNodeBehaviorParams,
): SetCameraFromNodeBehaviorParams {
  return normalizeSetCameraFromNodeBehaviorParams(params)
}

/**
 * Converts a node's sampled world transform into an exact camera pose without
 * interpolation. Returns null for missing or non-finite transforms.
 */
export function resolveCameraNodeReferencePose(
  position: THREE.Vector3 | { x: number; y: number; z: number },
  worldQuaternion: THREE.Quaternion,
): CameraNodeReferencePose | null {
  const positionValues = [position.x, position.y, position.z]
  const quaternionValues = [
    worldQuaternion.x,
    worldQuaternion.y,
    worldQuaternion.z,
    worldQuaternion.w,
  ]
  if (!positionValues.every(Number.isFinite) || !quaternionValues.every(Number.isFinite)) {
    return null
  }
  const nodeQuaternion = worldQuaternion.clone()
  if (nodeQuaternion.lengthSq() <= 1e-12) {
    return null
  }
  nodeQuaternion.normalize()
  const quaternion = nodeQuaternion.clone().multiply(CAMERA_YAW_OFFSET).normalize()
  const forward = NODE_FORWARD_AXIS.clone().applyQuaternion(nodeQuaternion).normalize()
  const up = NODE_UP_AXIS.clone().applyQuaternion(nodeQuaternion).normalize()
  const cameraForward = CAMERA_LOCAL_FORWARD_AXIS.clone().applyQuaternion(quaternion).normalize()
  const cameraUp = CAMERA_LOCAL_UP_AXIS.clone().applyQuaternion(quaternion).normalize()
  if (
    cameraForward.distanceToSquared(forward) > 1e-10
    || cameraUp.distanceToSquared(up) > 1e-10
  ) {
    return null
  }
  return {
    position: new THREE.Vector3(position.x, position.y, position.z),
    quaternion,
    forward,
    up,
  }
}
