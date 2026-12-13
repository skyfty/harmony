export const VIEWER_CHARACTER_SPEED_SCALE = 0.7
export const VIEWER_POINTER_MOVEMENT_MAX_MAGNITUDE = 0.5

export type ViewerCharacterMovementGait = 'analog' | 'walk' | 'run'

export type ViewerCharacterMovementInput = {
  x: number
  y: number
  gait: ViewerCharacterMovementGait
  speedScale: number
}

function clampFiniteAxis(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(-1, Math.min(1, value))
}

function limitPointerMagnitude(x: number, y: number): { x: number; y: number } {
  const length = Math.hypot(x, y)
  if (length <= VIEWER_POINTER_MOVEMENT_MAX_MAGNITUDE) {
    return { x, y }
  }
  const scale = VIEWER_POINTER_MOVEMENT_MAX_MAGNITUDE / length
  return { x: x * scale, y: y * scale }
}

export function resolveViewerCharacterMovementInput(params: {
  joystickX: number
  joystickY: number
  gamepadX: number
  gamepadY: number
  keyboardX: number
  keyboardY: number
  runHeld: boolean
}): ViewerCharacterMovementInput {
  const pointer = limitPointerMagnitude(
    clampFiniteAxis(params.joystickX) + clampFiniteAxis(params.gamepadX),
    clampFiniteAxis(params.joystickY) + clampFiniteAxis(params.gamepadY),
  )
  const keyboardX = clampFiniteAxis(params.keyboardX)
  const keyboardY = clampFiniteAxis(params.keyboardY)
  return {
    x: pointer.x + keyboardX,
    y: pointer.y + keyboardY,
    gait: keyboardX !== 0 || keyboardY !== 0
      ? (params.runHeld ? 'run' : 'walk')
      : 'analog',
    speedScale: VIEWER_CHARACTER_SPEED_SCALE,
  }
}
