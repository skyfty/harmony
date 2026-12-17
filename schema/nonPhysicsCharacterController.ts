import * as THREE from 'three'
import type { CharacterControllerComponentProps } from './components/definitions/characterControllerComponent'
import { writeCharacterLocalForward } from './components/definitions/characterControllerComponent'
import {
  CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY,
  CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY,
  describeCollisionMesh,
  type CapsuleCollisionWorld,
  type CapsuleInfo,
  type GroundProbe,
} from './capsuleCollision'
import {
  resolveCharacterControlSpeed,
  type CharacterGait,
} from './characterControlRuntime'

export type NonPhysicsSteeringProfile = 'summer-afternoon' | 'configured-turn-rate'

export type NonPhysicsCharacterState = {
  nodeId: string
  object: THREE.Object3D
  props: CharacterControllerComponentProps
  capsule: CapsuleInfo
  velocity: THREE.Vector3
  moveDirection: THREE.Vector3
  facingDirection: THREE.Vector3
  groundNormal: THREE.Vector3
  hasGroundNormal: boolean
  cameraForward: THREE.Vector3
  cameraRight: THREE.Vector3
  grounded: boolean
  jumpConsumed: boolean
  yaw: number
  worldOrientationOverride: THREE.Quaternion | null
  initialized: boolean
  lastYawErrorRad: number
  lastYawAlpha: number
  steeringProfile: NonPhysicsSteeringProfile | null
  lastCollisionCount: number
  lastGroundProbeDistance: number | null
  lastGroundProbePointY: number | null
  lastGroundProbeNormalY: number | null
  lastGroundProbeMeshName: string | null
  lastGroundProbeNodeId: string | null
  lastCollisionHits: NonPhysicsCollisionContact[]
  lastVerticalCorrection: number
  thinContactGuardMesh: THREE.Mesh | null
  thinContactGuardNormal: THREE.Vector3
}

export type NonPhysicsCollisionContact = {
  nodeId: string | null
  meshName: string
  normal: THREE.Vector3
  depth: number
}

export type NonPhysicsCharacterInput = {
  moveX: number
  moveZ: number
  turn: number
  jump: boolean
  gait?: CharacterGait
  speedScale?: number
  crouch: boolean
  interact: boolean
  camera: THREE.Camera
  steeringProfile?: NonPhysicsSteeringProfile
}

export type NonPhysicsCharacterResult = {
  grounded: boolean
  justLanded: boolean
  justJumped: boolean
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  velocity: THREE.Vector3
}

const UP = new THREE.Vector3(0, 1, 0)
const DEFAULT_GRAVITY = -9.8
const TEMP_QUATERNION = new THREE.Quaternion()
const TEMP_PARENT_QUATERNION = new THREE.Quaternion()
const TEMP_STEP_WORLD_POSITION = new THREE.Vector3()
const TEMP_STEP_LOCAL_POSITION = new THREE.Vector3()
const TEMP_SUPPORT_ORIGIN = new THREE.Vector3()
const STEP_TRAVERSAL_VERTICAL_TOLERANCE = 0.08
const COLLISION_PASS_MIN_DEPTH_REDUCTION = 1e-4
const COLLISION_PASS_MIN_DEPTH_REDUCTION_RATIO = 0.1
const COLLISION_PASS_NORMAL_CHANGE_DOT = 0.98
const SUPPORT_FOOTPRINT_SAMPLE_SCALE = 0.75
const SUPPORT_FOOTPRINT_OFFSETS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const
export const SUMMER_AFTERNOON_MOVEMENT_DIRECTION_LERP_PER_FRAME = 0.075
export const SUMMER_AFTERNOON_MOVEMENT_REFERENCE_FPS = 60

export function resolveSummerAfternoonSteeringAlpha(deltaSeconds: number): number {
  const dt = Math.max(0, Number.isFinite(deltaSeconds) ? deltaSeconds : 0)
  if (dt <= 0) return 0
  return 1 - Math.pow(
    1 - SUMMER_AFTERNOON_MOVEMENT_DIRECTION_LERP_PER_FRAME,
    dt * SUMMER_AFTERNOON_MOVEMENT_REFERENCE_FPS,
  )
}

function approach(current: number, target: number, amount: number): number {
  if (current < target) return Math.min(target, current + amount)
  return Math.max(target, current - amount)
}

function approachAngle(current: number, target: number, amount: number): number {
  const delta = THREE.MathUtils.euclideanModulo(target - current + Math.PI, Math.PI * 2) - Math.PI
  return current + THREE.MathUtils.clamp(delta, -amount, amount)
}

function setObjectWorldPosition(object: THREE.Object3D, worldPosition: THREE.Vector3): void {
  if (!object.parent) {
    object.position.copy(worldPosition)
    return
  }
  object.parent.updateWorldMatrix(true, false)
  TEMP_STEP_LOCAL_POSITION.copy(worldPosition)
  object.parent.worldToLocal(TEMP_STEP_LOCAL_POSITION)
  object.position.copy(TEMP_STEP_LOCAL_POSITION)
}

function setObjectWorldQuaternion(object: THREE.Object3D, worldQuaternion: THREE.Quaternion): void {
  if (!object.parent) {
    object.quaternion.copy(worldQuaternion)
    return
  }
  object.parent.updateWorldMatrix(true, false)
  object.parent.getWorldQuaternion(TEMP_PARENT_QUATERNION).invert()
  object.quaternion.copy(TEMP_PARENT_QUATERNION).multiply(worldQuaternion).normalize()
}

function resolveCollisionOwnerNodeId(object: THREE.Object3D | null | undefined): string | null {
  let current = object ?? null
  while (current) {
    const nodeId = current.userData?.nodeId
    if (typeof nodeId === 'string' && nodeId.trim().length > 0) {
      return nodeId
    }
    current = current.parent
  }
  return null
}

function resolveStepSupport(
  collisionWorld: CapsuleCollisionWorld,
  worldX: number,
  worldZ: number,
  footY: number,
  props: CharacterControllerComponentProps,
  minimumGroundNormalY: number,
): GroundProbe | null {
  const maximumFootDelta = props.stepHeight + STEP_TRAVERSAL_VERTICAL_TOLERANCE
  const probeOriginY = footY + props.colliderHeight * 0.5 + 0.05
  const maxDistance = probeOriginY - (footY - maximumFootDelta)
  const footprintRadius = props.colliderRadius * SUPPORT_FOOTPRINT_SAMPLE_SCALE
  const isSupportValid = (support: GroundProbe | null): support is GroundProbe => Boolean(
    support
    && support.normal.y >= minimumGroundNormalY
    && support.point.y >= footY - maximumFootDelta - 1e-6
    && support.point.y <= footY + maximumFootDelta + 1e-6
  )
  TEMP_SUPPORT_ORIGIN.set(worldX, probeOriginY, worldZ)
  const probeOptions = { minNormalY: minimumGroundNormalY }
  const centerSupport = collisionWorld.probeGround(
    TEMP_SUPPORT_ORIGIN,
    maxDistance,
    probeOptions,
  )
  if (isSupportValid(centerSupport)) {
    return centerSupport
  }
  let bestSupport: GroundProbe | null = null
  for (const [offsetX, offsetZ] of SUPPORT_FOOTPRINT_OFFSETS) {
    TEMP_SUPPORT_ORIGIN.set(
      worldX + offsetX * footprintRadius,
      probeOriginY,
      worldZ + offsetZ * footprintRadius,
    )
    const support = collisionWorld.probeGround(
      TEMP_SUPPORT_ORIGIN,
      maxDistance,
      probeOptions,
    )
    if (!isSupportValid(support)) {
      continue
    }
    if (!bestSupport || support.point.y > bestSupport.point.y) {
      bestSupport = support
    }
  }
  return bestSupport
}

type CollisionPassContact = {
  meshId: number
  depth: number
  normal: THREE.Vector3
}

function captureCollisionPassContacts(
  hits: ReadonlyArray<{
    mesh: THREE.Mesh
    depth: number
    normal: THREE.Vector3
  }>,
): CollisionPassContact[] {
  return hits.map((hit) => ({
    meshId: hit.mesh.id,
    depth: hit.depth,
    normal: hit.normal.clone(),
  }))
}

function didCollisionPassMakeProgress(
  previous: ReadonlyArray<CollisionPassContact>,
  current: ReadonlyArray<{
    mesh: THREE.Mesh
    depth: number
    normal: THREE.Vector3
  }>,
): boolean {
  if (previous.length !== current.length) {
    return true
  }
  const previousByMeshId = new Map<number, CollisionPassContact>()
  let previousTotalDepth = 0
  for (const contact of previous) {
    previousByMeshId.set(contact.meshId, contact)
    previousTotalDepth += contact.depth
  }
  let currentTotalDepth = 0
  for (const contact of current) {
    const previousContact = previousByMeshId.get(contact.mesh.id)
    if (!previousContact) {
      return true
    }
    previousByMeshId.delete(contact.mesh.id)
    currentTotalDepth += contact.depth
    // A changed face normal means the correction reached a different part of
    // a curved or segmented collider, so another query can still be useful.
    if (previousContact.normal.dot(contact.normal) < COLLISION_PASS_NORMAL_CHANGE_DOT) {
      return true
    }
  }
  if (previousByMeshId.size > 0) {
    return true
  }
  const requiredReduction = Math.max(
    COLLISION_PASS_MIN_DEPTH_REDUCTION,
    previousTotalDepth * COLLISION_PASS_MIN_DEPTH_REDUCTION_RATIO,
  )
  return currentTotalDepth < previousTotalDepth - requiredReduction
}

function resolveInitialYaw(object: THREE.Object3D, props: CharacterControllerComponentProps): number {
  object.getWorldQuaternion(TEMP_QUATERNION)
  const localForward = new THREE.Vector3()
  writeCharacterLocalForward(localForward, props.forwardAxis)
  const worldForward = localForward.applyQuaternion(TEMP_QUATERNION).setY(0)
  return worldForward.lengthSq() > 1e-8 ? Math.atan2(worldForward.x, worldForward.z) : 0
}

export function createNonPhysicsCharacterState(params: {
  nodeId: string
  object: THREE.Object3D
  props: CharacterControllerComponentProps
}): NonPhysicsCharacterState {
  const { nodeId, object, props } = params
  const radius = Math.max(0.05, props.colliderRadius)
  const height = Math.max(radius * 2, props.colliderHeight)
  const halfHeight = height * 0.5
  const segmentHalfHeight = Math.max(0, halfHeight - radius)
  const segment = new THREE.Line3(
    new THREE.Vector3(0, -segmentHalfHeight, 0),
    new THREE.Vector3(0, segmentHalfHeight, 0),
  )
  return {
    nodeId,
    object,
    props,
    capsule: { segment, radius },
    velocity: new THREE.Vector3(),
    moveDirection: new THREE.Vector3(),
    facingDirection: new THREE.Vector3(),
    groundNormal: new THREE.Vector3(0, 1, 0),
    hasGroundNormal: false,
    cameraForward: new THREE.Vector3(),
    cameraRight: new THREE.Vector3(),
    grounded: false,
    jumpConsumed: false,
    yaw: resolveInitialYaw(object, props),
    worldOrientationOverride: null,
    initialized: false,
    lastYawErrorRad: 0,
    lastYawAlpha: 0,
    steeringProfile: null,
    lastCollisionCount: 0,
    lastGroundProbeDistance: null,
    lastGroundProbePointY: null,
    lastGroundProbeNormalY: null,
    lastGroundProbeMeshName: null,
    lastGroundProbeNodeId: null,
    lastCollisionHits: [],
    lastVerticalCorrection: 0,
    thinContactGuardMesh: null,
    thinContactGuardNormal: new THREE.Vector3(),
  }
}

export function resetNonPhysicsCharacterState(
  state: NonPhysicsCharacterState,
  position?: THREE.Vector3,
  quaternion?: THREE.Quaternion,
): void {
  if (position) state.object.position.copy(position)
  if (quaternion) state.object.quaternion.copy(quaternion)
  state.velocity.set(0, 0, 0)
  state.grounded = false
  state.jumpConsumed = false
  state.worldOrientationOverride = null
  state.groundNormal.set(0, 1, 0)
  state.hasGroundNormal = false
  state.lastCollisionCount = 0
  state.lastGroundProbeDistance = null
  state.lastGroundProbePointY = null
  state.lastGroundProbeNormalY = null
  state.lastGroundProbeMeshName = null
  state.lastGroundProbeNodeId = null
  state.lastCollisionHits.length = 0
  state.lastVerticalCorrection = 0
  state.thinContactGuardMesh = null
  state.thinContactGuardNormal.set(0, 0, 0)
  state.lastYawErrorRad = 0
  state.lastYawAlpha = 0
  state.steeringProfile = null
  state.object.updateMatrixWorld(true)
}

export function setNonPhysicsCharacterWorldOrientationOverride(
  state: NonPhysicsCharacterState,
  worldQuaternion: THREE.Quaternion | null,
): void {
  state.worldOrientationOverride = worldQuaternion
    ? worldQuaternion.clone().normalize()
    : null
  if (!state.worldOrientationOverride) {
    return
  }
  setObjectWorldQuaternion(state.object, state.worldOrientationOverride)
  state.object.updateMatrixWorld(true)
}

export function hasNonPhysicsCharacterWorldOrientationOverride(
  state: NonPhysicsCharacterState,
): boolean {
  return state.worldOrientationOverride !== null
}

export function updateNonPhysicsCharacter(
  state: NonPhysicsCharacterState,
  input: NonPhysicsCharacterInput,
  collisionWorld: CapsuleCollisionWorld,
  rawDeltaSeconds: number,
): NonPhysicsCharacterResult {
  const deltaSeconds = THREE.MathUtils.clamp(rawDeltaSeconds, 0, 1 / 30)
  const wasGrounded = state.grounded
  const props = state.props
  const startWorldPosition = state.object.getWorldPosition(new THREE.Vector3())
  const inputMagnitude = Math.min(1, Math.hypot(input.moveX, input.moveZ))
  if (
    inputMagnitude > 0.05
    || Math.abs(input.turn) > 1e-3
    || input.jump
  ) {
    state.worldOrientationOverride = null
  }
  let collisionCount = 0
  let verticalCorrection = 0
  const collisionHits: NonPhysicsCollisionContact[] = []
  const steeringProfile = input.steeringProfile ?? 'configured-turn-rate'
  state.steeringProfile = steeringProfile

  input.camera.getWorldDirection(state.cameraForward)
  state.cameraForward.y = 0
  if (state.cameraForward.lengthSq() < 1e-8) state.cameraForward.set(0, 0, -1)
  else state.cameraForward.normalize()
  state.cameraRight.crossVectors(state.cameraForward, UP).normalize()
  state.moveDirection.copy(state.cameraForward)
    .multiplyScalar(input.moveZ)
    .addScaledVector(state.cameraRight, input.moveX)
  if (state.moveDirection.lengthSq() > 1e-8) state.moveDirection.normalize()
  else state.moveDirection.set(0, 0, 0)

  const speed = resolveCharacterControlSpeed(props, inputMagnitude, {
    gait: input.gait,
    crouching: input.crouch,
  }, input.speedScale)

  const targetX = state.moveDirection.x * speed
  const targetZ = state.moveDirection.z * speed
  const hasInput = state.moveDirection.lengthSq() > 1e-8
  const acceleration = Math.max(0, (hasInput ? 30 : 30) * Math.max(speed, 1) * deltaSeconds)
  state.velocity.x = approach(state.velocity.x, targetX, acceleration)
  state.velocity.z = approach(state.velocity.z, targetZ, acceleration)
  if (
    state.thinContactGuardMesh
    && state.thinContactGuardNormal.lengthSq() > 1e-8
  ) {
    const guardedForward = state.moveDirection.dot(state.thinContactGuardNormal)
    if (state.moveDirection.lengthSq() <= 1e-8 || guardedForward <= 1e-4) {
      state.thinContactGuardMesh = null
      state.thinContactGuardNormal.set(0, 0, 0)
    } else {
      const outwardVelocity = state.velocity.dot(state.thinContactGuardNormal)
      if (outwardVelocity > 0) {
        state.velocity.addScaledVector(state.thinContactGuardNormal, -outwardVelocity)
      }
    }
  }
  const minGroundNormalY = Math.cos(THREE.MathUtils.degToRad(props.slopeLimitDegrees))
  const groundProbe = collisionWorld.probeGround(
    state.object.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.05, 0)),
    Math.max(0.2, props.stepHeight + props.colliderHeight * 0.5 + 0.15),
    { minNormalY: minGroundNormalY },
  )
  const probeGrounded = Boolean(
    groundProbe
    && groundProbe.distance <= props.colliderHeight * 0.5 + props.stepHeight + 0.08
    && groundProbe.normal.y >= minGroundNormalY,
  )
  state.lastGroundProbeDistance = groundProbe?.distance ?? null
  state.lastGroundProbePointY = groundProbe?.point.y ?? null
  state.lastGroundProbeNormalY = groundProbe?.normal.y ?? null
  state.lastGroundProbeMeshName = groundProbe
    ? describeCollisionMesh(groundProbe.object as THREE.Mesh)
    : null
  state.lastGroundProbeNodeId = groundProbe
    ? resolveCollisionOwnerNodeId(groundProbe.object)
    : null
  if (probeGrounded && groundProbe) {
    state.groundNormal.copy(groundProbe.normal).normalize()
    state.hasGroundNormal = true
  }
  if (probeGrounded && state.velocity.y <= 0) {
    state.grounded = true
    state.velocity.y = 0
    const currentWorldPosition = state.object.getWorldPosition(TEMP_STEP_WORLD_POSITION)
    const currentWorldY = currentWorldPosition.y
    const targetWorldY = groundProbe!.point.y + props.colliderHeight * 0.5
    const correction = targetWorldY - currentWorldY
    if (Math.abs(correction) <= props.stepHeight + 0.2) {
      currentWorldPosition.y = targetWorldY
      setObjectWorldPosition(state.object, currentWorldPosition)
      verticalCorrection = correction
    }
  } else {
    state.grounded = false
  }

  let justJumped = false
  if (input.jump && state.grounded && !state.jumpConsumed) {
    state.velocity.y = Math.max(0, props.jumpImpulse)
    state.grounded = false
    state.jumpConsumed = true
    justJumped = true
  } else if (!input.jump) {
    state.jumpConsumed = false
  }

  const horizontalDistance = Math.hypot(
    state.velocity.x * deltaSeconds,
    state.velocity.z * deltaSeconds,
  )
  const stepCount = Math.max(
    1,
    Math.ceil(horizontalDistance / Math.max(0.01, state.capsule.radius * 0.8)),
  )
  const horizontalStep = new THREE.Vector3(
    state.velocity.x * deltaSeconds / stepCount,
    0,
    state.velocity.z * deltaSeconds / stepCount,
  )
  const substepDeltaSeconds = deltaSeconds / stepCount
  const halfColliderHeight = props.colliderHeight * 0.5
  const canFollowStepSupport = !justJumped && state.velocity.y <= 0
  for (let i = 0; i < stepCount; i += 1) {
    const stepStartWorldPosition = state.object.getWorldPosition(TEMP_STEP_WORLD_POSITION)
    const supportFootY = stepStartWorldPosition.y - halfColliderHeight
    const targetWorldX = stepStartWorldPosition.x + horizontalStep.x
    const targetWorldZ = stepStartWorldPosition.z + horizontalStep.z
    let supportGround = canFollowStepSupport
      ? resolveStepSupport(
          collisionWorld,
          targetWorldX,
          targetWorldZ,
          supportFootY,
          props,
          minGroundNormalY,
        )
      : null
    let supportUsesLookAhead = false

    let targetWorldY = stepStartWorldPosition.y
    if (supportGround) {
      targetWorldY = supportGround.point.y + halfColliderHeight
    } else {
      if (!state.grounded) {
        state.velocity.y += DEFAULT_GRAVITY * substepDeltaSeconds
      }
      targetWorldY += state.velocity.y * substepDeltaSeconds
    }
    TEMP_STEP_WORLD_POSITION.set(targetWorldX, targetWorldY, targetWorldZ)
    setObjectWorldPosition(state.object, TEMP_STEP_WORLD_POSITION)
    state.object.updateMatrixWorld(true)
    let blockedByDeepContact = false
    let pinchingPlanes: THREE.Vector3[] = []
    const encounteredContacts: Array<{ mesh: THREE.Mesh; normal: THREE.Vector3 }> = []
    // A display interaction needs stable contact sliding, not a full iterative
    // physics solver. Two deterministic passes resolve overlapping contacts
    // while keeping the worst-case BVH work bounded per frame.
    const maximumCollisionPasses = 2
    const collisionPassLimit = maximumCollisionPasses
    let previousPassContacts: CollisionPassContact[] | null = null
    for (let collisionPass = 0; collisionPass < maximumCollisionPasses; collisionPass += 1) {
      let hits = collisionWorld.resolveCapsule(state.object, state.capsule)
      collisionCount += hits.length
      if (!hits.length) break
      // A capsule resting against a wall can be reported as intersecting by a
      // few floating-point ulps on every query. Those contacts still constrain
      // velocity, but moving the position by that amount cannot improve the
      // result and asking again would repeat until the pass limit.
      const meaningfulHits = hits.filter((hit) => hit.depth > 1e-4)
      if (!meaningfulHits.length) {
        hits.forEach((hit) => {
          if (state.velocity.dot(hit.normal) < 0) {
            state.velocity.addScaledVector(hit.normal, -state.velocity.dot(hit.normal))
          }
        })
        break
      }
      hits = meaningfulHits
      const correctableHits = hits.filter((hit) => !(
        supportGround
        && hit.mesh === supportGround.object
      ))
      if (!correctableHits.length) {
        // The selected walkable support is intentionally not corrected here.
        // With no other contact, another BVH query cannot change the capsule.
        break
      }
      const hasBoundaryContact = hits.some(
        (hit) => hit.mesh.userData?.boundaryWallCollisionProxy === true,
      )
      if (!pinchingPlanes.length) {
        for (const hit of hits) {
          if (
            Math.abs(hit.normal.y) >= 0.5
            || !(
              hit.mesh.userData?.[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY]
              || hit.mesh.userData?.[CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY]
            )
          ) {
            continue
          }
          const normal = hit.normal.clone().normalize()
          const opposing = encounteredContacts.find((contact) => (
            contact.mesh !== hit.mesh && contact.normal.dot(normal) < -0.5
          ))
          if (opposing) {
            pinchingPlanes = [opposing.normal, normal]
            break
          }
          encounteredContacts.push({ mesh: hit.mesh, normal })
        }
      }
      if (pinchingPlanes.length) {
        // The frame will be restored to its last feasible start below. No
        // later correction pass can make this passage traversable, so doing
        // more BVH queries here only burns the entire frame budget.
        break
      }
      if (
        previousPassContacts
        && !didCollisionPassMakeProgress(previousPassContacts, correctableHits)
      ) {
        // The previous correction did not materially reduce the same contact set.
        // Querying the same large wall render mesh up to the hard pass limit
        // only repeats BVH work and can keep pushing the capsule away from a
        // numerically persistent surface. Keep the velocity constraint, but
        // let the next frame handle any remaining residual overlap.
        correctableHits.forEach((hit) => {
          if (state.velocity.dot(hit.normal) < 0) {
            state.velocity.addScaledVector(hit.normal, -state.velocity.dot(hit.normal))
          }
        })
        break
      }
      // Mesh/insertion order is not a physical priority. Resolve ordinary
      // obstacles first and keep Boundary Walls last as the authored final
      // limit; within each group, mesh ids make the iteration deterministic.
      const orderedHits = [...correctableHits].sort((left, right) => {
        const leftBoundary = left.mesh.userData?.boundaryWallCollisionProxy === true ? 1 : 0
        const rightBoundary = right.mesh.userData?.boundaryWallCollisionProxy === true ? 1 : 0
        return leftBoundary - rightBoundary || left.mesh.id - right.mesh.id
      })
      for (const hit of orderedHits) {
        if (collisionHits.length >= 16) break
        collisionHits.push({
          nodeId: resolveCollisionOwnerNodeId(hit.mesh),
          meshName: describeCollisionMesh(hit.mesh),
          normal: hit.normal.clone(),
          depth: hit.depth,
        })
      }
      for (const hit of orderedHits) {
        const isSelectedSupportContact = Boolean(
          supportGround
          && hit.mesh === supportGround.object,
        )
        if (isSelectedSupportContact) {
          continue
        }
        const movingWithContactNormal = state.velocity.dot(hit.normal) > 1e-4
        const isGuardedThinContact = hit.mesh === state.thinContactGuardMesh
          && state.moveDirection.dot(state.thinContactGuardNormal) > 1e-4
        const isMarkedThinSurface = hit.mesh.userData?.thinCollisionSurface === true
        const isDeepOutgoingContact = movingWithContactNormal
          && hit.normal.y < minGroundNormalY
          && hit.depth >= state.capsule.radius * 0.5
        const isThinOutgoingContact = isMarkedThinSurface
          && movingWithContactNormal
          && hit.normal.y < minGroundNormalY
          && hit.depth >= state.capsule.radius * 0.25
        if (
          hit.normal.y < minGroundNormalY
          && (isGuardedThinContact || isDeepOutgoingContact || isThinOutgoingContact)
        ) {
          // A contact whose normal already points along our movement means the
          // capsule reached the outgoing side of a thin, non-walkable surface.
          // Restore the frame start instead of letting that outgoing-side
          // normal push the character through the surface.
          const currentWorldPosition = state.object.getWorldPosition(TEMP_STEP_WORLD_POSITION)
          currentWorldPosition.x = startWorldPosition.x
          currentWorldPosition.z = startWorldPosition.z
          setObjectWorldPosition(state.object, currentWorldPosition)
          state.object.updateMatrixWorld(true)
          state.velocity.x = 0
          state.velocity.z = 0
          state.thinContactGuardMesh = hit.mesh
          state.thinContactGuardNormal.copy(hit.normal)
          blockedByDeepContact = true
          break
        }

        if (
          supportGround
          && canFollowStepSupport
          && hit.normal.y < minGroundNormalY
          && state.moveDirection.lengthSq() > 1e-8
          // Boundary Walls are authored obstacles, never stair risers. Their
          // contacts must not use the step look-ahead teleport.
          && hit.mesh.userData?.boundaryWallCollisionProxy !== true
          && !hasBoundaryContact
        ) {
          const currentWorldPosition = state.object.getWorldPosition(TEMP_STEP_WORLD_POSITION)
          const minimumLookAheadDistance = state.capsule.radius + 0.05
          const maximumLookAheadDistance = Math.max(
            minimumLookAheadDistance,
            state.capsule.radius + props.stepHeight + 0.35,
          )
          const lookAheadDistances = [
            minimumLookAheadDistance,
            Math.min(maximumLookAheadDistance, minimumLookAheadDistance + 0.25),
            Math.max(minimumLookAheadDistance, maximumLookAheadDistance - 0.1),
            maximumLookAheadDistance,
          ]
          let selectedLookAheadSupport: GroundProbe | null = null
          let selectedLookAheadDistance = 0
          for (const lookAheadDistance of lookAheadDistances) {
            const lookAheadSupport = resolveStepSupport(
              collisionWorld,
              currentWorldPosition.x + state.moveDirection.x * lookAheadDistance,
              currentWorldPosition.z + state.moveDirection.z * lookAheadDistance,
              supportFootY,
              props,
              minGroundNormalY,
            )
            if (!lookAheadSupport) {
              continue
            }
            const supportDeltaY = lookAheadSupport.point.y - supportGround.point.y
            if (
              supportDeltaY > STEP_TRAVERSAL_VERTICAL_TOLERANCE
              || (supportDeltaY < -1e-6 && lookAheadSupport.object === hit.mesh)
            ) {
              selectedLookAheadSupport = lookAheadSupport
              selectedLookAheadDistance = lookAheadDistance
              break
            }
          }
          if (selectedLookAheadSupport) {
            supportGround = selectedLookAheadSupport
            supportUsesLookAhead = true
            currentWorldPosition.x += state.moveDirection.x * selectedLookAheadDistance
            currentWorldPosition.z += state.moveDirection.z * selectedLookAheadDistance
            currentWorldPosition.y = selectedLookAheadSupport.point.y + halfColliderHeight
            setObjectWorldPosition(state.object, currentWorldPosition)
            state.object.updateMatrixWorld(true)
            break
          }
        }

        const correctedWorldPosition = state.object
          .getWorldPosition(TEMP_STEP_WORLD_POSITION)
          .addScaledVector(hit.normal, hit.depth)
        setObjectWorldPosition(state.object, correctedWorldPosition)
        state.object.updateMatrixWorld(true)
        if (state.velocity.dot(hit.normal) < 0) {
          state.velocity.addScaledVector(hit.normal, -state.velocity.dot(hit.normal))
        }
      }
      if (blockedByDeepContact) {
        break
      }
      if (collisionPass + 1 >= collisionPassLimit) {
        break
      }
      previousPassContacts = captureCollisionPassContacts(correctableHits)
      // Re-query after every correction, including ordinary colliders. Two
      // overlapping obstacles can push the capsule into a third one; stopping
      // after the look-ahead case would leave those residual contacts to be
      // cancelled on the next frame and turn them into visible jitter.
      continue
    }
    if (pinchingPlanes.length === 2 && !blockedByDeepContact && !supportUsesLookAhead) {
      // A curved convex corner can change its normal substantially over the
      // tiny distance between two successive correction passes. Projecting
      // onto the two tangent planes then moves the capsule across the mouth of
      // the gap, where the next frame finds the opposite tangent and sends it
      // back. If the remaining passage cannot contain the capsule, keep the
      // last feasible frame start instead of repeatedly crossing that mouth.
      const currentWorldPosition = state.object.getWorldPosition(TEMP_STEP_WORLD_POSITION)
      currentWorldPosition.x = startWorldPosition.x
      currentWorldPosition.z = startWorldPosition.z
      setObjectWorldPosition(state.object, currentWorldPosition)
      state.object.updateMatrixWorld(true)
      state.velocity.x = 0
      state.velocity.z = 0
    }
    if (supportGround && !supportUsesLookAhead) {
      const correctedWorldPosition = state.object.getWorldPosition(TEMP_STEP_WORLD_POSITION)
      supportGround = resolveStepSupport(
        collisionWorld,
        correctedWorldPosition.x,
        correctedWorldPosition.z,
        supportFootY,
        props,
        minGroundNormalY,
      )
    }

    state.lastGroundProbeDistance = supportGround?.distance ?? null
    state.lastGroundProbePointY = supportGround?.point.y ?? null
    state.lastGroundProbeNormalY = supportGround?.normal.y ?? null
    state.lastGroundProbeMeshName = supportGround
      ? describeCollisionMesh(supportGround.object as THREE.Mesh)
      : null
    state.lastGroundProbeNodeId = supportGround
      ? resolveCollisionOwnerNodeId(supportGround.object)
      : null
    if (supportGround) {
      const correctedWorldPosition = state.object.getWorldPosition(TEMP_STEP_WORLD_POSITION)
      const targetWorldYWithSupport = supportGround.point.y + halfColliderHeight
      verticalCorrection += targetWorldYWithSupport - correctedWorldPosition.y
      correctedWorldPosition.y = targetWorldYWithSupport
      setObjectWorldPosition(state.object, correctedWorldPosition)
      state.object.updateMatrixWorld(true)
      state.lastGroundProbeDistance = supportGround?.distance ?? null
      state.lastGroundProbePointY = supportGround?.point.y ?? null
      state.lastGroundProbeNormalY = supportGround?.normal.y ?? null
      state.lastGroundProbeMeshName = describeCollisionMesh(supportGround.object as THREE.Mesh)
      state.lastGroundProbeNodeId = resolveCollisionOwnerNodeId(supportGround.object)
      state.groundNormal.copy(supportGround.normal).normalize()
      state.hasGroundNormal = true
      state.grounded = true
      state.velocity.y = 0
    } else {
      state.grounded = false
    }
  }

  if (state.moveDirection.lengthSq() > 1e-8) {
    const targetYaw = Math.atan2(state.moveDirection.x, state.moveDirection.z)
    const yawError = Math.atan2(
      Math.sin(targetYaw - state.yaw),
      Math.cos(targetYaw - state.yaw),
    )
    if (steeringProfile === 'summer-afternoon') {
      const alpha = resolveSummerAfternoonSteeringAlpha(deltaSeconds)
      state.yaw += yawError * alpha
      state.lastYawErrorRad = yawError
      state.lastYawAlpha = alpha
    } else {
      state.yaw = approachAngle(
        state.yaw,
        targetYaw,
        THREE.MathUtils.degToRad(props.turnRateDegreesPerSecond) * deltaSeconds,
      )
      state.lastYawErrorRad = yawError
      state.lastYawAlpha = 1 - Math.exp(
        -THREE.MathUtils.degToRad(props.turnRateDegreesPerSecond) * deltaSeconds,
      )
    }
  } else if (Math.abs(input.turn) > 1e-4) {
    state.yaw += THREE.MathUtils.degToRad(props.turnRateDegreesPerSecond) * input.turn * deltaSeconds
    state.lastYawErrorRad = 0
    state.lastYawAlpha = 0
  } else {
    state.lastYawErrorRad = 0
    state.lastYawAlpha = 0
  }

  const localForward = new THREE.Vector3()
  writeCharacterLocalForward(localForward, props.forwardAxis)
  if (state.worldOrientationOverride) {
    const overrideForward = localForward.applyQuaternion(state.worldOrientationOverride)
    if (Math.hypot(overrideForward.x, overrideForward.z) > 1e-6) {
      state.yaw = Math.atan2(overrideForward.x, overrideForward.z)
    }
    setObjectWorldQuaternion(state.object, state.worldOrientationOverride)
  } else {
    const targetDirection = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw))
    const baseYaw = Math.atan2(localForward.x, localForward.z)
    state.object.getWorldQuaternion(TEMP_QUATERNION)
    const worldYaw = Math.atan2(targetDirection.x, targetDirection.z)
    const rotation = new THREE.Euler(0, worldYaw - baseYaw, 0)
    state.object.quaternion.setFromEuler(rotation)
  }
  state.object.updateMatrixWorld(true)
  state.initialized = true
  state.lastCollisionCount = collisionCount
  state.lastCollisionHits = collisionHits
  state.lastVerticalCorrection = verticalCorrection

  if (state.grounded) state.velocity.y = 0
  return {
    grounded: state.grounded,
    justLanded: !wasGrounded && state.grounded,
    justJumped,
    position: state.object.getWorldPosition(new THREE.Vector3()),
    quaternion: state.object.getWorldQuaternion(new THREE.Quaternion()),
    velocity: state.velocity.clone(),
  }
}
