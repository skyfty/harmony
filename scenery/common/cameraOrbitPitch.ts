export interface CameraPointLike {
  x: number
  y: number
  z: number
}

/**
 * OrbitControls measures polar angle from the camera-to-target offset.
 * Using the viewing direction instead mirrors the pitch around the horizon.
 */
export function resolveOrbitPolarAngle(
  cameraPosition: CameraPointLike,
  target: CameraPointLike,
): number | null {
  const offsetX = cameraPosition.x - target.x
  const offsetY = cameraPosition.y - target.y
  const offsetZ = cameraPosition.z - target.z
  const length = Math.hypot(offsetX, offsetY, offsetZ)
  if (length < 1e-8) {
    return null
  }
  const normalizedY = Math.max(-1, Math.min(1, offsetY / length))
  return Math.acos(normalizedY)
}
