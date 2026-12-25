import {
  clampGuideRouteComponentProps,
  type GuideRouteComponentProps,
} from '@schema/components'
import type { Vector3Like } from '@schema/core'

export type GuideRouteEndpointKind = 'start' | 'end'

export type GuideRoutePathHandle = {
  key: string
  vertexIndex: number
  anchorId: string
  anchor: Vector3Like
  endpoint: GuideRouteEndpointKind | null
  locked: boolean
  lockReason: 'branch-origin' | null
}

/**
 * Resolve logical path anchors rather than sampled display vertices. A handle
 * stays locked only where the path is attached to a road or its parent branch.
 */
export function resolveGuideRoutePathHandles(
  props: Partial<GuideRouteComponentProps> | null | undefined,
): GuideRoutePathHandle[] {
  const normalized = clampGuideRouteComponentProps(props)
  if (normalized.geometry.kind !== 'path') {
    return []
  }
  const geometry = normalized.geometry
  const handles: GuideRoutePathHandle[] = []
  geometry.anchors.forEach((anchor, anchorIndex) => {
    const anchorId = anchor.id?.trim() || `anchor-${anchorIndex + 1}`
    const isStart = anchorIndex === 0
    const isEnd = anchorIndex === geometry.anchors.length - 1
    const branchLocked = isStart && normalized.branchOrigin !== null
    handles.push({
      key: anchorId,
      vertexIndex: anchorIndex,
      anchorId,
      anchor: { x: anchor.x, y: anchor.y, z: anchor.z },
      endpoint: isStart ? 'start' : isEnd ? 'end' : null,
      locked: branchLocked,
      lockReason: branchLocked ? 'branch-origin' : null,
    })
  })

  return handles
}

export function findGuideRoutePathHandle(
  props: Partial<GuideRouteComponentProps> | null | undefined,
  anchorId: string,
): GuideRoutePathHandle | null {
  return resolveGuideRoutePathHandles(props).find((handle) => (
    handle.anchorId === anchorId
  )) ?? null
}

export function resolveGuideRouteEndpointHandle(
  props: Partial<GuideRouteComponentProps> | null | undefined,
  endpoint: GuideRouteEndpointKind,
): GuideRoutePathHandle | null {
  return resolveGuideRoutePathHandles(props).find((handle) => handle.endpoint === endpoint) ?? null
}
