import * as THREE from 'three'
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh'

import type { CameraFollowPoseConstraint } from './followCameraController'
import type { SceneJsonExportDocument, SceneNode } from './core'
import { CAMERA_BLOCKER_COMPONENT_TYPE } from './components/definitions/cameraBlockerComponent'

export const SUMMER_AFTERNOON_CAMERA_FRAME_RATE = 60
export const SUMMER_AFTERNOON_CAMERA_TARGET_DISTANCE = 5.75
export const SUMMER_AFTERNOON_CAMERA_TARGET_HEIGHT = 1
export const SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_LIFT = 1.1
export const SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_FORWARD = 0.5
export const SUMMER_AFTERNOON_CAMERA_DISTANCE_LERP_PER_FRAME = 0.05
export const SUMMER_AFTERNOON_CAMERA_OBSTACLE_DISTANCE_RATIO = 0.9
export const SUMMER_AFTERNOON_CAMERA_MIN_COLLIDER_SCALE = 1.25
export const SUMMER_AFTERNOON_CAMERA_ROTATION_LERP_PER_FRAME = 0.03
export const SUMMER_AFTERNOON_CAMERA_INACTIVE_ROTATION_MULTIPLIER = 0.025
export const SUMMER_AFTERNOON_CAMERA_PAN_LERP_PER_FRAME = 0.15
export const SUMMER_AFTERNOON_CAMERA_PAN_LERP_MOBILE_PER_FRAME = 0.175

export const SUMMER_AFTERNOON_CAMERA_ROTATION_RATE_PER_SECOND = -Math.log(
  1 - SUMMER_AFTERNOON_CAMERA_ROTATION_LERP_PER_FRAME,
) * SUMMER_AFTERNOON_CAMERA_FRAME_RATE
export const SUMMER_AFTERNOON_CAMERA_INACTIVE_ROTATION_RATE_PER_SECOND =
  SUMMER_AFTERNOON_CAMERA_ROTATION_RATE_PER_SECOND
  * SUMMER_AFTERNOON_CAMERA_INACTIVE_ROTATION_MULTIPLIER
export const SUMMER_AFTERNOON_CAMERA_TARGET_LERP_RATE_PER_SECOND = -Math.log(
  1 - SUMMER_AFTERNOON_CAMERA_PAN_LERP_PER_FRAME,
) * SUMMER_AFTERNOON_CAMERA_FRAME_RATE
export const SUMMER_AFTERNOON_CAMERA_TARGET_LERP_MOBILE_RATE_PER_SECOND = -Math.log(
  1 - SUMMER_AFTERNOON_CAMERA_PAN_LERP_MOBILE_PER_FRAME,
) * SUMMER_AFTERNOON_CAMERA_FRAME_RATE

/**
 * Summer Afternoon scales the camera chase rate by the character-to-camera
 * alignment. The chase is full speed when the character turns away and stops
 * when the character faces the camera, preventing a held backward push from
 * swinging the camera around and flipping the input frame.
 */
export function resolveSummerAfternoonCameraChaseHeadingRate(
  cameraForward: THREE.Vector3,
  characterForward: THREE.Vector3,
): number {
  const cameraForwardLength = Math.hypot(cameraForward.x, cameraForward.z)
  const characterForwardLength = Math.hypot(characterForward.x, characterForward.z)
  const dot = cameraForwardLength > 1e-6 && characterForwardLength > 1e-6
    ? (
        cameraForward.x * characterForward.x
        + cameraForward.z * characterForward.z
      ) / (cameraForwardLength * characterForwardLength)
    : 1
  const chaseScale = THREE.MathUtils.clamp(dot + 1, 0, 1)
  return SUMMER_AFTERNOON_CAMERA_ROTATION_RATE_PER_SECOND * chaseScale
}

// Derived from the reference's look-target offset (0, 1.1, 0.5) and
// target-relative camera offset (0, 1, -5.75). These constants describe the
// equivalent camera offset from the character root used by Harmony.
export const SUMMER_AFTERNOON_CHARACTER_CAMERA_DISTANCE =
  SUMMER_AFTERNOON_CAMERA_TARGET_DISTANCE - SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_FORWARD
export const SUMMER_AFTERNOON_CHARACTER_CAMERA_HEIGHT =
  SUMMER_AFTERNOON_CAMERA_TARGET_HEIGHT + SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_LIFT

export type SummerAfternoonCameraBlockerRaycastHit = {
  distance: number
  object: THREE.Object3D
}

type AcceleratedGeometry = THREE.BufferGeometry & {
  boundsTree?: MeshBVH
}

type AcceleratedMeshCache = {
  geometrySignature: string
  originalRaycast: THREE.Mesh['raycast']
}

function resolveGeometrySignature(geometry: THREE.BufferGeometry): string {
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const geometryVersion = (geometry as THREE.BufferGeometry & { version?: number }).version ?? -1
  const positionVersion = position && 'version' in position
    ? (position as THREE.BufferAttribute).version
    : -1
  const indexVersion = index
    ? (index as THREE.BufferAttribute).version
    : -1
  return [
    geometry.uuid,
    geometryVersion,
    positionVersion,
    indexVersion,
  ].join(':')
}

function isObjectTreeVisible(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object
  while (current) {
    if (current.visible === false) {
      return false
    }
    current = current.parent
  }
  return true
}

/**
 * Raycasts only enabled Camera Blocker subtrees. Geometry BVHs and accelerated
 * raycast hooks are cached until the geometry version changes.
 */
export class SummerAfternoonCameraBlockerQuery {
  private readonly raycaster = (() => {
    const raycaster = new THREE.Raycaster()
    ;(raycaster as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true
    return raycaster
  })()

  private roots: THREE.Object3D[] = []
  private meshes: THREE.Mesh[] = []
  private readonly meshCache = new Map<THREE.Mesh, AcceleratedMeshCache>()
  private readonly rayDirection = new THREE.Vector3()
  private dirty = true

  setBlockers(roots: Iterable<THREE.Object3D>): boolean {
    const nextRoots: THREE.Object3D[] = []
    const seen = new Set<THREE.Object3D>()
    for (const root of roots) {
      if (!root || seen.has(root)) {
        continue
      }
      seen.add(root)
      nextRoots.push(root)
    }
    if (
      nextRoots.length === this.roots.length
      && nextRoots.every((root, index) => root === this.roots[index])
    ) {
      return false
    }
    this.roots = nextRoots
    this.dirty = true
    return true
  }

  invalidate(): void {
    this.dirty = true
  }

  raycast(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): SummerAfternoonCameraBlockerRaycastHit | null {
    if (
      !(maxDistance > 1e-5)
      || !Number.isFinite(maxDistance)
      || direction.lengthSq() <= 1e-10
    ) {
      return null
    }
    this.refreshMeshes()
    if (!this.meshes.length) {
      return null
    }
    for (const mesh of this.meshes) {
      this.ensureAcceleratedMesh(mesh)
    }

    this.rayDirection.copy(direction).normalize()
    this.raycaster.set(origin, this.rayDirection)
    this.raycaster.far = maxDistance
    const intersections = this.raycaster.intersectObjects(this.meshes, false)
    for (const intersection of intersections) {
      if (
        !intersection.object
        || !isObjectTreeVisible(intersection.object)
        || !(intersection.distance > 1e-5)
        || intersection.distance > maxDistance
      ) {
        continue
      }
      return {
        distance: intersection.distance,
        object: intersection.object,
      }
    }
    return null
  }

  clear(): void {
    this.roots = []
    this.meshes = []
    this.dirty = true
    this.disposeAcceleratedMeshes()
  }

  dispose(): void {
    this.clear()
  }

  private refreshMeshes(): void {
    if (!this.dirty) {
      return
    }
    this.dirty = false
    this.disposeAcceleratedMeshes()
    const meshes: THREE.Mesh[] = []
    const seen = new Set<THREE.Mesh>()
    const stack = [...this.roots]
    while (stack.length) {
      const current = stack.pop()
      if (!current || current.visible === false) {
        continue
      }
      const mesh = current as THREE.Mesh
      if (mesh.isMesh && mesh.geometry && !seen.has(mesh)) {
        seen.add(mesh)
        meshes.push(mesh)
      }
      if (current.children.length) {
        stack.push(...current.children)
      }
    }
    this.meshes = meshes
    for (const mesh of meshes) {
      this.ensureAcceleratedMesh(mesh)
    }
  }

  private ensureAcceleratedMesh(mesh: THREE.Mesh): void {
    const geometry = mesh.geometry as AcceleratedGeometry
    if (!geometry?.getAttribute('position')) {
      return
    }
    const geometrySignature = resolveGeometrySignature(geometry)
    const cached = this.meshCache.get(mesh)
    if (cached?.geometrySignature !== geometrySignature || !geometry.boundsTree) {
      const previousRaycast = cached?.originalRaycast ?? mesh.raycast
      geometry.boundsTree = new MeshBVH(geometry)
      mesh.raycast = acceleratedRaycast as unknown as THREE.Mesh['raycast']
      this.meshCache.set(mesh, {
        geometrySignature,
        originalRaycast: previousRaycast,
      })
    }
    mesh.updateWorldMatrix(true, false)
  }

  private disposeAcceleratedMeshes(): void {
    for (const [mesh] of this.meshCache) {
      if (mesh.raycast === (acceleratedRaycast as unknown as THREE.Mesh['raycast'])) {
        mesh.raycast = this.meshCache.get(mesh)?.originalRaycast ?? THREE.Mesh.prototype.raycast
      }
    }
    this.meshCache.clear()
  }
}

/**
 * Resolves enabled Camera Blocker node IDs from the scene document and maps
 * them to runtime objects. Document and nodes-array identity changes trigger a
 * re-walk; runtime enable/disable changes are observed through userData tags.
 */
export class SummerAfternoonCameraBlockerSource {
  private document: SceneJsonExportDocument | null = null
  private nodes: SceneNode[] | null = null
  private blockerNodes: SceneNode[] = []
  private readonly query: SummerAfternoonCameraBlockerQuery

  constructor(query: SummerAfternoonCameraBlockerQuery) {
    this.query = query
  }

  sync(
    document: SceneJsonExportDocument | null | undefined,
    getRuntimeObject: (nodeId: string) => THREE.Object3D | null | undefined,
  ): void {
    if (!document) {
      this.reset()
      return
    }
    if (this.document !== document || this.nodes !== document.nodes) {
      this.document = document
      this.nodes = document.nodes
      this.blockerNodes = collectCameraBlockerNodes(document.nodes)
    }
    const roots: THREE.Object3D[] = []
    for (const node of this.blockerNodes) {
      const component = node.components?.[CAMERA_BLOCKER_COMPONENT_TYPE]
      if (!component || component.enabled === false) {
        continue
      }
      const object = getRuntimeObject(node.id)
      if (
        !object
        || object.userData.cameraBlockerEnabled === false
        || !isObjectTreeVisible(object)
      ) {
        continue
      }
      roots.push(object)
    }
    this.query.setBlockers(roots)
  }

  reset(): void {
    this.document = null
    this.nodes = null
    this.blockerNodes = []
    this.query.clear()
  }
}

export type SummerAfternoonCameraObstacleConstraintOptions = {
  distanceRatio?: number
  minimumColliderScale?: number
  distanceLerpPerFrame?: number
}

export class SummerAfternoonCameraObstacleConstraint {
  private readonly query: SummerAfternoonCameraBlockerQuery
  private readonly distanceRatio: number
  private readonly minimumColliderScale: number
  private readonly distanceLerpPerFrame: number
  private currentDistance = 0
  private initialized = false
  private resumeSmoothing = false

  constructor(
    query: SummerAfternoonCameraBlockerQuery,
    options: SummerAfternoonCameraObstacleConstraintOptions = {},
  ) {
    this.query = query
    this.distanceRatio = THREE.MathUtils.clamp(
      options.distanceRatio ?? SUMMER_AFTERNOON_CAMERA_OBSTACLE_DISTANCE_RATIO,
      0,
      1,
    )
    this.minimumColliderScale = Math.max(
      0,
      options.minimumColliderScale ?? SUMMER_AFTERNOON_CAMERA_MIN_COLLIDER_SCALE,
    )
    this.distanceLerpPerFrame = THREE.MathUtils.clamp(
      options.distanceLerpPerFrame ?? SUMMER_AFTERNOON_CAMERA_DISTANCE_LERP_PER_FRAME,
      0,
      1,
    )
  }

  reset(): void {
    this.currentDistance = 0
    this.initialized = false
    this.resumeSmoothing = false
  }

  captureState(): { currentDistance: number; initialized: boolean; resumeSmoothing: boolean } {
    return {
      currentDistance: this.currentDistance,
      initialized: this.initialized,
      resumeSmoothing: this.resumeSmoothing,
    }
  }

  restoreState(
    state: {
      currentDistance: number
      initialized: boolean
      resumeSmoothing?: boolean
    },
    resumeSmoothing = false,
  ): boolean {
    if (
      !state.initialized
      || !Number.isFinite(state.currentDistance)
      || state.currentDistance < 0
    ) {
      return false
    }
    this.currentDistance = state.currentDistance
    this.initialized = true
    this.resumeSmoothing = resumeSmoothing
    return true
  }

  createPoseConstraint(
    colliderRadius: number,
    immediate = false,
    pullInRatio = 1,
  ): CameraFollowPoseConstraint {
    return (params) => {
      const fullOffset = params.desiredPosition.clone().sub(params.desiredTarget)
      const fullDistance = fullOffset.length()
      if (!(fullDistance > 1e-5) || !Number.isFinite(fullDistance)) {
        return
      }
      const direction = fullOffset.multiplyScalar(1 / fullDistance)
      const hit = this.query.raycast(params.desiredTarget, direction, fullDistance)
      let targetDistance = fullDistance
      if (hit) {
        const normalizedPullInRatio = THREE.MathUtils.clamp(
          Number.isFinite(pullInRatio) ? pullInRatio : 1,
          0.1,
          1,
        )
        const obstacleSafeDistance = Math.max(
          0.05,
          hit.distance * this.distanceRatio,
        )
        const requestedPullInDistance = fullDistance * normalizedPullInRatio
        const capsuleFloor =
          Math.max(0.05, colliderRadius) * this.minimumColliderScale
        // The obstacle is a hard upper bound. Prefer the capsule floor when it
        // still leaves the camera in front of the blocker, but never use it to
        // push the camera through a nearby wall.
        targetDistance = Math.min(
          fullDistance,
          obstacleSafeDistance,
          requestedPullInDistance,
        )
        if (capsuleFloor <= targetDistance) {
          targetDistance = Math.max(targetDistance, capsuleFloor)
        }
      }

      if (
        !this.initialized
        || immediate
        || params.deltaSeconds <= 0
        || (targetDistance < this.currentDistance && !this.resumeSmoothing)
      ) {
        // A newly detected blocker is a hard collision correction. The one
        // exception is a restored follow session: its captured pose was valid
        // immediately before teleporting, so it may enter smoothing without a
        // first-frame cold pull toward the actor.
        this.currentDistance = targetDistance
        this.initialized = true
      } else {
        const alpha = resolveFrameRateAdjustedLerpAlpha(
          this.distanceLerpPerFrame,
          params.deltaSeconds,
        )
        this.currentDistance += (targetDistance - this.currentDistance) * alpha
      }
      if (
        this.resumeSmoothing
        && (
          targetDistance >= this.currentDistance - 1e-4
          || Math.abs(this.currentDistance - targetDistance)
            <= Math.max(0.01, targetDistance * 0.005)
        )
      ) {
        this.resumeSmoothing = false
      }

      params.camera.position
        .copy(params.desiredTarget)
        .addScaledVector(direction, this.currentDistance)
      params.position.copy(params.camera.position)
      params.camera.lookAt(params.desiredTarget)
    }
  }
}

export function resolveFrameRateAdjustedLerpAlpha(
  perFrameAlpha: number,
  deltaSeconds: number,
): number {
  const alpha = THREE.MathUtils.clamp(
    Number.isFinite(perFrameAlpha) ? perFrameAlpha : 0,
    0,
    1,
  )
  if (alpha <= 0 || !(deltaSeconds > 0)) {
    return alpha
  }
  if (alpha >= 1) {
    return 1
  }
  return 1 - Math.pow(
    1 - alpha,
    deltaSeconds * SUMMER_AFTERNOON_CAMERA_FRAME_RATE,
  )
}

function collectCameraBlockerNodes(nodes: readonly SceneNode[]): SceneNode[] {
  const blockerNodes: SceneNode[] = []
  const stack = [...nodes]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    if (node.children?.length) {
      stack.push(...node.children)
    }
    const component = node.components?.[CAMERA_BLOCKER_COMPONENT_TYPE]
    if (component) {
      blockerNodes.push(node)
    }
  }
  return blockerNodes
}
