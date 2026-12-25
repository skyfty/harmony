import * as THREE from 'three'

import type { SceneNode } from './core'
import {
  clampGuideRouteComponentProps,
  type GuidePathGeometry,
  type GuideRouteComponentProps,
  type GuideRouteGeometry,
  type GuideRouteSpeedProfile,
  type GuideRouteStop,
  type GuideRouteTravelMode,
  type GuideProceduralRoadGeometry,
} from './components/definitions/guideRouteComponent'
import {
  getProceduralLandscapeGuideRouteSurfaceState,
  getProceduralLandscapeRoadCenterlineLocal,
  sampleProceduralLandscapeGuideRouteSurface,
} from './proceduralLandscape/runtime'
import {
  buildPolylineMetricData,
  projectPointToPolyline,
  samplePolylineAtS,
  type PolylineMetricData,
} from './polylineProgress'

export type EvaluatedGuideRouteStatus =
  | 'ready'
  | 'empty-route'
  | 'provider-missing'
  | 'provider-loading'
  | 'provider-error'
  | 'invalid-route'
  | 'surface-gap'

export type CompiledGuideRouteSegment = {
  geometry: GuideRouteGeometry
  points: THREE.Vector3[]
  normals: THREE.Vector3[]
  cumulativeLengths: number[]
  metricData: PolylineMetricData
  totalLength: number
  travelMode: GuideRouteTravelMode
  speedProfile: GuideRouteSpeedProfile
}

export type CompiledGuideStop = {
  routeNodeId: string
  definition: GuideRouteStop
  routeDistance: number
  projectedPoint: THREE.Vector3
  projectionDistance: number
}

export type GuideRouteStopEventContext = {
  isTourTarget: boolean
}

export function guideRouteEventKey(routeNodeId: string, entityId: string): string {
  return `${routeNodeId}:${entityId}`
}

export type EvaluatedGuideRoute = {
  status: EvaluatedGuideRouteStatus
  message: string | null
  routeNodeId: string
  providerNodeId: string | null
  revision: number
  loop: boolean
  travelMode: GuideRouteTravelMode
  speedProfile: GuideRouteSpeedProfile
  points: THREE.Vector3[]
  normals: THREE.Vector3[]
  cumulativeLengths: number[]
  totalLength: number
  segment: CompiledGuideRouteSegment | null
  stops: CompiledGuideStop[]
  warnings: string[]
  drop?: boolean
}

export type EvaluateGuideRouteParams = {
  routeNode: SceneNode
  providerObject: THREE.Object3D | null
  routeObject?: THREE.Object3D | null
}

export function resolveGuideRoutePrimaryProviderNodeId(
  props: Partial<GuideRouteComponentProps> | null | undefined,
): string | null {
  const geometry = clampGuideRouteComponentProps(props).geometry
  return geometry.kind === 'road'
    ? geometry.providerNodeId
    : geometry.surfaceProviderNodeId
}

type SegmentCompilationResult =
  | {
      ok: true
      segment: CompiledGuideRouteSegment
      providerRevision: number
      providerNodeId: string | null
      warnings: string[]
    }
  | {
      ok: false
      status: EvaluatedGuideRouteStatus
      message: string
      providerRevision: number
      providerNodeId: string | null
    }

const ROUTE_CACHE_LIMIT = 64
const routeEvaluationCache = new Map<string, EvaluatedGuideRoute>()
const UP = new THREE.Vector3(0, 1, 0)

function emptyEvaluation(
  routeNode: SceneNode,
  status: EvaluatedGuideRouteStatus,
  message: string,
  providerNodeId: string | null = null,
  revision = 0,
): EvaluatedGuideRoute {
  return {
    status,
    message,
    routeNodeId: routeNode.id,
    providerNodeId,
    revision,
    loop: false,
    travelMode: 'character',
    speedProfile: {
      cruiseSpeedMps: 1.4,
      lateralAccelLimitMps2: 2.5,
    },
    points: [],
    normals: [],
    cumulativeLengths: [],
    totalLength: 0,
    segment: null,
    stops: [],
    warnings: [],
  }
}

function normalizeXZDirection(x: number, z: number): { x: number; z: number } {
  const length = Math.hypot(x, z)
  return length > 1e-8
    ? { x: x / length, z: z / length }
    : { x: 1, z: 0 }
}

function buildCumulativeLengths(points: readonly THREE.Vector3[]): number[] {
  const lengths = new Array<number>(points.length)
  let total = 0
  for (let index = 0; index < points.length; index += 1) {
    if (index > 0) {
      total += points[index]!.distanceTo(points[index - 1]!)
    }
    lengths[index] = total
  }
  return lengths
}

function appendUniquePoint(
  points: THREE.Vector3[],
  normals: THREE.Vector3[],
  point: THREE.Vector3,
  normal: THREE.Vector3,
): void {
  const previous = points[points.length - 1]
  if (previous && previous.distanceToSquared(point) <= 1e-8) {
    normals[normals.length - 1] = normal.clone()
    return
  }
  points.push(point.clone())
  normals.push(normal.clone())
}

function resolveRoadWorldCenterline(
  providerNodeId: string,
  providerObject: THREE.Object3D,
): THREE.Vector3[] {
  const centerline = getProceduralLandscapeRoadCenterlineLocal(providerNodeId)
  const raw = centerline?.pointsXZ
  if (!raw || raw.length < 4) {
    return []
  }
  providerObject.updateMatrixWorld(true)
  const points: THREE.Vector3[] = []
  for (let index = 0; index + 1 < raw.length; index += 2) {
    points.push(new THREE.Vector3(raw[index]!, 0, raw[index + 1]!))
  }
  for (const point of points) {
    point.applyMatrix4(providerObject.matrixWorld)
  }
  return points
}

function compileRoadGeometry(
  geometry: GuideProceduralRoadGeometry,
  travelMode: GuideRouteTravelMode,
  speedProfile: GuideRouteSpeedProfile,
  providerObject: THREE.Object3D | null,
): SegmentCompilationResult {
  const state = getProceduralLandscapeGuideRouteSurfaceState(geometry.providerNodeId)
  if (!state) {
    return {
      ok: false,
      status: 'provider-missing',
      message: `Road provider ${geometry.providerNodeId} is missing.`,
      providerRevision: 0,
      providerNodeId: geometry.providerNodeId,
    }
  }
  if (state.status !== 'ready') {
    return {
      ok: false,
      status: state.status === 'error' ? 'provider-error' : 'provider-loading',
      message: state.message ?? 'Road provider is not ready.',
      providerRevision: state.revision,
      providerNodeId: geometry.providerNodeId,
    }
  }
  const centerline = providerObject
    ? resolveRoadWorldCenterline(geometry.providerNodeId, providerObject)
    : []
  if (centerline.length < 2) {
    return {
      ok: false,
      status: 'invalid-route',
      message: `Guide Route ${geometry.providerNodeId} has no generated road centerline.`,
      providerRevision: state.revision,
      providerNodeId: geometry.providerNodeId,
    }
  }
  const sourceMetric = buildPolylineMetricData(centerline, { closed: false, mode: 'xz' })
  if (!sourceMetric || sourceMetric.totalLength <= 1e-6) {
    return {
      ok: false,
      status: 'invalid-route',
      message: 'The generated road centerline is degenerate.',
      providerRevision: state.revision,
      providerNodeId: geometry.providerNodeId,
    }
  }

  const startT = Math.max(0, Math.min(1, geometry.startT))
  const endT = Math.max(0, Math.min(1, geometry.endT))
  const startS = sourceMetric.totalLength * startT
  const endS = sourceMetric.totalLength * endT
  const directionSign = endS >= startS ? 1 : -1
  const travelLength = Math.abs(endS - startS)
  if (travelLength <= 1e-6) {
    return {
      ok: false,
      status: 'invalid-route',
      message: 'The road interval has zero length.',
      providerRevision: state.revision,
      providerNodeId: geometry.providerNodeId,
    }
  }

  const sampleCount = Math.max(2, Math.ceil(travelLength / Math.max(0.5, geometry.sampleSpacingM)) + 1)
  const points: THREE.Vector3[] = []
  const normals: THREE.Vector3[] = []
  const center = new THREE.Vector3()
  const before = new THREE.Vector3()
  const after = new THREE.Vector3()
  for (let index = 0; index < sampleCount; index += 1) {
    const alpha = index / (sampleCount - 1)
    const sourceS = startS + (endS - startS) * alpha
    samplePolylineAtS(centerline, sourceMetric, sourceS, center)
    samplePolylineAtS(centerline, sourceMetric, sourceS - 0.5, before)
    samplePolylineAtS(centerline, sourceMetric, sourceS + 0.5, after)
    const tangent = normalizeXZDirection(
      (after.x - before.x) * directionSign,
      (after.z - before.z) * directionSign,
    )
    center.x += -tangent.z * geometry.laneOffsetM
    center.z += tangent.x * geometry.laneOffsetM
    const surface = sampleProceduralLandscapeGuideRouteSurface(
      geometry.providerNodeId,
      center.x,
      center.z,
      Math.atan2(-tangent.z, tangent.x),
    )
    if (!surface) {
      return {
        ok: false,
        status: 'surface-gap',
        message: `The road has no surface at ${center.x.toFixed(2)}, ${center.z.toFixed(2)}.`,
        providerRevision: state.revision,
        providerNodeId: geometry.providerNodeId,
      }
    }
    appendUniquePoint(points, normals, surface.point, surface.normal)
  }
  const cumulativeLengths = buildCumulativeLengths(points)
  const totalLength = cumulativeLengths[cumulativeLengths.length - 1] ?? 0
  const metricData = buildPolylineMetricData(points, { closed: false, mode: '3d' })
  if (!metricData || totalLength <= 1e-6) {
    return {
      ok: false,
      status: 'invalid-route',
      message: 'The generated road could not be sampled.',
      providerRevision: state.revision,
      providerNodeId: geometry.providerNodeId,
    }
  }
  return {
    ok: true,
    providerRevision: state.revision,
    providerNodeId: geometry.providerNodeId,
    warnings: [],
    segment: {
      geometry,
      points,
      normals,
      cumulativeLengths,
      metricData,
      totalLength,
      travelMode,
      speedProfile,
    },
  }
}

function compilePathGeometry(
  geometry: GuidePathGeometry,
  travelMode: GuideRouteTravelMode,
  speedProfile: GuideRouteSpeedProfile,
): SegmentCompilationResult {
  if (geometry.anchors.length < 2) {
    return {
      ok: false,
      status: 'invalid-route',
      message: 'A path Guide Route needs at least two anchors.',
      providerRevision: 0,
      providerNodeId: geometry.surfaceProviderNodeId,
    }
  }
  if (geometry.surfaceProviderNodeId) {
    const state = getProceduralLandscapeGuideRouteSurfaceState(geometry.surfaceProviderNodeId)
    if (!state) {
      return {
        ok: false,
        status: 'provider-missing',
        message: `Surface provider ${geometry.surfaceProviderNodeId} is missing.`,
        providerRevision: 0,
        providerNodeId: geometry.surfaceProviderNodeId,
      }
    }
    if (state.status !== 'ready') {
      return {
        ok: false,
        status: state.status === 'error' ? 'provider-error' : 'provider-loading',
        message: state.message ?? 'Surface provider is not ready.',
        providerRevision: state.revision,
        providerNodeId: geometry.surfaceProviderNodeId,
      }
    }
  }

  const anchors = geometry.anchors.map((anchor) => new THREE.Vector3(anchor.x, anchor.y, anchor.z))
  const points: THREE.Vector3[] = []
  const normals: THREE.Vector3[] = []
  for (let segmentIndex = 0; segmentIndex + 1 < anchors.length; segmentIndex += 1) {
    const start = anchors[segmentIndex]!
    const end = anchors[segmentIndex + 1]!
    const planarLength = Math.hypot(end.x - start.x, end.z - start.z)
    const steps = Math.max(1, Math.ceil(planarLength / 2))
    for (let step = segmentIndex === 0 ? 0 : 1; step <= steps; step += 1) {
      const alpha = step / steps
      const point = new THREE.Vector3().lerpVectors(start, end, alpha)
      let normal = UP.clone()
      if (geometry.surfaceProviderNodeId && !geometry.preserveAuthoredY) {
        const direction = normalizeXZDirection(end.x - start.x, end.z - start.z)
        const surface = sampleProceduralLandscapeGuideRouteSurface(
          geometry.surfaceProviderNodeId,
          point.x,
          point.z,
          Math.atan2(-direction.z, direction.x),
        )
        if (!surface) {
          return {
            ok: false,
            status: 'surface-gap',
            message: `The path has no surface at ${point.x.toFixed(2)}, ${point.z.toFixed(2)}.`,
            providerRevision: 0,
            providerNodeId: geometry.surfaceProviderNodeId,
          }
        }
        point.copy(surface.point)
        normal = surface.normal
      }
      appendUniquePoint(points, normals, point, normal)
    }
  }
  const cumulativeLengths = buildCumulativeLengths(points)
  const totalLength = cumulativeLengths[cumulativeLengths.length - 1] ?? 0
  const metricData = buildPolylineMetricData(points, { closed: false, mode: '3d' })
  if (!metricData || totalLength <= 1e-6) {
    return {
      ok: false,
      status: 'invalid-route',
      message: 'The authored path is degenerate.',
      providerRevision: 0,
      providerNodeId: geometry.surfaceProviderNodeId,
    }
  }
  return {
    ok: true,
    providerRevision: 0,
    providerNodeId: geometry.surfaceProviderNodeId,
    warnings: [],
    segment: {
      geometry,
      points,
      normals,
      cumulativeLengths,
      metricData,
      totalLength,
      travelMode,
      speedProfile,
    },
  }
}

function buildCacheKey(
  routeNode: SceneNode,
  props: GuideRouteComponentProps,
  providerMatrix: THREE.Matrix4 | null,
  routeMatrix: THREE.Matrix4 | null,
  providerSourceSignature: string,
): string {
  const matrix = (value: THREE.Matrix4 | null) => value
    ? Array.from(value.elements, (entry) => Number(entry.toFixed(5))).join(',')
    : ''
  return JSON.stringify([
    routeNode.id,
    matrix(providerMatrix),
    matrix(routeMatrix),
    providerSourceSignature,
    props,
  ])
}

function cacheEvaluation(key: string, evaluation: EvaluatedGuideRoute): EvaluatedGuideRoute {
  routeEvaluationCache.set(key, evaluation)
  if (routeEvaluationCache.size > ROUTE_CACHE_LIMIT) {
    const oldestKey = routeEvaluationCache.keys().next().value
    if (typeof oldestKey === 'string') {
      routeEvaluationCache.delete(oldestKey)
    }
  }
  return evaluation
}

export function evaluateGuideRoute(params: EvaluateGuideRouteParams): EvaluatedGuideRoute {
  const { routeNode, providerObject, routeObject } = params
  const rawProps = routeNode.components?.guideRoute?.props as
    | Partial<GuideRouteComponentProps>
    | null
    | undefined
  const props = clampGuideRouteComponentProps(rawProps)
  const providerMatrix = providerObject?.matrixWorld ?? null
  routeObject?.updateMatrixWorld(true)
  const providerSourceSignature = JSON.stringify(props.geometry.kind === 'road'
    ? [
        props.geometry.providerNodeId,
        getProceduralLandscapeGuideRouteSurfaceState(props.geometry.providerNodeId)?.revision ?? 0,
        getProceduralLandscapeRoadCenterlineLocal(props.geometry.providerNodeId)?.pointsXZ ?? [],
      ]
    : [
        props.geometry.surfaceProviderNodeId,
        props.geometry.surfaceProviderNodeId
          ? getProceduralLandscapeGuideRouteSurfaceState(props.geometry.surfaceProviderNodeId)?.revision ?? 0
          : 0,
      ])
  const cacheKey = buildCacheKey(
    routeNode,
    props,
    providerMatrix,
    routeObject?.matrixWorld ?? null,
    providerSourceSignature,
  )
  const cached = routeEvaluationCache.get(cacheKey)
  if (cached) {
    return cached
  }

  const result = props.geometry.kind === 'road'
    ? compileRoadGeometry(
        props.geometry,
        props.travelMode,
        props.speedProfile,
        providerObject,
      )
    : compilePathGeometry(props.geometry, props.travelMode, props.speedProfile)
  if (!result.ok) {
    return cacheEvaluation(cacheKey, emptyEvaluation(
      routeNode,
      result.status,
      result.message,
      result.providerNodeId,
      result.providerRevision,
    ))
  }
  const segment = result.segment
  const projectionMetric = buildPolylineMetricData(segment.points, {
    closed: false,
    mode: 'xz',
  })
  const stops: CompiledGuideStop[] = []
  if (projectionMetric) {
    for (const stop of props.stops) {
      const projection = projectPointToPolyline(
        segment.points,
        projectionMetric,
        new THREE.Vector3(stop.anchor.x, stop.anchor.y, stop.anchor.z),
        new THREE.Vector3(),
      )
      const projectionDistance = Math.sqrt(Math.max(0, projection.distanceSq))
      const segmentStart = segment.cumulativeLengths[projection.segmentIndex] ?? 0
      const segmentEnd = segment.cumulativeLengths[projection.segmentIndex + 1] ?? segmentStart
      const routeDistance = Math.max(
        0,
        Math.min(
          segment.totalLength,
          segmentStart + (segmentEnd - segmentStart) * projection.t,
        ),
      )
      stops.push({
        routeNodeId: routeNode.id,
        definition: stop,
        routeDistance,
        projectedPoint: projection.closestPoint.clone(),
        projectionDistance,
      })
      if (projectionDistance > 1000) {
        result.warnings.push(`Stop ${stop.id} is ${projectionDistance.toFixed(0)}m from its Guide Route.`)
      }
    }
  }
  stops.sort((a, b) => (
    a.routeDistance - b.routeDistance
    || props.stops.findIndex((entry) => entry.id === a.definition.id)
      - props.stops.findIndex((entry) => entry.id === b.definition.id)
  ))

  const evaluation: EvaluatedGuideRoute = {
    status: 'ready',
    message: null,
    routeNodeId: routeNode.id,
    providerNodeId: result.providerNodeId,
    revision: result.providerRevision,
    loop: props.loop,
    travelMode: segment.travelMode,
    speedProfile: segment.speedProfile,
    points: segment.points,
    normals: segment.normals,
    cumulativeLengths: segment.cumulativeLengths,
    totalLength: segment.totalLength,
    segment,
    stops,
    warnings: result.warnings,
  }
  return cacheEvaluation(cacheKey, evaluation)
}

export function sampleEvaluatedGuideRouteAtDistance(
  route: EvaluatedGuideRoute,
  distanceM: number,
): {
  point: THREE.Vector3
  normal: THREE.Vector3
} | null {
  if (route.status !== 'ready' || route.points.length === 0) {
    return null
  }
  const target = Math.max(0, Math.min(route.totalLength, distanceM))
  let low = 0
  let high = route.cumulativeLengths.length - 1
  while (low < high) {
    const middle = Math.floor((low + high) * 0.5)
    if ((route.cumulativeLengths[middle] ?? 0) < target) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  const endIndex = Math.max(1, low)
  const startIndex = Math.max(0, endIndex - 1)
  const startLength = route.cumulativeLengths[startIndex] ?? 0
  const endLength = route.cumulativeLengths[endIndex] ?? startLength
  const span = endLength - startLength
  const alpha = span > 1e-8 ? (target - startLength) / span : 0
  const point = route.points[startIndex]!.clone().lerp(route.points[endIndex]!, alpha)
  const normal = route.normals[startIndex]!.clone().lerp(route.normals[endIndex]!, alpha).normalize()
  return { point, normal }
}

export function clearGuideRouteEvaluationCache(): void {
  routeEvaluationCache.clear()
}
