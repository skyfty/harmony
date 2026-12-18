export type CharacterGuideSteeringInput = {
  moveX: number
  moveZ: number
  turn: number
  gait: 'analog'
  jump: false
  crouch: false
  interact: false
}

/**
 * Converts a path target into the same normalized intent a manual stick emits.
 * The character controller remains the only owner of velocity, turning rate,
 * collision, gravity and animation.
 */
export function resolveCharacterGuideSteeringInput(options: {
  position: { x: number; z: number }
  forwardX: number
  forwardZ: number
  targetX: number
  targetZ: number
  stop?: boolean
}): CharacterGuideSteeringInput {
  const dx = options.targetX - options.position.x
  const dz = options.targetZ - options.position.z
  const targetYaw = Math.atan2(dx, dz)
  const currentYaw = Math.atan2(options.forwardX, options.forwardZ)
  let error = targetYaw - currentYaw
  while (error > Math.PI) error -= Math.PI * 2
  while (error < -Math.PI) error += Math.PI * 2
  return {
    moveX: 0,
    // Match manual movement: forward and turn are applied together to form a
    // smooth arc. Keeping forward at zero while turning makes the motor retain
    // tangential speed and orbit the target instead of settling on it.
    moveZ: options.stop ? 0 : 1,
    turn: options.stop ? 0 : Math.max(-1, Math.min(1, error / (Math.PI * 0.55))),
    gait: 'analog',
    jump: false,
    crouch: false,
    interact: false,
  }
}
