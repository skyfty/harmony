import assert from 'node:assert/strict'
import test from 'node:test'

import {
  resolveViewerCharacterMovementInput,
  VIEWER_CHARACTER_SPEED_SCALE,
  VIEWER_POINTER_MOVEMENT_MAX_MAGNITUDE,
} from '../common/utils/characterMovementTuning.ts'

function resolveInput(overrides: Partial<Parameters<typeof resolveViewerCharacterMovementInput>[0]> = {}) {
  return resolveViewerCharacterMovementInput({
    joystickX: 0,
    joystickY: 0,
    gamepadX: 0,
    gamepadY: 0,
    keyboardX: 0,
    keyboardY: 0,
    runHeld: false,
    ...overrides,
  })
}

test('keyboard keeps its walk and run tiers while viewer speed is reduced', () => {
  const walk = resolveInput({ keyboardY: 1 })
  assert.equal(walk.gait, 'walk')
  assert.equal(walk.speedScale, VIEWER_CHARACTER_SPEED_SCALE)
  assert.deepEqual({ x: walk.x, y: walk.y }, { x: 0, y: 1 })

  const run = resolveInput({ keyboardY: 1, runHeld: true })
  assert.equal(run.gait, 'run')
  assert.equal(run.speedScale, VIEWER_CHARACTER_SPEED_SCALE)
})

test('a fully deflected pointer is capped at the walk-speed input magnitude', () => {
  const input = resolveInput({ joystickX: 0.6, joystickY: 0.8 })
  assert.equal(input.gait, 'analog')
  assert.equal(input.speedScale, VIEWER_CHARACTER_SPEED_SCALE)
  assert.ok(Math.abs(Math.hypot(input.x, input.y) - VIEWER_POINTER_MOVEMENT_MAX_MAGNITUDE) < 1e-9)
})

test('partial joystick deflection remains proportional below the new cap', () => {
  const input = resolveInput({ joystickX: 0.2, joystickY: 0 })
  assert.equal(input.gait, 'analog')
  assert.ok(Math.abs(input.x - 0.2) < 1e-9)
  assert.equal(input.y, 0)
})

test('joystick and gamepad contributions share one pointer magnitude cap', () => {
  const input = resolveInput({
    joystickX: 0.8,
    gamepadX: 0.8,
  })
  assert.ok(Math.abs(Math.hypot(input.x, input.y) - VIEWER_POINTER_MOVEMENT_MAX_MAGNITUDE) < 1e-9)
})

test('keyboard movement keeps the keyboard gait when a pointer is also active', () => {
  const input = resolveInput({
    keyboardY: 1,
    joystickX: 1,
    runHeld: true,
  })
  assert.equal(input.gait, 'run')
  assert.equal(input.speedScale, VIEWER_CHARACTER_SPEED_SCALE)
})
