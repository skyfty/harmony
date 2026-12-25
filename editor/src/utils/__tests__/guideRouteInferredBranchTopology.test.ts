import { describe, expect, it } from 'vitest'
import {
  buildGuideRouteStopNetwork,
  planGuideRouteNetworkJourney,
  type GuideRouteTopologyRoute,
  type GuideRouteTopologyStop,
} from '@schema/guideRouteTopology'

function stop(
  routeNodeId: string,
  stopId: string,
  x: number,
  z: number,
  routeDistanceM: number,
): GuideRouteTopologyStop {
  return {
    routeNodeId,
    stopId,
    kind: 'stop',
    routeDistanceM,
    position: { x, y: 0, z },
  }
}

function route(
  nodeId: string,
  start: { x: number; z: number },
  end: { x: number; z: number },
  stops: GuideRouteTopologyStop[],
): GuideRouteTopologyRoute {
  const totalLengthM = Math.hypot(end.x - start.x, end.z - start.z)
  return {
    nodeId,
    loop: false,
    totalLengthM,
    travelMode: 'character',
    stops,
    samples: [
      { routeDistanceM: 0, position: { x: start.x, y: 0, z: start.z } },
      { routeDistanceM: totalLengthM, position: { x: end.x, y: 0, z: end.z } },
    ],
  }
}

function describedNetwork(branchOffsetM: number): GuideRouteTopologyRoute[] {
  return [
    route('g3', { x: 0, z: 0 }, { x: 10, z: 0 }, [
      stop('g3', 'g3-start', 0, 0, 0),
      stop('g3', 'g3-end', 10, 0, 10),
    ]),
    route('g2', { x: 20, z: 0 }, { x: 60, z: 0 }, [
      stop('g2', 'g2-entry', 20, 0, 0),
      stop('g2', 'g2-junction', 30, 0, 10),
      stop('g2', 'g2-end', 60, 0, 40),
    ]),
    route('g1', { x: 30, z: branchOffsetM }, { x: 30, z: 20 }, [
      stop('g1', 'p1', 30, 20, 20),
    ]),
  ]
}

describe('inferred Guide Route branch topology', () => {
  it('joins an unlabelled geometric branch and routes g3 -> teleport -> g2 -> g1 p1', () => {
    const network = buildGuideRouteStopNetwork(describedNetwork(0.8), [{
      id: 'g3-to-g2',
      kind: 'teleport',
      from: { routeNodeId: 'g3', stopId: 'g3-end' },
      to: { routeNodeId: 'g2', stopId: 'g2-entry' },
    }])

    expect(network.routes.find((entry) => entry.nodeId === 'g1')?.branchOrigin).toEqual({
      routeNodeId: 'g2',
      stopId: 'g2-junction',
    })
    const plan = planGuideRouteNetworkJourney({
      network,
      target: { routeNodeId: 'g1', stopId: 'p1' },
      traveler: 'character',
      position: { x: 0, y: 0, z: 0 },
    })

    expect(plan?.outcome).toBe('reached-target')
    expect(plan?.entry.routeNodeId).toBe('g3')
    expect(plan?.destination).toEqual({ routeNodeId: 'g1', stopId: 'p1' })
    expect(plan?.steps.map((step) => step.kind)).toEqual([
      'route',
      'teleport-link',
      'route',
      'route',
    ])
    expect(plan?.steps[plan.steps.length - 1]).toMatchObject({
      kind: 'route',
      routeNodeId: 'g1',
      toStopId: 'p1',
      viaBranch: true,
    })
  })

  it('does not attach a route whose start is outside the inference tolerance', () => {
    const network = buildGuideRouteStopNetwork(describedNetwork(1.2), [])
    expect(network.routes.find((entry) => entry.nodeId === 'g1')?.branchOrigin).toBeNull()
  })
})
