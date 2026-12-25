import { describe, expect, it } from 'vitest'
import {
  clampGuideRouteComponentProps,
  createGuideRoutePathGeometry,
  createGuideRouteRoadGeometry,
} from '@schema/components'
import {
  addGuideRouteStopAtPathAnchor,
  appendGuideRoutePathExtension,
  createGuideRouteBranchProps,
  moveGuideRoutePathAnchor,
} from '@schema/guideRouteEditing'
import { resolveGuideRouteControllerHandoffs } from '@schema/guideRouteControllerHandoff'
import {
  buildGuideRouteStopNetwork,
  planGuideRouteNetworkJourney,
  type GuideRouteNetworkJourneyPlan,
  type GuideRouteTopologyRoute,
} from '@schema/guideRouteTopology'

function route(
  nodeId: string,
  travelMode: GuideRouteTopologyRoute['travelMode'],
  stopIds: string[],
): GuideRouteTopologyRoute {
  return {
    nodeId,
    loop: false,
    totalLengthM: 100,
    travelMode,
    stops: stopIds.map((stopId, index) => ({
      routeNodeId: nodeId,
      stopId,
      kind: 'stop',
      position: { x: index * 100, y: 0, z: 0 },
      routeDistanceM: index * 100,
    })),
    samples: [
      { routeDistanceM: 0, position: { x: 0, y: 0, z: 0 } },
      { routeDistanceM: 100, position: { x: 100, y: 0, z: 0 } },
    ],
  }
}

describe('node-level Guide Route model', () => {
  it('stores one geometry, travel mode and speed without Route Legs or Transitions', () => {
    const props = clampGuideRouteComponentProps({
      travelMode: 'vehicle',
      speedProfile: { cruiseSpeedMps: 12, lateralAccelLimitMps2: 3 },
      geometry: createGuideRouteRoadGeometry({ providerNodeId: 'landscape' }),
      stops: [{ id: 'stop-a', anchor: { x: 1, y: 2, z: 3 } }],
      legs: [{ id: 'ignored' }],
      transitions: [{ id: 'ignored' }],
    } as any)

    expect(props.geometry).toMatchObject({ kind: 'road', providerNodeId: 'landscape' })
    expect(props.travelMode).toBe('vehicle')
    expect(props.speedProfile).toEqual({ cruiseSpeedMps: 12, lateralAccelLimitMps2: 3 })
    expect(props.stops).toHaveLength(1)
    expect('legs' in props).toBe(false)
    expect('transitions' in props).toBe(false)
  })

  it('edits path anchors and stops at node level and creates a path branch with inherited mode', () => {
    const initial = clampGuideRouteComponentProps({
      travelMode: 'both',
      speedProfile: { cruiseSpeedMps: 7, lateralAccelLimitMps2: 2 },
      geometry: createGuideRoutePathGeometry({
        anchors: [
          { id: 'a', x: 0, y: 0, z: 0 },
          { id: 'b', x: 10, y: 0, z: 0 },
        ],
      }),
    })
    const withStop = addGuideRouteStopAtPathAnchor(initial, { anchorId: 'b' })!.props
    const moved = moveGuideRoutePathAnchor(withStop, 'b', { x: 12, y: 1, z: 2 })!
    expect(moved.geometry.kind).toBe('path')
    if (moved.geometry.kind === 'path') {
      expect(moved.geometry.anchors[1]).toMatchObject({ x: 12, y: 1, z: 2 })
    }
    expect(moved.stops[0]!.anchor).toEqual({ x: 12, y: 1, z: 2 })

    const extended = appendGuideRoutePathExtension(moved, { x: 12, y: 1, z: 2 }, [{ x: 20, y: 0, z: 0 }])!
    expect(extended.geometry.kind === 'path' && extended.geometry.anchors).toHaveLength(3)
    const branch = createGuideRouteBranchProps({
      parentRouteNodeId: 'parent',
      sourceStop: extended.stops[0]!,
      points: [{ x: 12, y: 1, z: 2 }, { x: 12, y: 1, z: 12 }],
      travelMode: 'both',
      speedProfile: { cruiseSpeedMps: 7, lateralAccelLimitMps2: 2 },
      surfaceProviderNodeId: null,
    })
    expect(branch.geometry.kind).toBe('path')
    expect(branch.travelMode).toBe('both')
    expect(branch.speedProfile.cruiseSpeedMps).toBe(7)
    expect(branch.branchOrigin).toEqual({ routeNodeId: 'parent', stopId: extStopId(extended.stops[0]!.id) })
  })

  it('keeps route choice independent of current travel type', () => {
    const network = {
      routes: [route('walk-only', 'character', ['start', 'target'])],
      links: [],
    }
    const plan = planGuideRouteNetworkJourney({
      network,
      target: { routeNodeId: 'walk-only', stopId: 'target' },
      traveler: 'vehicle',
      position: { x: 0, y: 0, z: 0 },
    })
    expect(plan?.outcome).toBe('reached-target')
  })

  it('hands control to the target route before physical and teleport links', () => {
    const network = buildGuideRouteStopNetwork([
      route('drive', 'vehicle', ['drive-start', 'drive-end']),
      route('walk', 'character', ['walk-start', 'walk-end']),
    ], [
      {
        id: 'physical',
        kind: 'physical',
        from: { routeNodeId: 'drive', stopId: 'drive-end' },
        to: { routeNodeId: 'walk', stopId: 'walk-start' },
      },
    ])
    const plan = {
      requestedTarget: { routeNodeId: 'walk', stopId: 'walk-end' },
      destination: { routeNodeId: 'walk', stopId: 'walk-end' },
      outcome: 'reached-target',
      entry: {
        routeNodeId: 'drive',
        routeDistanceM: 0,
        position: { x: 0, y: 0, z: 0 },
        distanceToRouteM: 0,
        approachRequired: false,
      },
      steps: [
        {
          kind: 'route',
          routeNodeId: 'drive',
          fromStopId: null,
          toStopId: 'drive-end',
          startDistanceM: 0,
          endDistanceM: 100,
          direction: 1,
          distanceM: 100,
        },
        {
          kind: 'physical-link',
          linkId: 'physical',
          from: { routeNodeId: 'drive', stopId: 'drive-end' },
          to: { routeNodeId: 'walk', stopId: 'walk-start' },
          distanceM: 100,
        },
        {
          kind: 'route',
          routeNodeId: 'walk',
          fromStopId: 'walk-start',
          toStopId: 'walk-end',
          startDistanceM: 0,
          endDistanceM: 100,
          direction: 1,
          distanceM: 100,
        },
      ],
      teleportCount: 0,
      physicalDistanceM: 300,
    } satisfies GuideRouteNetworkJourneyPlan

    expect(resolveGuideRouteControllerHandoffs({
      network,
      plan,
      initialKind: 'vehicle',
    })).toEqual([
      {
        stepIndex: 1,
        routeNodeId: 'walk',
        fromKind: 'vehicle',
        toKind: 'character',
        position: { x: 100, y: 0, z: 0 },
      },
    ])
  })

  it('keeps the current controller on both routes', () => {
    const network = buildGuideRouteStopNetwork([
      route('drive', 'vehicle', ['a', 'b']),
      route('flexible', 'both', ['c', 'd']),
    ], [])
    const plan = {
      requestedTarget: { routeNodeId: 'flexible', stopId: 'd' },
      destination: { routeNodeId: 'flexible', stopId: 'd' },
      outcome: 'reached-target',
      entry: {
        routeNodeId: 'drive',
        routeDistanceM: 0,
        position: { x: 0, y: 0, z: 0 },
        distanceToRouteM: 0,
        approachRequired: false,
      },
      steps: [
        {
          kind: 'teleport-link',
          linkId: 'teleport',
          from: { routeNodeId: 'drive', stopId: 'b' },
          to: { routeNodeId: 'flexible', stopId: 'c' },
        },
        {
          kind: 'route',
          routeNodeId: 'flexible',
          fromStopId: 'c',
          toStopId: 'd',
          startDistanceM: 0,
          endDistanceM: 100,
          direction: 1,
          distanceM: 100,
        },
      ],
      teleportCount: 0,
      physicalDistanceM: 300,
    } satisfies GuideRouteNetworkJourneyPlan
    expect(resolveGuideRouteControllerHandoffs({
      network,
      plan,
      initialKind: 'vehicle',
    })).toEqual([])
  })
})

function extStopId(value: string): string {
  return value
}
