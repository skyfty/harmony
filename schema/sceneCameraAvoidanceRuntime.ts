import * as THREE from 'three'
import type { SceneNode } from './core'
import {
  clampCameraAvoidanceComponentProps,
  resolveCameraAvoidanceComponent,
} from './components/definitions/cameraAvoidanceComponent'
import {
  CameraAvoidanceConstraint,
  type CameraObstacleHit,
  type CameraObstacleQueryParams,
} from './followCameraAvoidance'
import type { CameraFollowPoseConstraint } from './followCameraController'

export type SceneCameraAvoidanceRuntimeDeps = {
  resolveNodeById: (nodeId: string) => SceneNode | null | undefined
  resolveNodeIdFromIntersection: (intersection: THREE.Intersection) => string | null
  getBlockerRoots: () => readonly THREE.Object3D[]
}

export type SceneCameraAvoidanceRuntimeOptions = Record<string, never>
const MESH_QUERY_CACHE_MAX_AGE_MS = 33
const MESH_QUERY_CACHE_CELL_SIZE = 0.1
const MESH_QUERY_CACHE_MAX_ENTRIES = 96

function readNowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

export class SceneCameraAvoidanceRuntime {
  private readonly deps: SceneCameraAvoidanceRuntimeDeps
  private readonly constraintsByNodeId = new Map<string, CameraAvoidanceConstraint>()
  private readonly propsSignatureByNodeId = new Map<string, string>()
  private readonly raycaster = new THREE.Raycaster()
  private readonly rayDirection = new THREE.Vector3()
  private readonly rayOffsetA = new THREE.Vector3()
  private readonly rayOffsetB = new THREE.Vector3()
  private readonly rayStart = new THREE.Vector3()
  private readonly meshQueryCache = new Map<string, {
    receivedAtMs: number
    hit: CameraObstacleHit | null
  }>()

  constructor(deps: SceneCameraAvoidanceRuntimeDeps) {
    this.deps = deps
  }

  createPoseConstraint(
    nodeId: string | null | undefined,
    bindingNodeId: string | null = null,
  ): CameraFollowPoseConstraint | undefined {
    if (!nodeId) {
      return undefined
    }
    const component = resolveCameraAvoidanceComponent(this.deps.resolveNodeById(nodeId))
    if (!component || component.enabled === false) {
      this.resetNode(nodeId)
      return undefined
    }
    const props = clampCameraAvoidanceComponentProps(component.props ?? null)
    const propsSignature = JSON.stringify(props)
    let constraint = this.constraintsByNodeId.get(nodeId)
    if (!constraint || this.propsSignatureByNodeId.get(nodeId) !== propsSignature) {
      constraint?.reset()
      constraint = new CameraAvoidanceConstraint()
      this.constraintsByNodeId.set(nodeId, constraint)
      this.propsSignatureByNodeId.set(nodeId, propsSignature)
    }
    const ignoreNodeIds = this.collectIgnoreNodeIds(nodeId, bindingNodeId)
    const activeConstraint = constraint
    return (params) => {
      activeConstraint.apply({
        ...params,
        props,
        query: (query) => this.query(query),
        ignoreNodeIds,
      })
    }
  }

  query(params: CameraObstacleQueryParams): CameraObstacleHit | null {
    return this.queryMeshObstacleCached(params)
  }

  resetNode(nodeId: string | null | undefined): void {
    if (!nodeId) {
      return
    }
    this.constraintsByNodeId.get(nodeId)?.reset()
    this.constraintsByNodeId.delete(nodeId)
    this.propsSignatureByNodeId.delete(nodeId)
  }

  reset(): void {
    this.constraintsByNodeId.forEach((constraint) => constraint.reset())
    this.constraintsByNodeId.clear()
    this.propsSignatureByNodeId.clear()
    this.meshQueryCache.clear()
  }

  private collectIgnoreNodeIds(nodeId: string, bindingNodeId: string | null): string[] {
    const result = new Set<string>([nodeId])
    if (bindingNodeId) {
      result.add(bindingNodeId)
    }
    const stack = [nodeId]
    while (stack.length) {
      const currentId = stack.pop()
      const node = currentId ? this.deps.resolveNodeById(currentId) : null
      if (!node) {
        continue
      }
      const children = Array.isArray(node.children) ? node.children : []
      for (const child of children) {
        if (!child?.id || result.has(child.id)) {
          continue
        }
        result.add(child.id)
        stack.push(child.id)
      }
    }
    return Array.from(result)
  }

  private isObjectVisible(object: THREE.Object3D | null | undefined): boolean {
    let current = object ?? null
    while (current) {
      if (current.visible === false) {
        return false
      }
      current = current.parent
    }
    return true
  }

  private isOccluder(intersection: THREE.Intersection): boolean {
    const object = intersection.object as THREE.Mesh
    if (object?.isMesh !== true || !this.isObjectVisible(object)) {
      return false
    }
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    return materials.some((material) => {
      if (!material || material.colorWrite === false || material.depthWrite === false) {
        return false
      }
      return material.transparent !== true || material.opacity >= 0.5
    })
  }

  private isIntersectionIgnored(
    intersection: THREE.Intersection,
    ignoreNodeIds: ReadonlySet<string>,
  ): boolean {
    const mappedNodeId = this.deps.resolveNodeIdFromIntersection(intersection)
    if (mappedNodeId && ignoreNodeIds.has(mappedNodeId)) {
      return true
    }
    let current: THREE.Object3D | null | undefined = intersection.object
    while (current) {
      const nodeId = typeof current.userData?.nodeId === 'string'
        ? current.userData.nodeId
        : null
      if (nodeId && ignoreNodeIds.has(nodeId)) {
        return true
      }
      current = current.parent
    }
    return false
  }

  private meshQueryCacheKey(params: CameraObstacleQueryParams): string {
    const cell = MESH_QUERY_CACHE_CELL_SIZE
    const quantize = (value: number) => Math.round(value / cell)
    return [
      quantize(params.from.x),
      quantize(params.from.y),
      quantize(params.from.z),
      quantize(params.to.x),
      quantize(params.to.y),
      quantize(params.to.z),
      Math.round(params.radius * 100),
      params.ignoreNodeIds.join(','),
    ].join('|')
  }

  private queryMeshObstacleCached(params: CameraObstacleQueryParams): CameraObstacleHit | null {
    const key = this.meshQueryCacheKey(params)
    const cached = this.meshQueryCache.get(key)
    const nowMs = readNowMs()
    if (cached && nowMs - cached.receivedAtMs <= MESH_QUERY_CACHE_MAX_AGE_MS) {
      return cached.hit
    }
    const hit = this.queryMeshObstacle(params)
    if (this.meshQueryCache.size >= MESH_QUERY_CACHE_MAX_ENTRIES) {
      this.meshQueryCache.clear()
    }
    this.meshQueryCache.set(key, {
      receivedAtMs: nowMs,
      hit,
    })
    return hit
  }

  private queryMeshObstacle(params: CameraObstacleQueryParams): CameraObstacleHit | null {
    const roots = Array.from(this.deps.getBlockerRoots())
    if (!roots.length) {
      return null
    }

    this.rayDirection.copy(params.to).sub(params.from)
    const length = this.rayDirection.length()
    if (!(length > 1e-5)) {
      return null
    }
    this.rayDirection.multiplyScalar(1 / length)
    if (
      Math.abs(this.rayDirection.x) <= Math.abs(this.rayDirection.y)
      && Math.abs(this.rayDirection.x) <= Math.abs(this.rayDirection.z)
    ) {
      this.rayOffsetA.set(1, 0, 0)
    } else if (Math.abs(this.rayDirection.y) <= Math.abs(this.rayDirection.z)) {
      this.rayOffsetA.set(0, 1, 0)
    } else {
      this.rayOffsetA.set(0, 0, 1)
    }
    this.rayOffsetB.crossVectors(this.rayDirection, this.rayOffsetA).normalize()
    this.rayOffsetA.crossVectors(this.rayOffsetB, this.rayDirection).normalize()

    const radius = Math.max(0.01, params.radius)
    const ignoreNodeIds = new Set(params.ignoreNodeIds)
    const offsets: Array<{ vector: THREE.Vector3; subtractRadius: boolean }> = [
      { vector: new THREE.Vector3(), subtractRadius: true },
      { vector: this.rayOffsetA.clone().multiplyScalar(radius), subtractRadius: false },
      { vector: this.rayOffsetA.clone().multiplyScalar(-radius), subtractRadius: false },
      { vector: this.rayOffsetB.clone().multiplyScalar(radius), subtractRadius: false },
      { vector: this.rayOffsetB.clone().multiplyScalar(-radius), subtractRadius: false },
    ]

    const raycaster = this.raycaster as THREE.Raycaster & { firstHitOnly?: boolean }
    const previousFirstHitOnly = raycaster.firstHitOnly
    raycaster.firstHitOnly = true
    let best: CameraObstacleHit | null = null
    try {
      for (const offset of offsets) {
        this.rayStart.copy(params.from).add(offset.vector)
        raycaster.set(this.rayStart, this.rayDirection)
        raycaster.near = 0
        raycaster.far = length + radius
        const intersections = raycaster.intersectObjects(roots, true)
        for (const intersection of intersections) {
          if (
            !this.isOccluder(intersection)
            || this.isIntersectionIgnored(intersection, ignoreNodeIds)
          ) {
            continue
          }
          const travel = Math.max(
            0,
            intersection.distance - (offset.subtractRadius ? radius : 0),
          )
          if (best && travel >= best.distance) {
            continue
          }
          const normal = intersection.face?.normal
            ? intersection.face.normal.clone()
              .transformDirection(intersection.object.matrixWorld)
              .normalize()
            : new THREE.Vector3(0, 1, 0)
          best = {
            distance: Math.min(length, travel),
            point: intersection.point.clone(),
            normal,
            nodeId: this.deps.resolveNodeIdFromIntersection(intersection),
            source: 'mesh',
          }
          break
        }
      }
    } finally {
      raycaster.firstHitOnly = previousFirstHitOnly
    }
    return best
  }

}
