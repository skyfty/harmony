import * as THREE from 'three'

export type VehicleTravelAxisConfig = {
  indexRightAxis: number
  indexUpAxis: number
  indexForwardAxis: number
}

/**
 * Builds an upright vehicle orientation whose configured local Forward Axis
 * follows the supplied world-space travel direction. The returned world
 * quaternion is independent of any model import rotation baked into the asset.
 */
export function createVehicleTravelQuaternion(
  vehicleProps: VehicleTravelAxisConfig,
  forwardWorld: THREE.Vector3,
  surfaceNormal: THREE.Vector3 = new THREE.Vector3(0, 1, 0),
): THREE.Quaternion {
  const normal = surfaceNormal.clone().normalize()
  const forward = forwardWorld.clone()
  forward.addScaledVector(normal, -forward.dot(normal))
  if (forward.lengthSq() <= 1e-8) {
    forward.copy(forwardWorld)
  }
  if (forward.lengthSq() <= 1e-8) {
    return new THREE.Quaternion()
  }
  forward.normalize()
  const right = new THREE.Vector3().crossVectors(normal, forward).normalize()
  const up = right.lengthSq() > 1e-8
    ? new THREE.Vector3().crossVectors(forward, right).normalize()
    : normal
  const axisIndices = [
    vehicleProps.indexRightAxis,
    vehicleProps.indexUpAxis,
    vehicleProps.indexForwardAxis,
  ]
  const validAxes = new Set(axisIndices).size === 3
    && axisIndices.every((index) => index === 0 || index === 1 || index === 2)
  const axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  if (validAxes) {
    axes[vehicleProps.indexRightAxis]!.copy(right)
    axes[vehicleProps.indexUpAxis]!.copy(up)
    axes[vehicleProps.indexForwardAxis]!.copy(forward)
  } else {
    axes[0]!.copy(forward)
    axes[1]!.copy(up)
    axes[2]!.copy(right)
  }
  const matrix = new THREE.Matrix4().makeBasis(axes[0]!, axes[1]!, axes[2]!)
  if (matrix.determinant() < 0) {
    right.negate()
    if (validAxes) {
      axes[vehicleProps.indexRightAxis]!.copy(right)
    } else {
      axes[2]!.copy(right)
    }
    matrix.makeBasis(axes[0]!, axes[1]!, axes[2]!)
  }
  return new THREE.Quaternion().setFromRotationMatrix(matrix)
}

/** Yaw-only orientation mapping a signed horizontal local forward axis to travel. */
export function createHorizontalTravelQuaternion(
  localForward: THREE.Vector3,
  forwardWorld: THREE.Vector3,
): THREE.Quaternion {
  const from = localForward.clone()
  from.y = 0
  const to = forwardWorld.clone()
  to.y = 0
  if (from.lengthSq() <= 1e-8 || to.lengthSq() <= 1e-8) {
    return new THREE.Quaternion()
  }
  return new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize())
}
