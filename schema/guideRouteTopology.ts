/**
 * Pure Guide Route topology and routing.
 *
 * This module deliberately has no renderer, editor, DOM, or physics imports so
 * the same planner can run in the editor and in small runtimes.
 */

export type GuideRouteTopologyPoint = {
  x: number
  y: number
  z: number
}

export type GuideRouteTopologyTraveler = 'character' | 'vehicle'
export type GuideRouteTopologyTravelMode = GuideRouteTopologyTraveler | 'both'

export type GuideRouteStopLinkKind = 'physical' | 'teleport'

export type GuideRouteStopRef = {
  routeNodeId: string
  stopId: string
}

export type GuideRouteStopLink = {
  id: string
  kind: GuideRouteStopLinkKind
  from: GuideRouteStopRef
  to: GuideRouteStopRef
}

export type GuideRouteTopologyStop = GuideRouteStopRef & {
  kind?: 'stop'
  position: GuideRouteTopologyPoint
  routeDistanceM: number
}

export type GuideRouteTopologySample = {
  position: GuideRouteTopologyPoint
  routeDistanceM: number
}

export type GuideRouteTopologyRoute = {
  nodeId: string
  loop: boolean
  totalLengthM: number
  /** Existing authored route branching remains a physical route relationship. */
  branchOrigin?: GuideRouteStopRef | null
  stops: readonly GuideRouteTopologyStop[]
  travelMode: GuideRouteTopologyTravelMode
  samples: readonly GuideRouteTopologySample[]
}

export type GuideRouteStopNetwork = {
  routes: readonly GuideRouteTopologyRoute[]
  links: readonly GuideRouteStopLink[]
}

export type GuideRouteRouteJourneyStep = {
  kind: 'route'
  routeNodeId: string
  fromStopId: string | null
  toStopId: string
  startDistanceM: number
  endDistanceM: number
  direction: -1 | 1
  distanceM: number
  /** Traversal starts at a parent Stop and enters through the route's branch origin. */
  viaBranch?: boolean
  /** Reverse branch traversal finishes at a Stop on another route. */
  targetRouteNodeId?: string
}

export type GuideRoutePhysicalLinkJourneyStep = {
  kind: 'physical-link'
  linkId: string
  from: GuideRouteStopRef
  to: GuideRouteStopRef
  distanceM: number
}

export type GuideRouteTeleportLinkJourneyStep = {
  kind: 'teleport-link'
  linkId: string
  from: GuideRouteStopRef
  to: GuideRouteStopRef
}

export type GuideRouteNetworkJourneyStep =
  | GuideRouteRouteJourneyStep
  | GuideRoutePhysicalLinkJourneyStep
  | GuideRouteTeleportLinkJourneyStep

export type GuideRouteNetworkEntry = {
  routeNodeId: string
  routeDistanceM: number
  position: GuideRouteTopologyPoint
  distanceToRouteM: number
  approachRequired: boolean
}

export type GuideRouteNetworkJourneyPlan = {
  requestedTarget: GuideRouteStopRef
  destination: GuideRouteStopRef
  outcome: 'reached-target' | 'reached-nearest-stop'
  entry: GuideRouteNetworkEntry
  steps: GuideRouteNetworkJourneyStep[]
  teleportCount: number
  physicalDistanceM: number
}

export type PlanGuideRouteNetworkJourneyOptions = {
  network: GuideRouteStopNetwork
  target: GuideRouteStopRef
  traveler: GuideRouteTopologyTraveler
  position: GuideRouteTopologyPoint
  /** Within this full 3D distance the actor starts on the projected route. */
  onRouteToleranceM?: number
}

type GraphEdge = {
  to: string
  step: GuideRouteNetworkJourneyStep
  teleportCount: number
  distanceM: number
  order: number
}

type QueueEntry = {
  nodeId: string
  teleportCount: number
  distanceM: number
  order: number
  path: GuideRouteNetworkJourneyStep[]
}

type ProjectedRoutePoint = {
  route: GuideRouteTopologyRoute
  point: GuideRouteTopologyPoint
  routeDistanceM: number
  distanceM: number
}

type InitialRouteLink = {
  to: string
  step: GuideRouteRouteJourneyStep
  distanceM: number
  order: number
}

const EPSILON = 1e-5
const DEFAULT_ON_ROUTE_TOLERANCE_M = 0.5
const INFERRED_ROUTE_ATTACHMENT_TOLERANCE_M = 0.25
// Older branch routes may only retain their geometric connection.
const INFERRED_BRANCH_ORIGIN_TOLERANCE_M = 1
const GUIDE_ROUTE_PHYSICAL_LINK_PENALTY = 1_000_000_000_000

export function guideRouteStopKey(stop: GuideRouteStopRef): string {
  return `${stop.routeNodeId}\u0000${stop.stopId}`
}

function sameStop(left: GuideRouteStopRef, right: GuideRouteStopRef): boolean {
  return left.routeNodeId === right.routeNodeId && left.stopId === right.stopId
}

function distance3(left: GuideRouteTopologyPoint, right: GuideRouteTopologyPoint): number {
  return Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z)
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function directionDistance(
  fromDistanceM: number,
  toDistanceM: number,
  direction: -1 | 1,
  totalLengthM: number,
  loop: boolean,
): number {
  if (direction > 0) {
    const direct = toDistanceM - fromDistanceM
    return direct >= -EPSILON ? Math.max(0, direct) : (loop ? direct + totalLengthM : Number.POSITIVE_INFINITY)
  }
  const direct = fromDistanceM - toDistanceM
  return direct >= -EPSILON ? Math.max(0, direct) : (loop ? direct + totalLengthM : Number.POSITIVE_INFINITY)
}

function routeMovementSupportsTraveler(
  _route: GuideRouteTopologyRoute,
  _startDistanceM: number,
  _endDistanceM: number,
  _direction: -1 | 1,
  _traveler: GuideRouteTopologyTraveler,
): boolean {
  // Travel type now causes a controller handoff instead of removing a route
  // edge. Keep the traveler argument for the existing graph algorithm shape.
  return true
}

function projectToRoute(
  route: GuideRouteTopologyRoute,
  position: GuideRouteTopologyPoint,
): ProjectedRoutePoint | null {
  const samples = route.samples
  if (!samples.length) {
    return null
  }
  let best: ProjectedRoutePoint | null = null
  const considerPoint = (point: GuideRouteTopologyPoint, routeDistanceM: number) => {
    const distanceM = distance3(point, position)
    if (!best || distanceM < best.distanceM - EPSILON) {
      best = { route, point, routeDistanceM, distanceM }
    }
  }
  if (samples.length === 1) {
    considerPoint(samples[0]!.position, samples[0]!.routeDistanceM)
    return best
  }
  for (let index = 0; index + 1 < samples.length; index += 1) {
    const start = samples[index]!
    const end = samples[index + 1]!
    const dx = end.position.x - start.position.x
    const dy = end.position.y - start.position.y
    const dz = end.position.z - start.position.z
    const lengthSq = dx * dx + dy * dy + dz * dz
    const alpha = lengthSq > EPSILON
      ? clamp01((
          (position.x - start.position.x) * dx
          + (position.y - start.position.y) * dy
          + (position.z - start.position.z) * dz
        ) / lengthSq)
      : 0
    const point = {
      x: start.position.x + dx * alpha,
      y: start.position.y + dy * alpha,
      z: start.position.z + dz * alpha,
    }
    const routeDistanceM = start.routeDistanceM + (end.routeDistanceM - start.routeDistanceM) * alpha
    const distanceM = distance3(point, position)
    if (!best || distanceM < best.distanceM - EPSILON) {
      best = { route, point, routeDistanceM, distanceM }
    }
  }
  return best
}

function findNearestRoute(
  network: GuideRouteStopNetwork,
  traveler: GuideRouteTopologyTraveler,
  position: GuideRouteTopologyPoint,
): ProjectedRoutePoint | null {
  let best: ProjectedRoutePoint | null = null
  for (const route of network.routes) {
    const projection = projectToRoute(route, position)
    if (!projection || !route.stops.length) {
      continue
    }
    const canReachAStop = [1, -1].some((direction) => route.stops.some((stop) => (
      routeMovementSupportsTraveler(
        route,
        projection.routeDistanceM,
        stop.routeDistanceM,
        direction as -1 | 1,
        traveler,
      )
    )))
    if (!canReachAStop) {
      continue
    }
    if (
      !best
      || projection.distanceM < best.distanceM - EPSILON
      || (
        Math.abs(projection.distanceM - best.distanceM) <= EPSILON
        && route.nodeId.localeCompare(best.route.nodeId) < 0
      )
    ) {
      best = projection
    }
  }
  return best
}

function createInitialRouteLinks(
  route: GuideRouteTopologyRoute,
  entryDistanceM: number,
  traveler: GuideRouteTopologyTraveler,
): InitialRouteLink[] {
  const stops = route.stops.slice().sort((left, right) => (
    left.routeDistanceM - right.routeDistanceM || left.stopId.localeCompare(right.stopId)
  ))
  if (!stops.length) {
    return []
  }
  const links: InitialRouteLink[] = []
  const add = (stop: GuideRouteTopologyStop, direction: -1 | 1) => {
    if (!routeMovementSupportsTraveler(
      route,
      entryDistanceM,
      stop.routeDistanceM,
      direction,
      traveler,
    )) {
      return
    }
    const distanceM = directionDistance(
      entryDistanceM,
      stop.routeDistanceM,
      direction,
      route.totalLengthM,
      route.loop,
    )
    if (!Number.isFinite(distanceM)) {
      return
    }
    links.push({
      to: guideRouteStopKey(stop),
      distanceM,
      order: links.length,
      step: {
        kind: 'route',
        routeNodeId: route.nodeId,
        fromStopId: null,
        toStopId: stop.stopId,
        startDistanceM: entryDistanceM,
        endDistanceM: stop.routeDistanceM,
        direction,
        distanceM,
      },
    })
  }

  const atStop = stops.find((stop) => Math.abs(stop.routeDistanceM - entryDistanceM) <= EPSILON)
  if (atStop) {
    links.push({
      to: guideRouteStopKey(atStop),
      distanceM: 0,
      order: 0,
      step: {
        kind: 'route',
        routeNodeId: route.nodeId,
        fromStopId: null,
        toStopId: atStop.stopId,
        startDistanceM: entryDistanceM,
        endDistanceM: atStop.routeDistanceM,
        direction: 1,
        distanceM: 0,
      },
    })
    return links
  }

  const forward = stops.find((stop) => stop.routeDistanceM > entryDistanceM + EPSILON)
    ?? (route.loop ? stops[0] : undefined)
  const backward = stops.slice().reverse().find((stop) => stop.routeDistanceM < entryDistanceM - EPSILON)
    ?? (route.loop ? stops[stops.length - 1] : undefined)
  if (forward) {
    add(forward, 1)
  }
  if (backward) {
    add(backward, -1)
  }
  return links
}

function buildGraph(
  network: GuideRouteStopNetwork,
  traveler: GuideRouteTopologyTraveler,
  entry: ProjectedRoutePoint,
): { adjacency: Map<string, GraphEdge[]>; initial: InitialRouteLink[] } {
  const adjacency = new Map<string, GraphEdge[]>()
  const stopByKey = new Map<string, GuideRouteTopologyStop>()
  let order = 0
  const addEdge = (from: string, to: string, step: GuideRouteNetworkJourneyStep, teleportCount: number, distanceM: number) => {
    const edges = adjacency.get(from) ?? []
    edges.push({ to, step, teleportCount, distanceM, order: order++ })
    adjacency.set(from, edges)
  }

  for (const route of network.routes) {
    const stops = route.stops.slice().sort((left, right) => (
      left.routeDistanceM - right.routeDistanceM || left.stopId.localeCompare(right.stopId)
    ))
    for (const stop of stops) {
      stopByKey.set(guideRouteStopKey(stop), stop)
    }
    const pairs: Array<[GuideRouteTopologyStop, GuideRouteTopologyStop]> = []
    for (let index = 0; index + 1 < stops.length; index += 1) {
      pairs.push([stops[index]!, stops[index + 1]!])
    }
    if (route.loop && stops.length > 1) {
      pairs.push([stops[stops.length - 1]!, stops[0]!])
    }
    for (const [from, to] of pairs) {
      for (const direction of [1, -1] as const) {
        const start = direction > 0 ? from : to
        const end = direction > 0 ? to : from
        if (!routeMovementSupportsTraveler(route, start.routeDistanceM, end.routeDistanceM, direction, traveler)) {
          continue
        }
        const distanceM = directionDistance(
          start.routeDistanceM,
          end.routeDistanceM,
          direction,
          route.totalLengthM,
          route.loop,
        )
        if (!Number.isFinite(distanceM)) {
          continue
        }
        addEdge(guideRouteStopKey(start), guideRouteStopKey(end), {
          kind: 'route',
          routeNodeId: route.nodeId,
          fromStopId: start.stopId,
          toStopId: end.stopId,
          startDistanceM: start.routeDistanceM,
          endDistanceM: end.routeDistanceM,
          direction,
          distanceM,
        }, 0, distanceM)
      }
    }
  }

  // A branched route starts at an authored Stop on its parent. Preserve that
  // relationship as physical travel rather than requiring a new Stop link.
  for (const child of network.routes) {
    const origin = child.branchOrigin
    if (!origin) {
      continue
    }
    const parentKey = guideRouteStopKey(origin)
    const parentStop = stopByKey.get(parentKey)
    const firstStop = child.stops.slice().sort((left, right) => (
      left.routeDistanceM - right.routeDistanceM || left.stopId.localeCompare(right.stopId)
    ))[0]
    const childStart = child.samples[0]?.position
    if (
      !parentStop
      || !firstStop
      || !childStart
      || !routeMovementSupportsTraveler(child, 0, firstStop.routeDistanceM, 1, traveler)
    ) {
      continue
    }
    const bridgeDistanceM = distance3(parentStop.position, childStart)
    const distanceM = bridgeDistanceM + firstStop.routeDistanceM
    const firstKey = guideRouteStopKey(firstStop)
    addEdge(parentKey, firstKey, {
      kind: 'route',
      routeNodeId: child.nodeId,
      fromStopId: null,
      toStopId: firstStop.stopId,
      startDistanceM: 0,
      endDistanceM: firstStop.routeDistanceM,
      direction: 1,
      distanceM,
      viaBranch: true,
    }, 0, distanceM)
    addEdge(firstKey, parentKey, {
      kind: 'route',
      routeNodeId: child.nodeId,
      fromStopId: firstStop.stopId,
      toStopId: origin.stopId,
      startDistanceM: firstStop.routeDistanceM,
      endDistanceM: 0,
      direction: -1,
      distanceM,
      viaBranch: true,
      targetRouteNodeId: origin.routeNodeId,
    }, 0, distanceM)
  }

  for (const link of network.links) {
    if (sameStop(link.from, link.to)) {
      continue
    }
    const fromKey = guideRouteStopKey(link.from)
    const toKey = guideRouteStopKey(link.to)
    const fromStop = stopByKey.get(fromKey)
    const toStop = stopByKey.get(toKey)
    if (!fromStop || !toStop) {
      continue
    }
    const forwardStep: GuideRouteNetworkJourneyStep = link.kind === 'teleport'
      ? { kind: 'teleport-link', linkId: link.id, from: link.from, to: link.to }
      : {
          kind: 'physical-link',
          linkId: link.id,
          from: link.from,
          to: link.to,
          distanceM: distance3(fromStop.position, toStop.position),
        }
    const reverseStep: GuideRouteNetworkJourneyStep = link.kind === 'teleport'
      ? { kind: 'teleport-link', linkId: link.id, from: link.to, to: link.from }
      : {
          kind: 'physical-link',
          linkId: link.id,
          from: link.to,
          to: link.from,
          distanceM: distance3(fromStop.position, toStop.position),
        }
    const teleportCount = link.kind === 'teleport' ? 1 : 0
    const distanceM = link.kind === 'physical' ? distance3(fromStop.position, toStop.position) : 0
    const routeCost = link.kind === 'physical'
      ? GUIDE_ROUTE_PHYSICAL_LINK_PENALTY + distanceM
      : 0
    addEdge(fromKey, toKey, forwardStep, teleportCount, routeCost)
    addEdge(toKey, fromKey, reverseStep, teleportCount, routeCost)
  }

  return {
    adjacency,
    initial: createInitialRouteLinks(entry.route, entry.routeDistanceM, traveler),
  }
}

function compareCost(
  teleportCount: number,
  distanceM: number,
  otherTeleportCount: number,
  otherDistanceM: number,
): number {
  // Unified shortest path: walking and physical links contribute metres,
  // teleport links contribute zero. Transfer count is only a deterministic
  // tie-breaker between paths of equal total distance.
  return distanceM - otherDistanceM || teleportCount - otherTeleportCount
}

function heapPush(heap: QueueEntry[], entry: QueueEntry): void {
  heap.push(entry)
  let index = heap.length - 1
  while (index > 0) {
    const parent = (index - 1) >> 1
    const current = heap[index]!
    const previous = heap[parent]!
    if (
      compareCost(current.teleportCount, current.distanceM, previous.teleportCount, previous.distanceM) >= 0
    ) {
      break
    }
    heap[index] = previous
    heap[parent] = current
    index = parent
  }
}

function heapPop(heap: QueueEntry[]): QueueEntry | null {
  if (!heap.length) {
    return null
  }
  const first = heap[0]!
  const last = heap.pop()!
  if (!heap.length) {
    return first
  }
  heap[0] = last
  let index = 0
  while (true) {
    const left = index * 2 + 1
    const right = left + 1
    let smallest = index
    for (const candidate of [left, right]) {
      if (candidate >= heap.length) {
        continue
      }
      const a = heap[candidate]!
      const b = heap[smallest]!
      if (compareCost(a.teleportCount, a.distanceM, b.teleportCount, b.distanceM) < 0) {
        smallest = candidate
      }
    }
    if (smallest === index) {
      break
    }
    const swap = heap[index]!
    heap[index] = heap[smallest]!
    heap[smallest] = swap
    index = smallest
  }
  return first
}

export function planGuideRouteNetworkJourney(
  options: PlanGuideRouteNetworkJourneyOptions,
): GuideRouteNetworkJourneyPlan | null {
  const entry = findNearestRoute(options.network, options.traveler, options.position)
  if (!entry) {
    return null
  }
  const graph = buildGraph(options.network, options.traveler, entry)
  const stopByKey = new Map<string, GuideRouteTopologyStop>()
  let targetStop: GuideRouteTopologyStop | null = null
  for (const route of options.network.routes) {
    for (const stop of route.stops) {
      const key = guideRouteStopKey(stop)
      stopByKey.set(key, stop)
      if (sameStop(stop, options.target)) {
        targetStop = stop
      }
    }
  }
  if (!targetStop) {
    return null
  }

  const best = new Map<string, QueueEntry>()
  const queue: QueueEntry[] = []
  const order = graph.initial.map((link) => link.order)
  for (const link of graph.initial) {
    const candidate: QueueEntry = {
      nodeId: link.to,
      teleportCount: 0,
      distanceM: link.distanceM,
      order: link.order,
      path: link.distanceM > EPSILON ? [link.step] : [],
    }
    const previous = best.get(link.to)
    if (!previous || compareCost(candidate.teleportCount, candidate.distanceM, previous.teleportCount, previous.distanceM) < 0) {
      best.set(link.to, candidate)
      heapPush(queue, candidate)
    }
  }
  let settled: QueueEntry | null = null
  while (queue.length) {
    const current = heapPop(queue)!
    if (best.get(current.nodeId) !== current) {
      continue
    }
    if (current.nodeId === guideRouteStopKey(options.target)) {
      settled = current
      break
    }
    for (const edge of graph.adjacency.get(current.nodeId) ?? []) {
      const next: QueueEntry = {
        nodeId: edge.to,
        teleportCount: current.teleportCount + edge.teleportCount,
        distanceM: current.distanceM + edge.distanceM,
        order: current.order + order.length + edge.order,
        path: [...current.path, edge.step],
      }
      const previous = best.get(edge.to)
      if (
        !previous
        || compareCost(next.teleportCount, next.distanceM, previous.teleportCount, previous.distanceM) < 0
      ) {
        best.set(edge.to, next)
        heapPush(queue, next)
      }
    }
  }

  let result = settled
  if (!result) {
    for (const [key, candidate] of best) {
      const stop = stopByKey.get(key)
      if (!stop) {
        continue
      }
      if (!result) {
        result = candidate
        continue
      }
      const resultStop = stopByKey.get(result.nodeId)!
      const distanceToTarget = distance3(stop.position, targetStop.position)
      const resultDistanceToTarget = distance3(resultStop.position, targetStop.position)
      if (
        distanceToTarget < resultDistanceToTarget - EPSILON
        || (
          Math.abs(distanceToTarget - resultDistanceToTarget) <= EPSILON
          && key.localeCompare(result.nodeId) < 0
        )
      ) {
        result = candidate
      }
    }
  }
  if (!result) {
    return null
  }
  const destinationStop = stopByKey.get(result.nodeId)!
  const toleranceM = Math.max(0, options.onRouteToleranceM ?? DEFAULT_ON_ROUTE_TOLERANCE_M)
  return {
    requestedTarget: options.target,
    destination: { routeNodeId: destinationStop.routeNodeId, stopId: destinationStop.stopId },
    outcome: settled ? 'reached-target' : 'reached-nearest-stop',
    entry: {
      routeNodeId: entry.route.nodeId,
      routeDistanceM: entry.routeDistanceM,
      position: entry.point,
      distanceToRouteM: entry.distanceM,
      approachRequired: entry.distanceM > toleranceM,
    },
    steps: result.path,
    teleportCount: result.teleportCount,
    physicalDistanceM: result.path.reduce((total, step) => (
      step.kind === 'teleport-link' ? total : total + step.distanceM
    ), 0),
  }
}

function inferGuideRouteEndpointAttachments(
  routes: readonly GuideRouteTopologyRoute[],
  authoredLinks: readonly GuideRouteStopLink[],
): GuideRouteStopLink[] {
  const inferred: GuideRouteStopLink[] = []
  const knownPairs = new Set<string>()
  const pairKey = (left: GuideRouteStopRef, right: GuideRouteStopRef) => (
    [guideRouteStopKey(left), guideRouteStopKey(right)].sort().join('\u0001')
  )
  for (const link of authoredLinks) {
    knownPairs.add(pairKey(link.from, link.to))
  }
  for (const child of routes) {
    if (child.branchOrigin || child.stops.length < 2 || child.samples.length < 2) {
      continue
    }
    const orderedStops = child.stops.slice().sort((left, right) => (
      left.routeDistanceM - right.routeDistanceM || left.stopId.localeCompare(right.stopId)
    ))
    const firstSample = child.samples[0]!
    const lastSample = child.samples[child.samples.length - 1]!
    const endpoints: GuideRouteTopologyStop[] = []
    const first = orderedStops[0]!
    if (Math.abs(first.routeDistanceM - firstSample.routeDistanceM) <= 0.05) {
      endpoints.push(first)
    }
    const last = orderedStops[orderedStops.length - 1]!
    if (
      Math.abs(last.routeDistanceM - lastSample.routeDistanceM) <= 0.05
      && !sameStop(last, first)
    ) {
      endpoints.push(last)
    }
    for (const endpoint of endpoints) {
      let best: {
        parent: GuideRouteTopologyRoute
        attachment: GuideRouteTopologyStop
        distanceM: number
      } | null = null
      for (const parent of routes) {
        if (parent.nodeId === child.nodeId || !parent.stops.length) {
          continue
        }
        const projection = projectToRoute(parent, endpoint.position)
        if (
          !projection
          || projection.distanceM > INFERRED_ROUTE_ATTACHMENT_TOLERANCE_M
          || (best && projection.distanceM >= best.distanceM - EPSILON)
        ) {
          continue
        }
        let attachment: GuideRouteTopologyStop | null = null
        for (const candidate of parent.stops) {
          const distanceM = distance3(candidate.position, projection.point)
          if (!attachment || distanceM < distance3(attachment.position, projection.point) - EPSILON) {
            attachment = candidate
          }
        }
        if (attachment) {
          best = { parent, attachment, distanceM: projection.distanceM }
        }
      }
      if (!best) {
        continue
      }
      const from = { routeNodeId: best.parent.nodeId, stopId: best.attachment.stopId }
      const to = { routeNodeId: child.nodeId, stopId: endpoint.stopId }
      const pair = pairKey(from, to)
      if (knownPairs.has(pair)) {
        continue
      }
      knownPairs.add(pair)
      inferred.push({
        id: `inferred-attachment:${guideRouteStopKey(from)}:${guideRouteStopKey(to)}`,
        kind: 'physical',
        from,
        to,
      })
    }
  }
  return inferred
}

function inferGuideRouteBranchOrigins(
  routes: readonly GuideRouteTopologyRoute[],
): GuideRouteTopologyRoute[] {
  const inferred = new Map<string, GuideRouteStopRef>()
  for (const child of routes) {
    if (child.branchOrigin || !child.samples.length) {
      continue
    }
    const childStart = child.samples[0]!.position
    let best: {
      parent: GuideRouteTopologyRoute
      stop: GuideRouteTopologyStop
      distanceM: number
    } | null = null
    for (const parent of routes) {
      if (parent.nodeId === child.nodeId || !parent.samples.length || !parent.stops.length) {
        continue
      }
      const projection = projectToRoute(parent, childStart)
      if (!projection || projection.distanceM > INFERRED_BRANCH_ORIGIN_TOLERANCE_M + EPSILON) {
        continue
      }
      let stop: GuideRouteTopologyStop | null = null
      for (const candidate of parent.stops) {
        const distanceM = distance3(candidate.position, projection.point)
        if (
          !stop
          || distanceM < distance3(stop.position, projection.point) - EPSILON
          || (
            Math.abs(distanceM - distance3(stop.position, projection.point)) <= EPSILON
            && candidate.stopId.localeCompare(stop.stopId) < 0
          )
        ) {
          stop = candidate
        }
      }
      if (
        stop
        && (
          !best
          || projection.distanceM < best.distanceM - EPSILON
          || (
            Math.abs(projection.distanceM - best.distanceM) <= EPSILON
            && parent.nodeId.localeCompare(best.parent.nodeId) < 0
          )
        )
      ) {
        best = { parent, stop, distanceM: projection.distanceM }
      }
    }
    if (best) {
      inferred.set(child.nodeId, {
        routeNodeId: best.parent.nodeId,
        stopId: best.stop.stopId,
      })
    }
  }

  // Deterministically break pathological mutual attachments between legacy routes.
  for (const childId of Array.from(inferred.keys()).sort()) {
    const path: string[] = []
    let cursor = childId
    while (inferred.has(cursor) && !path.includes(cursor)) {
      path.push(cursor)
      cursor = inferred.get(cursor)!.routeNodeId
    }
    if (!path.includes(cursor)) {
      continue
    }
    const cycle = path.slice(path.indexOf(cursor)).sort()
    inferred.delete(cycle[cycle.length - 1]!)
  }

  return routes.map((route) => {
    const branchOrigin = route.branchOrigin ?? inferred.get(route.nodeId) ?? null
    return branchOrigin === route.branchOrigin ? route : { ...route, branchOrigin }
  })
}

export function buildGuideRouteStopNetwork(
  routes: readonly GuideRouteTopologyRoute[],
  links: readonly GuideRouteStopLink[],
): GuideRouteStopNetwork {
  const seen = new Set<string>()
  const authoredLinks = links.filter((link) => {
    if (!link.id || seen.has(link.id)) {
      return false
    }
    seen.add(link.id)
    return true
  })
  const normalizedRoutes = inferGuideRouteBranchOrigins(routes)
  return {
    routes: normalizedRoutes,
    links: [
      ...authoredLinks,
      ...inferGuideRouteEndpointAttachments(normalizedRoutes, authoredLinks),
    ],
  }
}
