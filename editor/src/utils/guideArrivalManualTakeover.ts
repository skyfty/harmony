export type GuideArrivalManualInputSnapshot = {
  vehicleDriveInputActive: boolean
  vehicleSteering: number
  characterKeysActive: boolean
  characterMoveX: number
  characterMoveZ: number
  characterTurn: number
  characterJump: boolean
  gamepadX: number
  gamepadY: number
  gamepadJump: boolean
  pointerPadX: number
  pointerPadY: number
}

/**
 * Returns whether fresh manual input should release the post-guide camera
 * hold. All control sources must be represented here; keyboard-only detection
 * leaves gamepad and on-screen joystick users trapped in the arrival frame.
 */
export function hasGuideArrivalManualTakeoverInput(
  input: GuideArrivalManualInputSnapshot,
): boolean {
  if (input.vehicleDriveInputActive || Math.abs(input.vehicleSteering) > 0.01) {
    return true
  }
  if (input.characterKeysActive || input.characterJump || input.gamepadJump) {
    return true
  }
  if (
    Math.hypot(input.characterMoveX, input.characterMoveZ) > 1e-3
    || Math.abs(input.characterTurn) > 1e-4
  ) {
    return true
  }
  return (
    Math.hypot(input.gamepadX, input.gamepadY) > 1e-3
    || Math.hypot(input.pointerPadX, input.pointerPadY) > 1e-3
  )
}
