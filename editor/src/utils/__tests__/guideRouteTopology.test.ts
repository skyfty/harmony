import { describe, expect, it } from 'vitest'
import {
  buildGuideRouteStopNetwork,
  planGuideRouteNetworkJourney,
  type GuideRouteStopLink,
  type GuideRouteTopologyPoint,
  type GuideRouteTopologyRoute,
} from '@schema/guideRouteTopology'

function point(x: number, y = 0, z = 0): GuideRouteTopologyPoint {
  return { x, y, z }
}

function route(
  nodeId: string,
  stops: Array<{ id: string; x: number; y?: number; z?: number }>,
  total = Math.max(...stops.map((stop) => stop.x)),
  loop = false,
): GuideRouteTopologyRoute {
  const positions = stops.map((stop) => point(stop.x, stop.y ?? 0, stop.z ?? 0))
  return {
    nodeId,
    loop,
    totalLengthM: total,
    stops: stops.map((stop, index) => ({
      routeNodeId: nodeId,
      stopId: stop.id,
      position: positions[index]!,
      routeDistanceM: stop.x,
    })),
    travelIntervals: [{ startDistanceM: 0, endDistanceM: total, travelers: ['character', 'vehicle'] }],
    samples: positions.map((position, index) => ({
      position,
      routeDistanceM: stops[index]!.x,
    })),
  }
}

function link(
  id: string,
  kind: GuideRouteStopLink['kind'],
  fromRoute: string,
  fromStop: string,
  toRoute: string,
  toStop: string,
): GuideRouteStopLink {
  return {
    id,
    kind,
    from: { routeNodeId: fromRoute, stopId: fromStop },
    to: { routeNodeId: toRoute, stopId: toStop },
  }
}

describe('Guide Route stop topology', () => {
  const g2 = route('G2', [{ id: 'a', x: 0 }, { id: 'b', x: 10 }])
  const g1 = route('G1', [{ id: 'stop-1', x: 100 }, { id: 'stop-2', x: 120 }])

  it('compares teleport and physical links by total route distance', () => {
    const plan = planGuideRouteNetworkJourney({
      network: {
        routes: [g2, g1],
        links: [
          link('teleport', 'teleport', 'G2', 'b', 'G1', 'stop-2'),
          link('physical', 'physical', 'G2', 'b', 'G1', 'stop-1'),
        ],
      },
      target: { routeNodeId: 'G1', stopId: 'stop-1' },
      traveler: 'character',
      position: point(0),
    })
    expect(plan).toMatchObject({ outcome: 'reached-target', teleportCount: 1 })
    expect(plan?.steps.map((step) => step.kind)).toEqual(['route', 'teleport-link', 'route'])
  })

  it('uses teleport links to cross disconnected routes and lands on the target', () => {
    const plan = planGuideRouteNetworkJourney({
      network: {
        routes: [g2, g1],
        links: [link('jump', 'teleport', 'G2', 'b', 'G1', 'stop-1')],
      },
      target: { routeNodeId: 'G1', stopId: 'stop-2' },
      traveler: 'vehicle',
      position: point(9),
    })
    expect(plan?.outcome).toBe('reached-target')
    expect(plan?.teleportCount).toBe(1)
    expect(plan?.steps[plan.steps.length - 1]).toMatchObject({
      kind: 'route',
      routeNodeId: 'G1',
      fromStopId: 'stop-1',
      startDistanceM: 100,
      endDistanceM: 120,
    })
  })

  it('stops at the reachable stop closest in 3D to an unreachable target', () => {
    const upper = route('G1', [{ id: 'target', x: 0, y: 30 }])
    const plan = planGuideRouteNetworkJourney({
      network: { routes: [g2, upper], links: [] },
      target: { routeNodeId: 'G1', stopId: 'target' },
      traveler: 'character',
      position: point(9),
    })
    expect(plan).toMatchObject({
      outcome: 'reached-nearest-stop',
      destination: { routeNodeId: 'G2', stopId: 'a' },
    })
  })

  it('joins a route whose endpoint lies on another route as a physical branch', () => {
    const parent = route('G1', [
      { id: 'start', x: 100 },
      { id: 'branch-anchor', x: 108 },
      { id: 'end', x: 120 },
    ], 120)
    const child: GuideRouteTopologyRoute = {
      nodeId: 'G2',
      loop: false,
      totalLengthM: Math.hypot(4, 5),
      stops: [
        {
          routeNodeId: 'G2',
          stopId: 'attach',
          kind: 'path-anchor',
          position: point(110),
          routeDistanceM: 0,
        },
        {
          routeNodeId: 'G2',
          stopId: 'coffee',
          kind: 'stop',
          position: { x: 114, y: 0, z: 5 },
          routeDistanceM: Math.hypot(4, 5),
        },
      ],
      travelIntervals: [{ startDistanceM: 0, endDistanceM: Math.hypot(4, 5), travelers: ['character'] }],
      samples: [
        { position: point(110), routeDistanceM: 0 },
        { position: { x: 114, y: 0, z: 5 }, routeDistanceM: Math.hypot(4, 5) },
      ],
    }
    const plan = planGuideRouteNetworkJourney({
      network: buildGuideRouteStopNetwork([parent, child], []),
      target: { routeNodeId: 'G2', stopId: 'coffee' },
      traveler: 'character',
      position: point(105),
    })

    expect(plan?.outcome).toBe('reached-target')
    expect(plan?.destination).toEqual({ routeNodeId: 'G2', stopId: 'coffee' })
    expect(plan?.steps).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'physical-link',
        from: { routeNodeId: 'G1', stopId: 'branch-anchor' },
        to: { routeNodeId: 'G2', stopId: 'attach' },
      }),
    ]))
  })

  it('does not join crossing routes without a Stop link', () => {
    const crossing = route('cross', [{ id: 'x', x: 5, z: -5 }, { id: 'y', x: 5, z: 5 }])
    const plan = planGuideRouteNetworkJourney({
      network: { routes: [g2, crossing], links: [] },
      target: { routeNodeId: 'cross', stopId: 'y' },
      traveler: 'character',
      position: point(0),
    })
    expect(plan?.outcome).toBe('reached-nearest-stop')
    expect(plan?.destination.routeNodeId).toBe('G2')
  })

  it('enters between stops and follows only the route supported by the traveler', () => {
    const g1Vehicle = {
      ...g1,
      travelIntervals: [{ startDistanceM: 0, endDistanceM: 120, travelers: ['vehicle' as const] }],
    }
    const plan = planGuideRouteNetworkJourney({
      network: { routes: [g2, g1Vehicle], links: [] },
      target: { routeNodeId: 'G1', stopId: 'stop-2' },
      traveler: 'character',
      position: point(0),
    })
    expect(plan?.entry.routeNodeId).toBe('G2')
    expect(plan?.outcome).toBe('reached-nearest-stop')
  })

  it('marks an approach only when outside the on-route tolerance', () => {
    const near = planGuideRouteNetworkJourney({
      network: { routes: [g2], links: [] },
      target: { routeNodeId: 'G2', stopId: 'b' },
      traveler: 'character',
      position: point(3, 0.4),
    })
    const far = planGuideRouteNetworkJourney({
      network: { routes: [g2], links: [] },
      target: { routeNodeId: 'G2', stopId: 'b' },
      traveler: 'character',
      position: point(3, 2),
    })
    expect(near?.entry.approachRequired).toBe(false)
    expect(far?.entry.approachRequired).toBe(true)
    expect(far?.entry.position).toEqual(point(3))
  })

  it('keeps authored branch routes as physical travel in both directions', () => {
    const branch = {
      ...route('branch', [{ id: 'branch-stop', x: 10 }], 20),
      branchOrigin: { routeNodeId: 'G2', stopId: 'b' },
      samples: [
        { position: point(5, 0, 1), routeDistanceM: 0 },
        { position: point(15, 0, 1), routeDistanceM: 10 },
      ],
    }
    const outward = planGuideRouteNetworkJourney({
      network: { routes: [g2, branch], links: [] },
      target: { routeNodeId: 'branch', stopId: 'branch-stop' },
      traveler: 'character',
      position: point(0),
    })
    expect(outward?.outcome).toBe('reached-target')
    expect(outward?.steps[outward.steps.length - 1]).toMatchObject({
      kind: 'route',
      routeNodeId: 'branch',
      viaBranch: true,
    })

    const returning = planGuideRouteNetworkJourney({
      network: { routes: [g2, branch], links: [] },
      target: { routeNodeId: 'G2', stopId: 'a' },
      traveler: 'character',
      position: point(15, 0, 1),
    })
    expect(returning?.outcome).toBe('reached-target')
    expect(returning?.steps.some((step) => step.kind === 'route' && step.viaBranch)).toBe(true)
  })
})
