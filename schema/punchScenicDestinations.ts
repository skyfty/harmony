import type { SceneNode } from './core'
import {
  SIGNBOARD_COMPONENT_TYPE,
  type SignboardComponentProps,
} from './components/definitions/signboardComponent'

export type PunchScenicDestination = {
  punchNodeId: string
  name: string
  imageAssetId: string | null
}

export type GuideRouteNavigationStop = {
  routeNodeId: string
  legId: string
  stopId: string
  travelMode: 'character' | 'vehicle' | 'both'
  position: { x: number; y: number; z: number }
}

function isPunchTargetNode(node: SceneNode): boolean {
  const component = (node.components as Record<string, unknown> | undefined)?.behavior as {
    enabled?: boolean
    props?: { behaviors?: Array<{ script?: { type?: unknown } | null }> | null } | null
  } | undefined
  return Boolean(
    component
    && component.enabled !== false
    && component.props?.behaviors?.some((behavior) => behavior?.script?.type === 'punch'),
  )
}

/**
 * Punch nodes own scenic-guide membership. Signboard only supplies presentation
 * metadata, so an unconfigured Signboard never removes a Punch destination.
 */
export function collectPunchScenicDestinations(
  nodes: Iterable<SceneNode>,
  runtimePunchNodeIds?: Iterable<string>,
): PunchScenicDestination[] {
  const runtimeIds = runtimePunchNodeIds
    ? new Set(Array.from(runtimePunchNodeIds).filter((id): id is string => typeof id === 'string' && Boolean(id.trim())))
    : null
  const destinations: PunchScenicDestination[] = []
  const seen = new Set<string>()
  for (const node of nodes) {
    const nodeId = typeof node?.id === 'string' ? node.id.trim() : ''
    if (!nodeId || seen.has(nodeId)) {
      continue
    }
    const member = runtimeIds ? runtimeIds.has(nodeId) || isPunchTargetNode(node) : isPunchTargetNode(node)
    if (!member) {
      continue
    }
    seen.add(nodeId)
    const component = (node.components as Record<string, unknown> | undefined)?.[SIGNBOARD_COMPONENT_TYPE] as {
      enabled?: boolean
      props?: Partial<SignboardComponentProps> | null
    } | undefined
    const signboard = component && component.enabled !== false ? component.props : null
    const signboardLabel = typeof signboard?.label === 'string' ? signboard.label.trim() : ''
    const nodeName = typeof node.name === 'string' ? node.name.trim() : ''
    const imageAssetId = typeof signboard?.scenicImageAssetId === 'string'
      ? signboard.scenicImageAssetId.trim() || null
      : null
    destinations.push({
      punchNodeId: nodeId,
      name: signboardLabel || nodeName || nodeId,
      imageAssetId,
    })
  }
  return destinations
}

/**
 * Selects the closest actual Stop in full 3D space. Candidate order is the
 * deterministic tie-breaker: route scene order first, then authored Stop order.
 */
export function resolveNearestGuideRouteNavigationStop(
  stops: readonly GuideRouteNavigationStop[],
  position: { x: number; y: number; z: number },
): GuideRouteNavigationStop | null {
  if (
    !Number.isFinite(position.x)
    || !Number.isFinite(position.y)
    || !Number.isFinite(position.z)
  ) {
    return null
  }
  let best: GuideRouteNavigationStop | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const stop of stops) {
    const dx = stop.position.x - position.x
    const dy = stop.position.y - position.y
    const dz = stop.position.z - position.z
    const distance = Math.hypot(dx, dy, dz)
    if (!Number.isFinite(distance) || distance >= bestDistance - 1e-9) {
      continue
    }
    best = stop
    bestDistance = distance
  }
  return best
}
