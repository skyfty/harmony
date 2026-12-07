import { describe, expect, it } from 'vitest'
import { shouldCameraShotOwnCameraPose } from '@schema/behaviors/cameraShotRuntime'

describe('Camera Shot camera ownership', () => {
  it('holds camera ownership while a shot is active', () => {
    expect(shouldCameraShotOwnCameraPose({
      active: true,
      holdFinalPose: false,
    })).toBe(true)
  })

  it('keeps camera ownership after a stay-at-final shot completes', () => {
    expect(shouldCameraShotOwnCameraPose({
      active: false,
      holdFinalPose: true,
    })).toBe(true)
  })

  it('releases camera ownership after restore or cancellation', () => {
    expect(shouldCameraShotOwnCameraPose({
      active: false,
      holdFinalPose: false,
    })).toBe(false)
  })
})
