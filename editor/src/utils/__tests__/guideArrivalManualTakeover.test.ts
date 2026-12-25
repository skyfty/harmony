import { describe, expect, it } from 'vitest'
import {
  hasGuideArrivalManualTakeoverInput,
  type GuideArrivalManualInputSnapshot,
} from '../guideArrivalManualTakeover'

function createInput(
  overrides: Partial<GuideArrivalManualInputSnapshot> = {},
): GuideArrivalManualInputSnapshot {
  return {
    vehicleDriveInputActive: false,
    vehicleSteering: 0,
    characterKeysActive: false,
    characterMoveX: 0,
    characterMoveZ: 0,
    characterTurn: 0,
    characterJump: false,
    gamepadX: 0,
    gamepadY: 0,
    gamepadJump: false,
    pointerPadX: 0,
    pointerPadY: 0,
    ...overrides,
  }
}

describe('guide arrival manual takeover input', () => {
  it('keeps the arrival hold while every control source is neutral', () => {
    expect(hasGuideArrivalManualTakeoverInput(createInput())).toBe(false)
  })

  it.each([
    ['keyboard', { characterKeysActive: true }],
    ['resolved authority', { characterMoveX: 0.5, characterMoveZ: 0.5 }],
    ['gamepad stick', { gamepadX: 0.6, gamepadY: -0.2 }],
    ['gamepad button', { gamepadJump: true }],
    ['on-screen joystick', { pointerPadX: -0.4, pointerPadY: 0.7 }],
    ['vehicle steering', { vehicleDriveInputActive: true, vehicleSteering: -0.2 }],
  ] as const)('releases the hold for %s input', (_label, overrides) => {
    expect(hasGuideArrivalManualTakeoverInput(createInput(overrides))).toBe(true)
  })
})
