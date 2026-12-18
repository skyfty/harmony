import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import {
  GUIDE_ROUTE_COMPONENT_TYPE,
  type GuideRouteComponentProps,
} from '@schema/components'
import { useSceneStore } from '@/stores/sceneStore'

function createStoppedRoute(store: ReturnType<typeof useSceneStore>, name: string) {
  const route = store.createGuideRouteNode({
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
    ],
    surfaceProviderNodeId: null,
    travelMode: 'character',
    name,
  })!
  const props = route.components?.[GUIDE_ROUTE_COMPONENT_TYPE]?.props as GuideRouteComponentProps
  const leg = props.legs[0]!
  const stop = store.addGuideRouteStopAtPathAnchor(route.id, {
    legId: leg.id,
    anchorId: leg.kind === 'path' ? leg.anchors[0]!.id! : '',
    name: `${name} Stop`,
  })!
  return { routeId: route.id, stopId: stop.stopId }
}

function readConnections(store: ReturnType<typeof useSceneStore>, routeNodeId: string) {
  const route = store.nodes.find((node) => node.id === routeNodeId)!
  return (
    route.components?.[GUIDE_ROUTE_COMPONENT_TYPE]?.props as GuideRouteComponentProps
  ).stopConnections ?? []
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('Guide Route Stop connections', () => {
  it('stores bidirectional physical and teleport transfers without duplicating a kind', () => {
    const store = useSceneStore()
    const first = createStoppedRoute(store, 'G1')
    const second = createStoppedRoute(store, 'G2')

    const physical = store.createGuideRouteStopConnection({
      fromRouteNodeId: first.routeId,
      fromStopId: first.stopId,
      toRouteNodeId: second.routeId,
      toStopId: second.stopId,
      kind: 'physical',
    })
    const teleport = store.createGuideRouteStopConnection({
      fromRouteNodeId: first.routeId,
      fromStopId: first.stopId,
      toRouteNodeId: second.routeId,
      toStopId: second.stopId,
      kind: 'teleport',
    })

    expect(physical?.kind).toBe('physical')
    expect(teleport?.kind).toBe('teleport')
    expect(store.createGuideRouteStopConnection({
      fromRouteNodeId: second.routeId,
      fromStopId: second.stopId,
      toRouteNodeId: first.routeId,
      toStopId: first.stopId,
      kind: 'teleport',
    })).toBeNull()
    expect(readConnections(store, first.routeId)).toHaveLength(2)
  })

  it('removes incident transfers when a Stop is deleted', () => {
    const store = useSceneStore()
    const first = createStoppedRoute(store, 'G1')
    const second = createStoppedRoute(store, 'G2')
    const connection = store.createGuideRouteStopConnection({
      fromRouteNodeId: first.routeId,
      fromStopId: first.stopId,
      toRouteNodeId: second.routeId,
      toStopId: second.stopId,
      kind: 'teleport',
    })!

    expect(store.removeGuideRouteStopWithLinks(first.routeId, first.stopId)).toBe(true)
    expect(readConnections(store, first.routeId)).toEqual([])
    expect(store.removeGuideRouteStopConnection(connection.id)).toBe(false)
  })
})
