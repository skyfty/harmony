import {
  Euler,
  Matrix4,
  Quaternion,
  Vector3,
  type Matrix4 as Matrix4Type,
} from 'three'

import type { RegionVertex2D, SceneNode } from './core'
import {
  CAMERA_ZONE_COMPONENT_TYPE,
  clampCameraZoneComponentProps,
  type CameraZoneComponentProps,
} from './components/definitions/cameraZoneComponent'
import { isPointInsideRegionXZ } from './regionUtils'

export const CAMERA_ZONE_FAST_FOLLOW_MULTIPLIER = 2.5

export type CameraZoneCandidate = {
  nodeId: string
  originY: number
  polygon: RegionVertex2D[]
  props: CameraZoneComponentProps
}

function composeNodeMatrix(node: SceneNode): Matrix4Type {
  return new Matrix4().compose(
    new Vector3(node.position.x, node.position.y, node.position.z),
    new Quaternion().setFromEuler(new Euler(
      Number(node.rotation?.x) || 0,
      Number(node.rotation?.y) || 0,
      Number(node.rotation?.z) || 0,
    )),
    new Vector3(node.scale.x || 1, node.scale.y || 1, node.scale.z || 1),
  )
}

export function collectCameraZoneCandidates(
  nodes: readonly SceneNode[] | null | undefined,
): CameraZoneCandidate[] {
  if (!nodes?.length) {
    return []
  }
  const candidates: CameraZoneCandidate[] = []
  const point = new Vector3()
  const visit = (items: readonly SceneNode[], parentMatrix: Matrix4Type): void => {
    for (const node of items) {
      const worldMatrix = parentMatrix.clone().multiply(composeNodeMatrix(node))
      const component = node.components?.[CAMERA_ZONE_COMPONENT_TYPE]
      const vertices = node.dynamicMesh?.type === 'Region'
        && Array.isArray(node.dynamicMesh.vertices)
        ? node.dynamicMesh.vertices
        : null
      if (component && component.enabled !== false && vertices && vertices.length >= 3) {
        const polygon: RegionVertex2D[] = []
        for (const vertex of vertices) {
          if (
            !Array.isArray(vertex)
            || !Number.isFinite(Number(vertex[0]))
            || !Number.isFinite(Number(vertex[1]))
          ) {
            continue
          }
          point.set(Number(vertex[0]), 0, Number(vertex[1])).applyMatrix4(worldMatrix)
          polygon.push([point.x, point.z])
        }
        if (polygon.length >= 3) {
          point.set(0, 0, 0).applyMatrix4(worldMatrix)
          candidates.push({
            nodeId: node.id,
            originY: point.y,
            polygon,
            props: clampCameraZoneComponentProps(component.props),
          })
        }
      }
      if (node.children?.length) {
        visit(node.children, worldMatrix)
      }
    }
  }
  visit(nodes, new Matrix4())
  return candidates.sort((left, right) => (
    right.props.priority - left.props.priority || left.nodeId.localeCompare(right.nodeId)
  ))
}

function distanceToPolygonBoundary(
  point: RegionVertex2D,
  polygon: readonly RegionVertex2D[],
): number {
  let minimumSquared = Number.POSITIVE_INFINITY
  for (let index = 0; index < polygon.length; index += 1) {
    const start = polygon[index]
    const end = polygon[(index + 1) % polygon.length]
    if (!start || !end) continue
    const edgeX = end[0] - start[0]
    const edgeZ = end[1] - start[1]
    const lengthSquared = edgeX * edgeX + edgeZ * edgeZ
    const projection = lengthSquared > 1e-12
      ? Math.min(1, Math.max(
        0,
        ((point[0] - start[0]) * edgeX + (point[1] - start[1]) * edgeZ) / lengthSquared,
      ))
      : 0
    const closestX = start[0] + edgeX * projection
    const closestZ = start[1] + edgeZ * projection
    minimumSquared = Math.min(
      minimumSquared,
      (point[0] - closestX) ** 2 + (point[1] - closestZ) ** 2,
    )
  }
  return Number.isFinite(minimumSquared) ? Math.sqrt(minimumSquared) : 0
}

function candidateContains(
  candidate: CameraZoneCandidate,
  position: Vector3,
  previous: boolean,
): boolean {
  const padding = previous ? candidate.props.exitPadding : candidate.props.enterPadding
  const inside = isPointInsideRegionXZ(
    { x: position.x, z: position.z },
    candidate.polygon,
  )
  const boundaryDistance = distanceToPolygonBoundary(
    [position.x, position.z],
    candidate.polygon,
  )
  if (previous ? !inside && boundaryDistance > padding : !inside || boundaryDistance < padding) {
    return false
  }
  const localY = position.y - candidate.originY
  return previous
    ? localY >= candidate.props.verticalMinOffset - padding
      && localY <= candidate.props.verticalMaxOffset + padding
    : localY >= candidate.props.verticalMinOffset + padding
      && localY <= candidate.props.verticalMaxOffset - padding
}

export function applyCameraZoneFastFollow<T extends {
  headingLerpSpeed?: number
  targetLerpSpeed?: number
}>(tuning: T, enabled: boolean): T {
  if (!enabled) {
    return tuning
  }
  return {
    ...tuning,
    headingLerpSpeed: (tuning.headingLerpSpeed ?? 0) * CAMERA_ZONE_FAST_FOLLOW_MULTIPLIER,
    targetLerpSpeed: (tuning.targetLerpSpeed ?? 0) * CAMERA_ZONE_FAST_FOLLOW_MULTIPLIER,
  }
}

export class CameraZoneRuntime {
  private nodesRef: readonly SceneNode[] | null = null
  private candidates: CameraZoneCandidate[] = []
  private activeNodeId: string | null = null

  reset(): void {
    this.nodesRef = null
    this.candidates = []
    this.activeNodeId = null
  }

  resolve(
    nodes: readonly SceneNode[] | null | undefined,
    position: Vector3,
  ): CameraZoneCandidate | null {
    if (this.nodesRef !== nodes) {
      this.nodesRef = nodes ?? null
      this.candidates = collectCameraZoneCandidates(nodes)
    }
    const active = this.candidates.find((candidate) => (
      candidateContains(candidate, position, candidate.nodeId === this.activeNodeId)
    )) ?? null
    this.activeNodeId = active?.nodeId ?? null
    return active
  }
}
