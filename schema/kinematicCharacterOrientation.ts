export type CharacterForwardAxis = '+x' | '-x' | '+z' | '-z'

type QuaternionLike =
  | [number, number, number, number]
  | { x?: number; y?: number; z?: number; w?: number }
  | null
  | undefined

function localForwardVector(forwardAxis: CharacterForwardAxis): [number, number, number] {
  switch (forwardAxis) {
    case '-x':
      return [-1, 0, 0]
    case '+z':
      return [0, 0, 1]
    case '-z':
      return [0, 0, -1]
    case '+x':
    default:
      return [1, 0, 0]
  }
}

/**
 * Resolves the horizontal heading used by the kinematic character controller
 * from an object's world rotation. Movement is expressed as
 * (sin(yaw), 0, cos(yaw)).
 */
export function resolveKinematicCharacterYawFromWorldQuaternion(
  quaternion: QuaternionLike,
  forwardAxis: CharacterForwardAxis,
): number {
  const [vx, vy, vz] = localForwardVector(forwardAxis)
  const qx = Array.isArray(quaternion) ? quaternion[0] : quaternion?.x ?? 0
  const qy = Array.isArray(quaternion) ? quaternion[1] : quaternion?.y ?? 0
  const qz = Array.isArray(quaternion) ? quaternion[2] : quaternion?.z ?? 0
  const qw = Array.isArray(quaternion) ? quaternion[3] : quaternion?.w ?? 1

  const ix = qw * vx + qy * vz - qz * vy
  const iy = qw * vy + qz * vx - qx * vz
  const iz = qw * vz + qx * vy - qy * vx
  const iw = -qx * vx - qy * vy - qz * vz
  const wx = ix * qw + iw * -qx + iy * -qz - iz * -qy
  const wz = iz * qw + iw * -qz + ix * -qy - iy * -qx

  return Math.hypot(wx, wz) > 1e-6 ? Math.atan2(wx, wz) : Math.PI
}
