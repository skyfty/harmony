import * as THREE from 'three'
import type { GuideRouteTourTargetOptions } from './guideRouteTourTarget'

export interface AutoTourRuntimeLike {
  startTour(nodeId: string, target?: GuideRouteTourTargetOptions): void
  stopTour(nodeId: string): void
}

export function resolveVehicleOrObjectWorldPosition(options: {
  nodeId: string | null | undefined
  nodeObjectMap: Map<string, THREE.Object3D>
  target: THREE.Vector3
}): boolean {
  const { nodeId, nodeObjectMap, target } = options
  if (!nodeId) {
    return false
  }
  const followObject = nodeObjectMap.get(nodeId) ?? null
  if (!followObject) {
    return false
  }
  followObject.getWorldPosition(target)
  return true
}

/**
 * Start an auto-tour and invoke `onFollow` so callers can set up follow state.
 */
export function startTourAndFollow(
  runtime: AutoTourRuntimeLike,
  nodeId: string,
  onFollow?: (nodeId: string) => void,
  target?: GuideRouteTourTargetOptions,
): void {
  try {
    runtime.startTour(nodeId, target)
  } catch {
    // ignore runtime errors here; callers may still want to attempt follow-side effects
  }
  try {
    onFollow?.(nodeId)
  } catch {
    // swallow
  }
}

/**
 * Stop an auto-tour and invoke `onUnfollow` so callers can tear down follow state.
 */
export function stopTourAndUnfollow(
  runtime: AutoTourRuntimeLike,
  nodeId: string,
  onUnfollow?: (nodeId: string) => void,
): void {
  try {
    runtime.stopTour(nodeId)
  } catch {
    // ignore
  }
  try {
    onUnfollow?.(nodeId)
  } catch {
    // ignore
  }
}
