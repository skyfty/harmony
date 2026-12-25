import type {
  GuideRouteNetworkJourneyPlan,
  GuideRouteStopNetwork,
  GuideRouteStopRef,
  GuideRouteTopologyTravelMode,
} from './guideRouteTopology'

export type GuideRouteControllerKind = 'character' | 'vehicle'

export type GuideRouteControllerHandoff = {
  /** Execute the switch immediately before this journey step. */
  stepIndex: number
  routeNodeId: string
  fromKind: GuideRouteControllerKind
  toKind: GuideRouteControllerKind
  position: { x: number; y: number; z: number }
}

function stopPosition(
  network: GuideRouteStopNetwork,
  stop: GuideRouteStopRef,
): { x: number; y: number; z: number } | null {
  const route = network.routes.find((entry) => entry.nodeId === stop.routeNodeId)
  const resolved = route?.stops.find((entry) => entry.stopId === stop.stopId)
  return resolved ? { ...resolved.position } : null
}

function resolveRequiredKind(
  mode: GuideRouteTopologyTravelMode,
  current: GuideRouteControllerKind,
): GuideRouteControllerKind {
  return mode === 'both' ? current : mode
}

/**
 * Resolves every actor switch required by a planned route. Travel mode never
 * changes route choice: it only inserts controller handoffs before entering a
 * route or before traversing a link into the target route.
 */
export function resolveGuideRouteControllerHandoffs(options: {
  network: GuideRouteStopNetwork
  plan: GuideRouteNetworkJourneyPlan
  initialKind: GuideRouteControllerKind
}): GuideRouteControllerHandoff[] | null {
  const routeModes = new Map(options.network.routes.map((route) => [route.nodeId, route.travelMode]))
  const handoffs: GuideRouteControllerHandoff[] = []
  let currentKind = options.initialKind

  for (let index = 0; index < options.plan.steps.length; index += 1) {
    const step = options.plan.steps[index]!
    const targetRouteNodeId = step.kind === 'route'
      ? step.routeNodeId
      : step.to.routeNodeId
    const mode = routeModes.get(targetRouteNodeId)
    if (!mode) {
      return null
    }
    const nextKind = resolveRequiredKind(mode, currentKind)
    if (nextKind === currentKind) {
      continue
    }
    const departure = step.kind === 'route'
      ? {
          x: options.plan.entry.position.x,
          y: options.plan.entry.position.y,
          z: options.plan.entry.position.z,
        }
      : stopPosition(options.network, step.from)
    if (!departure) {
      return null
    }
    handoffs.push({
      stepIndex: index,
      routeNodeId: targetRouteNodeId,
      fromKind: currentKind,
      toKind: nextKind,
      position: departure,
    })
    currentKind = nextKind
  }
  return handoffs
}
