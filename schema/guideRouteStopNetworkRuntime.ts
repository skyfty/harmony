import * as THREE from 'three'

import type { SceneNode } from './core'
import {
  GUIDE_ROUTE_COMPONENT_TYPE,
  clampGuideRouteComponentProps,
  type GuideRouteComponentProps,
} from './components/definitions/guideRouteComponent'
import { evaluateGuideRoute } from './guideRouteRuntime'
import {
  buildGuideRouteStopNetwork,
  planGuideRouteNetworkJourney,
  type GuideRouteNetworkJourneyPlan,
  type GuideRouteStopLink,
  type GuideRouteTopologyRoute,
  type GuideRouteTopologyTraveler,
} from './guideRouteTopology'
import type { GuideRouteNavigationStop } from './punchScenicDestinations'

export type GuideRouteStopNetworkScene = {
  iterNodes: () => Iterable<SceneNode>
  nodeObjectMap: Map<string, THREE.Object3D>
}

export type EvaluatedGuideRouteStopNetwork = {
  routes: GuideRouteTopologyRoute[]
  links: GuideRouteStopLink[]
  navigationStops: GuideRouteNavigationStop[]
}

/**
 * Evaluates authored routes once and adapts them to the renderer-free network.
 * Geometry is retained separately by execution; routing only needs distances,
 * travel modes, Stop poses and short position samples.
 */
export function evaluateGuideRouteStopNetwork(
  scene: GuideRouteStopNetworkScene,
): EvaluatedGuideRouteStopNetwork {
  const routes: GuideRouteTopologyRoute[] = []
  const links: GuideRouteStopLink[] = []
  const navigationStops: GuideRouteNavigationStop[] = []
  const nodeIds = new Set<string>()

  for (const node of scene.iterNodes()) {
    const component = node.components?.[GUIDE_ROUTE_COMPONENT_TYPE]
    if (!component || component.enabled === false || node.dynamicMesh?.type !== 'GuideRoute') {
      continue
    }
    const props = clampGuideRouteComponentProps(
      component.props as Partial<GuideRouteComponentProps> | null | undefined,
    )
    const routeObject = scene.nodeObjectMap.get(node.id) ?? null
    const evaluation = evaluateGuideRoute({ routeNode: node, providerObject: routeObject, routeObject })
    if (evaluation.status !== 'ready' || evaluation.totalLength <= 0) {
      continue
    }
    nodeIds.add(node.id)
    const routePoints: Array<GuideRouteTopologyRoute['stops'][number]> = evaluation.stops.map((stop) => {
      const position = { x: stop.projectedPoint.x, y: stop.projectedPoint.y, z: stop.projectedPoint.z }
      const leg = props.legs.find((entry) => entry.id === stop.definition.legId)
      if (leg) {
        navigationStops.push({
          routeNodeId: node.id,
          legId: leg.id,
          stopId: stop.definition.id,
          travelMode: leg.travelMode,
          position,
        })
      }
      return {
        routeNodeId: node.id,
        stopId: stop.definition.id,
        kind: 'stop' as const,
        position,
        routeDistanceM: stop.routeDistance,
      }
    })
    for (const leg of props.legs) {
      if (leg.kind !== 'path') {
        continue
      }
      const compiled = evaluation.legs.find((entry) => entry.definition.id === leg.id)
      if (!compiled || !compiled.points.length) {
        continue
      }
      for (const anchor of leg.anchors) {
        if (!anchor.id || routePoints.some((point) => point.stopId === anchor.id)) {
          continue
        }
        let nearestIndex = 0
        let nearestDistanceSq = Number.POSITIVE_INFINITY
        for (let index = 0; index < compiled.points.length; index += 1) {
          const point = compiled.points[index]!
          const dx = point.x - anchor.x
          const dy = point.y - anchor.y
          const dz = point.z - anchor.z
          const distanceSq = dx * dx + dy * dy + dz * dz
          if (distanceSq < nearestDistanceSq) {
            nearestDistanceSq = distanceSq
            nearestIndex = index
          }
        }
        const position = compiled.points[nearestIndex]!
        routePoints.push({
          routeNodeId: node.id,
          stopId: anchor.id,
          kind: 'path-anchor',
          position: { x: position.x, y: position.y, z: position.z },
          routeDistanceM: compiled.routeStartDistance
            + (compiled.cumulativeLengths[nearestIndex] ?? 0),
        })
      }
    }
    routes.push({
      nodeId: node.id,
      loop: evaluation.loop,
      totalLengthM: evaluation.totalLength,
      branchOrigin: props.branchOrigin ? { ...props.branchOrigin } : null,
      stops: routePoints,
      travelIntervals: evaluation.legs.map((leg) => ({
        startDistanceM: leg.routeStartDistance,
        endDistanceM: leg.routeEndDistance,
        travelers: leg.definition.travelMode === 'both'
          ? ['character', 'vehicle']
          : [leg.definition.travelMode],
      })),
      samples: evaluation.points.map((position, index) => ({
        position: { x: position.x, y: position.y, z: position.z },
        routeDistanceM: evaluation.cumulativeLengths[index] ?? 0,
      })),
    })
    for (const connection of props.stopConnections ?? []) {
      const endpointPointId = (endpoint: typeof connection.from) => (
        endpoint.kind === 'stop' ? endpoint.stopId : endpoint.anchorId
      )
      links.push({
        id: `${node.id}:${connection.id}`,
        kind: connection.kind,
        from: {
          routeNodeId: connection.from.routeNodeId === '@owner' ? node.id : connection.from.routeNodeId,
          stopId: endpointPointId(connection.from),
        },
        to: {
          routeNodeId: connection.to.routeNodeId,
          stopId: endpointPointId(connection.to),
        },
      })
    }
  }

  return {
    routes,
    navigationStops,
    links: links.filter((link) => (
      nodeIds.has(link.from.routeNodeId) && nodeIds.has(link.to.routeNodeId)
    )),
  }
}

export function planGuideRouteStopNetworkJourney(
  scene: GuideRouteStopNetworkScene,
  options: {
    target: { routeNodeId: string; stopId: string }
    traveler: GuideRouteTopologyTraveler
    position: THREE.Vector3
    onRouteToleranceM?: number
  },
): GuideRouteNetworkJourneyPlan | null {
  const evaluated = evaluateGuideRouteStopNetwork(scene)
  return planGuideRouteNetworkJourney({
    network: buildGuideRouteStopNetwork(evaluated.routes, evaluated.links),
    target: options.target,
    traveler: options.traveler,
    position: {
      x: options.position.x,
      y: options.position.y,
      z: options.position.z,
    },
    onRouteToleranceM: options.onRouteToleranceM,
  })
}
