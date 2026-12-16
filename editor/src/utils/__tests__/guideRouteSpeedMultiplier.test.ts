import { describe, expect, it } from 'vitest'

import { resolveGuideRouteSpeedMultiplier } from '@schema/guideRouteTourTarget'

describe('Guide Route runtime speed multiplier', () => {
  it('leaves authored speed unchanged without a runtime override', () => {
    expect(resolveGuideRouteSpeedMultiplier(null)).toBe(1)
    expect(resolveGuideRouteSpeedMultiplier({
      routeNodeId: 'route',
      destinationStopId: 'stop',
    })).toBe(1)
  })

  it('accepts viewer overrides within a bounded range', () => {
    expect(resolveGuideRouteSpeedMultiplier({
      routeNodeId: 'route',
      destinationStopId: 'stop',
      speedMultiplier: 1.5,
    })).toBe(1.5)
    expect(resolveGuideRouteSpeedMultiplier({
      routeNodeId: 'route',
      destinationStopId: 'stop',
      speedMultiplier: 99,
    })).toBe(4)
    expect(resolveGuideRouteSpeedMultiplier({
      routeNodeId: 'route',
      destinationStopId: 'stop',
      speedMultiplier: 0,
    })).toBe(0.25)
  })
})
