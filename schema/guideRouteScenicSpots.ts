import type { SceneNode } from './core'
import {
  clampGuideRouteComponentProps,
  type GuideRouteComponentProps,
  type GuideRouteTravelMode,
} from './components/definitions/guideRouteComponent'

export type GuideRoutePunchTarget = {
  nodeId: string
  nodeName: string
}

export type GuideRouteScenicSpot = {
  punchNodeId: string
  punchNodeName: string
  routeNodeId: string
  routeName: string
  stopId: string
  stopName: string
  thumbnailAssetId: string | null
  travelMode: GuideRouteTravelMode
  legId: string
}

export type GuideRouteScenicSpotIssueCode =
  | 'missing-punch-node'
  | 'missing-punch-capability'
  | 'duplicate-punch-association'

export type GuideRouteScenicSpotIssue = {
  code: GuideRouteScenicSpotIssueCode
  routeNodeId: string
  routeName: string
  stopId: string
  stopName: string
  punchNodeId: string
}

export type GuideRouteScenicSpotCatalog = {
  spots: GuideRouteScenicSpot[]
  issues: GuideRouteScenicSpotIssue[]
}

type BehaviorPropsView = {
  behaviors?: Array<{ script?: { type?: unknown } | null }> | null
}

export function isGuideRoutePunchTargetNode(node: SceneNode | null | undefined): boolean {
  if (!node) {
    return false
  }
  const component = (node.components as Record<string, unknown> | undefined)?.behavior as {
    enabled?: boolean
    props?: BehaviorPropsView | null
  } | undefined
  if (!component || component.enabled === false) {
    return false
  }
  return Array.isArray(component.props?.behaviors)
    && component.props.behaviors.some((behavior) => behavior?.script?.type === 'punch')
}

function resolveNodeName(node: SceneNode): string {
  return typeof node.name === 'string' && node.name.trim() ? node.name.trim() : node.id
}

/**
 * Lists nodes that can directly complete a punch from their behavior scripts.
 * Keep this rule aligned with the editor scene export and viewer runtime.
 */
export function collectGuideRoutePunchTargets(
  nodes: Iterable<SceneNode>,
): GuideRoutePunchTarget[] {
  const targets: GuideRoutePunchTarget[] = []
  for (const node of nodes) {
    if (node?.id && isGuideRoutePunchTargetNode(node)) {
      targets.push({ nodeId: node.id, nodeName: resolveNodeName(node) })
    }
  }
  return targets
}

export type GuideRoutePunchAssignment = {
  punchNodeId: string
  routeNodeId: string
  stopId: string
}

/** Lists explicit punch claims, including invalid and duplicate claims, for authoring. */
export function collectGuideRoutePunchAssignments(
  nodes: Iterable<SceneNode>,
): GuideRoutePunchAssignment[] {
  const assignments: GuideRoutePunchAssignment[] = []
  for (const node of nodes) {
    if (node?.dynamicMesh?.type !== 'GuideRoute') {
      continue
    }
    const component = (node.components as Record<string, unknown> | undefined)?.guideRoute as {
      enabled?: boolean
      props?: unknown
    } | undefined
    if (!component || component.enabled === false) {
      continue
    }
    const props = clampGuideRouteComponentProps(
      component.props as Partial<GuideRouteComponentProps> | null | undefined,
    )
    for (const stop of props.stops) {
      const punchNodeId = stop.punchNodeId?.trim()
      if (punchNodeId) {
        assignments.push({
          punchNodeId,
          routeNodeId: node.id,
          stopId: stop.id,
        })
      }
    }
  }
  return assignments
}

/**
 * Resolves the authoritative heart catalog. Unlinked punches are ordinary
 * check-in points, while only uniquely linked, enabled guide stops represent
 * scenic spots in the viewer.
 */
export function collectGuideRouteScenicSpots(
  nodes: Iterable<SceneNode>,
  runtimePunchNodeIds?: Iterable<string>,
): GuideRouteScenicSpotCatalog {
  const nodeList = Array.from(nodes)
  const nodesById = new Map(nodeList.map((node) => [node.id, node]))
  const punchTargetsById = new Map(
    collectGuideRoutePunchTargets(nodeList).map((target) => [target.nodeId, target]),
  )
  const runtimeTargets = runtimePunchNodeIds
    ? new Set(Array.from(runtimePunchNodeIds).filter((nodeId) => typeof nodeId === 'string' && nodeId))
    : null
  const candidates: GuideRouteScenicSpot[] = []
  const issues: GuideRouteScenicSpotIssue[] = []

  for (const node of nodeList) {
    if (node?.dynamicMesh?.type !== 'GuideRoute') {
      continue
    }
    const component = (node.components as Record<string, unknown> | undefined)?.guideRoute as {
      enabled?: boolean
      props?: unknown
    } | undefined
    if (!component || component.enabled === false) {
      continue
    }
    const props = clampGuideRouteComponentProps(
      component.props as Partial<GuideRouteComponentProps> | null | undefined,
    )
    const routeName = resolveNodeName(node)
    for (const stop of props.stops) {
      const punchNodeId = stop.punchNodeId?.trim()
      if (!punchNodeId) {
        continue
      }
      const base = {
        routeNodeId: node.id,
        routeName,
        stopId: stop.id,
        stopName: stop.name.trim() || stop.id,
        punchNodeId,
      }
      const punchNode = nodesById.get(punchNodeId)
      if (!punchNode) {
        issues.push({ ...base, code: 'missing-punch-node' })
        continue
      }
      const target = punchTargetsById.get(punchNodeId)
      if (runtimeTargets ? !runtimeTargets.has(punchNodeId) : !target) {
        issues.push({ ...base, code: 'missing-punch-capability' })
        continue
      }
      const leg = props.legs.find((entry) => entry.id === stop.legId)
      if (!leg) {
        continue
      }
      candidates.push({
        ...base,
        punchNodeName: target?.nodeName ?? resolveNodeName(punchNode),
        thumbnailAssetId: stop.thumbnailAssetId?.trim() || null,
        travelMode: leg.travelMode,
        legId: leg.id,
      })
    }
  }

  const claimsByPunch = new Map<string, number>()
  for (const spot of candidates) {
    claimsByPunch.set(spot.punchNodeId, (claimsByPunch.get(spot.punchNodeId) ?? 0) + 1)
  }

  const spots: GuideRouteScenicSpot[] = []
  for (const spot of candidates) {
    if ((claimsByPunch.get(spot.punchNodeId) ?? 0) === 1) {
      spots.push(spot)
      continue
    }
    issues.push({
      code: 'duplicate-punch-association',
      routeNodeId: spot.routeNodeId,
      routeName: spot.routeName,
      stopId: spot.stopId,
      stopName: spot.stopName,
      punchNodeId: spot.punchNodeId,
    })
  }

  return { spots, issues }
}
