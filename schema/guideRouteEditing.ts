import type { Vector3Like } from './core'
import {
  clampGuideRouteComponentProps,
  cloneGuideRouteComponentProps,
  createGuideRoutePathGeometry,
  type GuidePathGeometry,
  type GuideRouteBranchOrigin,
  type GuideRouteComponentProps,
  type GuideRoutePathAnchor,
  type GuideRouteSpeedProfile,
  type GuideRouteStop,
  type GuideRouteTravelMode,
} from './components/definitions/guideRouteComponent'

const FALLBACK_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

export function createGuideRouteEntityId(prefix: string): string {
  const random = Array.from({ length: 8 }, () => (
    FALLBACK_ID_ALPHABET[Math.floor(Math.random() * FALLBACK_ID_ALPHABET.length)]
  )).join('')
  return `${prefix}-${Date.now().toString(36)}-${random}`
}

export function copyGuideRoutePoint(point: Vector3Like): Vector3Like {
  return { x: point.x, y: point.y, z: point.z }
}

export function pointsEqual(a: Vector3Like, b: Vector3Like, epsilon = 1e-5): boolean {
  return (
    Math.abs(a.x - b.x) <= epsilon
    && Math.abs(a.y - b.y) <= epsilon
    && Math.abs(a.z - b.z) <= epsilon
  )
}

function createUniqueAnchorId(geometry: GuidePathGeometry, preferred?: string): string {
  const existing = new Set(geometry.anchors.map((anchor) => anchor.id).filter(Boolean))
  if (preferred && !existing.has(preferred)) {
    return preferred
  }
  let id = createGuideRouteEntityId('anchor')
  while (existing.has(id)) {
    id = createGuideRouteEntityId('anchor')
  }
  return id
}

export function createGuideRoutePathAnchor(
  point: Vector3Like,
  id = createGuideRouteEntityId('anchor'),
): GuideRoutePathAnchor {
  return { ...copyGuideRoutePoint(point), id }
}

function trimDuplicatePoints(points: readonly Vector3Like[]): Vector3Like[] {
  const result: Vector3Like[] = []
  for (const point of points) {
    const normalized = copyGuideRoutePoint(point)
    if (!result.length || !pointsEqual(result[result.length - 1]!, normalized)) {
      result.push(normalized)
    }
  }
  return result
}

export function appendGuideRoutePathExtension(
  source: GuideRouteComponentProps,
  _endpoint: Vector3Like,
  extensionPoints: readonly Vector3Like[],
): GuideRouteComponentProps {
  const props = cloneGuideRouteComponentProps(source)
  if (props.geometry.kind !== 'path') {
    return props
  }
  for (const point of trimDuplicatePoints(extensionPoints)) {
    const lastAnchor = props.geometry.anchors[props.geometry.anchors.length - 1]
    if (!lastAnchor || !pointsEqual(lastAnchor, point)) {
      props.geometry.anchors.push(createGuideRoutePathAnchor(
        point,
        createUniqueAnchorId(props.geometry),
      ))
    }
  }
  return props
}

export function prependGuideRoutePathExtension(
  source: GuideRouteComponentProps,
  _endpoint: Vector3Like,
  extensionPoints: readonly Vector3Like[],
): GuideRouteComponentProps {
  const props = cloneGuideRouteComponentProps(source)
  if (props.geometry.kind !== 'path') {
    return props
  }
  const geometry = props.geometry
  const prepended = trimDuplicatePoints(extensionPoints)
    .reverse()
    .filter((point) => (
      !geometry.anchors[0]
      || !pointsEqual(geometry.anchors[0], point)
    ))
    .map((point) => createGuideRoutePathAnchor(
      point,
      createUniqueAnchorId(geometry),
    ))
  geometry.anchors.unshift(...prepended)
  return props
}

export function createGuideRouteBranchProps(options: {
  parentRouteNodeId: string
  sourceStop: GuideRouteStop
  points: readonly Vector3Like[]
  travelMode: GuideRouteTravelMode
  speedProfile?: Partial<GuideRouteSpeedProfile>
  surfaceProviderNodeId: string | null
}): GuideRouteComponentProps {
  const points = trimDuplicatePoints(options.points)
  const branchOrigin: GuideRouteBranchOrigin = {
    routeNodeId: options.parentRouteNodeId,
    stopId: options.sourceStop.id,
  }
  return clampGuideRouteComponentProps({
    loop: false,
    travelMode: options.travelMode,
    speedProfile: (options.speedProfile ?? {}) as GuideRouteSpeedProfile,
    geometry: createGuideRoutePathGeometry({
      surfaceProviderNodeId: options.surfaceProviderNodeId,
      preserveAuthoredY: !options.surfaceProviderNodeId,
      anchors: points.map((point) => createGuideRoutePathAnchor(point)),
    }),
    stops: [],
    stopConnections: [],
    origin: null,
    branchOrigin,
  })
}

export function insertGuideRoutePathStop(
  source: GuideRouteComponentProps,
  options: {
    anchorIndex: number
    anchor: Vector3Like
  },
): {
  props: GuideRouteComponentProps
  stopId: string
  anchorId: string
} | null {
  const props = cloneGuideRouteComponentProps(source)
  if (props.geometry.kind !== 'path') {
    return null
  }
  const anchorIndex = Math.max(0, Math.min(props.geometry.anchors.length, Math.trunc(options.anchorIndex)))
  const anchorId = createUniqueAnchorId(props.geometry)
  const anchor = createGuideRoutePathAnchor(options.anchor, anchorId)
  props.geometry.anchors.splice(anchorIndex, 0, anchor)
  const stopId = createGuideRouteEntityId('stop')
  props.stops.push({
    id: stopId,
    anchor: copyGuideRoutePoint(options.anchor),
    controlAnchorId: anchorId,
  })
  return { props, stopId, anchorId }
}

export function addGuideRouteStop(
  source: GuideRouteComponentProps,
  options: {
    anchor: Vector3Like
  },
): { props: GuideRouteComponentProps; stopId: string } {
  const props = cloneGuideRouteComponentProps(source)
  const stopId = createGuideRouteEntityId('stop')
  props.stops.push({
    id: stopId,
    anchor: copyGuideRoutePoint(options.anchor),
    controlAnchorId: null,
  })
  return { props, stopId }
}

export function addGuideRouteStopAtPathAnchor(
  source: GuideRouteComponentProps,
  options: {
    anchorId: string
  },
): {
  props: GuideRouteComponentProps
  stopId: string
  created: boolean
} | null {
  const props = cloneGuideRouteComponentProps(source)
  if (props.geometry.kind !== 'path') {
    return null
  }
  const anchor = props.geometry.anchors.find((entry) => entry.id === options.anchorId)
  if (!anchor) {
    return null
  }
  const existing = props.stops.find((stop) => stop.controlAnchorId === anchor.id)
  if (existing) {
    return {
      props,
      stopId: existing.id,
      created: false,
    }
  }
  const stopId = createGuideRouteEntityId('stop')
  props.stops.push({
    id: stopId,
    anchor: copyGuideRoutePoint(anchor),
    controlAnchorId: anchor.id,
  })
  return {
    props,
    stopId,
    created: true,
  }
}

export function moveGuideRouteStop(
  source: GuideRouteComponentProps,
  stopId: string,
  anchor: Vector3Like,
): GuideRouteComponentProps | null {
  const props = cloneGuideRouteComponentProps(source)
  const stop = props.stops.find((entry) => entry.id === stopId)
  if (!stop) {
    return null
  }
  stop.anchor = copyGuideRoutePoint(anchor)
  if (stop.controlAnchorId && props.geometry.kind === 'path') {
    const controlAnchor = props.geometry.anchors.find((entry) => entry.id === stop.controlAnchorId)
    if (controlAnchor) {
      controlAnchor.x = anchor.x
      controlAnchor.y = anchor.y
      controlAnchor.z = anchor.z
    }
  }
  return props
}

export function removeGuideRouteStop(
  source: GuideRouteComponentProps,
  stopId: string,
): {
  props: GuideRouteComponentProps
  removedStop: GuideRouteStop | null
} {
  const props = cloneGuideRouteComponentProps(source)
  const stop = props.stops.find((entry) => entry.id === stopId) ?? null
  if (!stop) {
    return { props, removedStop: null }
  }
  props.stops = props.stops.filter((entry) => entry.id !== stopId)
  return { props, removedStop: stop }
}

export function removeGuideRoutePathAnchor(
  source: GuideRouteComponentProps,
  options: {
    anchorId: string
  },
): {
  props: GuideRouteComponentProps
  removedAnchorId: string
} | null {
  const props = cloneGuideRouteComponentProps(source)
  if (props.geometry.kind !== 'path' || props.geometry.anchors.length <= 2) {
    return null
  }
  const anchorIndex = props.geometry.anchors.findIndex((anchor) => anchor.id === options.anchorId)
  if (anchorIndex < 0) {
    return null
  }
  const [removedAnchor] = props.geometry.anchors.splice(anchorIndex, 1)
  for (const stop of props.stops) {
    if (stop.controlAnchorId === removedAnchor?.id) {
      stop.controlAnchorId = null
    }
  }
  if (anchorIndex === 0) {
    props.branchOrigin = null
  }
  return {
    props,
    removedAnchorId: options.anchorId,
  }
}

export function moveGuideRoutePathAnchor(
  source: GuideRouteComponentProps,
  anchorId: string,
  point: Vector3Like,
): GuideRouteComponentProps | null {
  const props = cloneGuideRouteComponentProps(source)
  if (props.geometry.kind !== 'path') {
    return null
  }
  const anchor = props.geometry.anchors.find((entry) => entry.id === anchorId)
  if (!anchor) {
    return null
  }
  anchor.x = point.x
  anchor.y = point.y
  anchor.z = point.z
  for (const stop of props.stops) {
    if (stop.controlAnchorId === anchorId) {
      stop.anchor = copyGuideRoutePoint(point)
    }
  }
  return props
}

export function unlinkGuideRouteBranchOrigins(
  source: GuideRouteComponentProps,
): GuideRouteComponentProps {
  return {
    ...cloneGuideRouteComponentProps(source),
    branchOrigin: null,
  }
}
