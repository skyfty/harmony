import { describe, expect, it } from 'vitest'

import {
  advanceGuideRouteRecoveryMonitor,
  type GuideRouteRecoveryMonitorState,
} from '@schema/guideRouteRecoveryMonitor'

function advance(
  state: GuideRouteRecoveryMonitorState,
  traveledM: number,
  seconds: number,
  paused = false,
): GuideRouteRecoveryMonitorState & { triggered: boolean } {
  let current = state
  let triggered = false
  for (let elapsed = 0; elapsed < seconds; elapsed += 0.1) {
    const result = advanceGuideRouteRecoveryMonitor(current, { traveledM, paused }, 0.1)
    current = result.state
    triggered = result.triggered
  }
  return { ...current, triggered }
}

describe('Guide Route recovery monitor', () => {
  it('triggers only after sustained lack of meaningful progress', () => {
    expect(advance({ anchorM: 0, stalledSeconds: 0 }, 0.2, 2.4).triggered).toBe(false)
    expect(advance({ anchorM: 0, stalledSeconds: 0 }, 0.2, 2.6).triggered).toBe(true)
  })

  it('normal progress resets the stall window', () => {
    const stalled = advance({ anchorM: 0, stalledSeconds: 0 }, 0.1, 2)
    expect(advanceGuideRouteRecoveryMonitor(stalled, {
      traveledM: 0.5,
      paused: false,
    }, 0.1)).toEqual({
      state: { anchorM: 0.5, stalledSeconds: 0 },
      triggered: false,
    })
  })

  it('paused waits never count as being stuck', () => {
    expect(advance({ anchorM: 0, stalledSeconds: 0 }, 0, 10, true).triggered).toBe(false)
  })

  it('a large frame gap cannot trigger from one background resume', () => {
    const result = advanceGuideRouteRecoveryMonitor({
      anchorM: 0,
      stalledSeconds: 0,
    }, { traveledM: 0, paused: false }, 30)
    expect(result).toEqual({
      state: { anchorM: 0, stalledSeconds: 0.25 },
      triggered: false,
    })
  })
})
