import { describe, expect, it } from 'vitest'
import { clampGuideRouteComponentProps } from '@schema/components'
import { resolveGuideRouteTransferArrivalStatus } from '@schema/guideRouteTransfer'

describe('Guide Route facility transfers', () => {
  it('requires the actor to reach the authored exit in 3D', () => {
    const arrival = {
      point: { x: 10, y: 6, z: -4 },
      toleranceM: 0.75,
    }

    expect(resolveGuideRouteTransferArrivalStatus({
      arrival,
      actorPosition: { x: 10.2, y: 6.1, z: -4.1 },
    })).toBe('reached')
    // Same XZ footprint, but still on the departure floor.
    expect(resolveGuideRouteTransferArrivalStatus({
      arrival,
      actorPosition: { x: 10.2, y: 0.1, z: -4.1 },
    })).toBe('too-far')
  })

  it('treats legacy transitions without an arrival contract as unchanged', () => {
    expect(resolveGuideRouteTransferArrivalStatus({
      arrival: null,
      actorPosition: { x: 0, y: 0, z: 0 },
    })).toBe('not-required')
  })

  it('normalizes the exit radius and transfer timeout', () => {
    const props = clampGuideRouteComponentProps({
      legs: [{
        id: 'leg-1',
        kind: 'path',
        travelMode: 'character',
        speedProfile: { cruiseSpeedMps: 1.4, lateralAccelLimitMps2: 2.5 },
        surfaceProviderNodeId: null,
        preserveAuthoredY: true,
        anchors: [
          { id: 'a', x: 0, y: 0, z: 0 },
          { id: 'b', x: 4, y: 0, z: 0 },
        ],
      }],
      stops: [],
      transitions: [{
        id: 'lift',
        afterLegId: 'leg-1',
        behavior: { nodeId: 'elevator', sequenceId: 'ride' },
        arrival: { point: { x: 4, y: 5, z: 0 }, toleranceM: 99 },
        timeoutMs: 50,
      }],
    })

    expect(props.transitions[0]).toMatchObject({
      arrival: { point: { x: 4, y: 5, z: 0 }, toleranceM: 5 },
      timeoutMs: 1000,
    })
  })
})
