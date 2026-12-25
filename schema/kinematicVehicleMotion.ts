import * as THREE from 'three'

import type { VehicleSurfaceSample } from './vehicleSurfaceSampler'

const WORLD_UP = new THREE.Vector3(0, 1, 0)
const MIN_SPEED_METERS_PER_SECOND = 0.03
const MAX_RIDE_HEIGHT_METERS = 3
const MAX_SUPPORT_SLOPE = 0.72
const MAX_CONTINUOUS_SLOPE_RATIO = 0.72
// Small authored curbs and floor seams are traversable on a road vehicle.
// Keep the fallback below a visible wheel radius while still rejecting
// broken-surface drops and walls. Runtime vehicles can refine this allowance
// from their configured wheel radius.
const MIN_SURFACE_STEP_ALLOWANCE_METERS = 0.25
const SURFACE_STEP_ALLOWANCE_WHEEL_RADIUS_RATIO = 0.75
const MAX_SURFACE_STEP_ALLOWANCE_METERS = 0.5

export type KinematicVehicleMotionState = {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  velocityWorld: THREE.Vector3
  yaw: number
  speed: number
  steering: number
  grounded: boolean
  rideHeight: number | null
}

export type KinematicVehicleSurfaceSampler = (
  x: number,
  z: number,
  preferredHeight?: number | null,
  facingYaw?: number,
) => (
  Pick<VehicleSurfaceSample, 'point' | 'normal'>
  & Partial<Pick<VehicleSurfaceSample, 'kind' | 'nodeId'>>
) | null

export type KinematicVehicleCollisionRequest = {
  fromPosition: THREE.Vector3
  toPosition: THREE.Vector3
  fromQuaternion: THREE.Quaternion
  toQuaternion: THREE.Quaternion
  width: number
  height: number
  length: number
  /** Oriented footprint fitted to the visible vehicle. */
  capsuleRadius?: number
  capsuleHalfSegmentLength?: number
}

export type KinematicVehicleCollisionResult = {
  position: THREE.Vector3
  blocked: boolean
}

export type KinematicVehicleCollisionResolver = (
  request: KinematicVehicleCollisionRequest,
) => KinematicVehicleCollisionResult

export type StepKinematicVehicleMotionOptions = {
  state: KinematicVehicleMotionState
  deltaSeconds: number
  throttle: number
  steering: number
  brake: number
  forwardSoftCap: number
  forwardHardCap: number
  reverseCap: number
  dimensions: { width: number; height: number; length: number }
  /** Maximum authored curb/seam step the vehicle can traverse in one contact. */
  surfaceStepAllowanceMeters?: number
  /** Local visual width/length used only for the solid collision footprint. */
  collisionDimensions?: { width: number; height: number; length: number }
  maxSteerDegrees?: number
  sampleSurface?: KinematicVehicleSurfaceSampler
  resolveCollision?: KinematicVehicleCollisionResolver
}

export function resolveKinematicVehicleFrontWheelSteeringAngle(options: {
  steering: number
  speed: number
  forwardHardCap: number
  maxSteerDegrees?: number
}): number {
  const maximumSteerDegrees = Number.isFinite(options.maxSteerDegrees)
    ? THREE.MathUtils.clamp(options.maxSteerDegrees ?? 26, 1, 60)
    : 26
  const speedRatio = THREE.MathUtils.clamp(
    Math.abs(options.speed) / Math.max(0.1, options.forwardHardCap),
    0,
    1,
  )
  return THREE.MathUtils.degToRad(maximumSteerDegrees)
    * THREE.MathUtils.lerp(1, 0.3, speedRatio)
    * THREE.MathUtils.clamp(options.steering, -1, 1)
}

export function resolveKinematicVehicleSurfaceStepAllowance(
  wheelRadii: readonly number[],
): number {
  let maximumWheelRadius = 0
  for (const radius of wheelRadii) {
    if (Number.isFinite(radius) && radius > maximumWheelRadius) {
      maximumWheelRadius = radius
    }
  }
  if (maximumWheelRadius <= 0) {
    return MIN_SURFACE_STEP_ALLOWANCE_METERS
  }
  return THREE.MathUtils.clamp(
    maximumWheelRadius * SURFACE_STEP_ALLOWANCE_WHEEL_RADIUS_RATIO,
    MIN_SURFACE_STEP_ALLOWANCE_METERS,
    MAX_SURFACE_STEP_ALLOWANCE_METERS,
  )
}

const VEHICLE_COLLISION_SKIN_METERS = 0.04
const MIN_VEHICLE_CAPSULE_RADIUS_METERS = 0.35

export function resolveKinematicVehicleCapsule(
  dimensions: { width: number; length: number },
  skinMeters = VEHICLE_COLLISION_SKIN_METERS,
): { radius: number; halfSegmentLength: number } {
  const skin = Math.max(0, Number.isFinite(skinMeters) ? skinMeters : 0)
  const radius = Math.max(
    MIN_VEHICLE_CAPSULE_RADIUS_METERS,
    Math.max(0, dimensions.width) * 0.5 + skin,
  )
  const halfSegmentLength = Math.max(
    0,
    Math.max(0, dimensions.length) * 0.5 + skin - radius,
  )
  return { radius, halfSegmentLength }
}

export type StepKinematicVehicleMotionResult = {
  supported: boolean
  blocked: boolean
  slopeFactor: number
  blockReason: 'unsupported-surface' | 'height-discontinuity' | 'collision' | null
  blockDetails?: {
    supportHeightDelta?: number
    maximumContinuousDelta?: number
    horizontalTravel?: number
    supportProbeCount?: number
    supportSamples?: Array<{
      kind: string | null
      nodeId: string | null
      height: number | null
      normalY: number | null
    }>
  }
}

const forwardScratch = new THREE.Vector3()
const rightScratch = new THREE.Vector3()
const supportOffsets = [
  new THREE.Vector3(),
  new THREE.Vector3(),
  new THREE.Vector3(),
  new THREE.Vector3(),
]
const supportHeights = [0, 0, 0, 0]
const averageNormalScratch = new THREE.Vector3()
const forwardProjectedScratch = new THREE.Vector3()
const rightProjectedScratch = new THREE.Vector3()
const rotationMatrixScratch = new THREE.Matrix4()
const quaternionScratch = new THREE.Quaternion()
const proposedPositionScratch = new THREE.Vector3()

function clampUnit(value: number): number {
  return Number.isFinite(value) ? THREE.MathUtils.clamp(value, -1, 1) : 0
}

function positiveFinite(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function horizontalForwardFromYaw(yaw: number, target: THREE.Vector3): THREE.Vector3 {
  return target.set(Math.cos(yaw), 0, -Math.sin(yaw))
}

function dampSignedSpeed(current: number, target: number, lambda: number, dt: number): number {
  if (Math.abs(target) <= MIN_SPEED_METERS_PER_SECOND) {
    return THREE.MathUtils.damp(current, 0, lambda, dt)
  }
  if (current !== 0 && Math.sign(current) !== Math.sign(target)) {
    return THREE.MathUtils.damp(current, 0, lambda, dt)
  }
  if (Math.abs(current) > Math.abs(target) && Math.sign(current) === Math.sign(target)) {
    return THREE.MathUtils.damp(current, target, lambda, dt)
  }
  return THREE.MathUtils.damp(current, target, lambda, dt)
}

function uphillSpeedFactor(uphillSlope: number): number {
  return THREE.MathUtils.clamp(1 - Math.max(0, uphillSlope) * 1.45, 0.35, 1)
}

function computeSupportPose(options: {
  state: KinematicVehicleMotionState
  position: THREE.Vector3
  yaw: number
  dimensions: { width: number; length: number }
  sampleSurface?: KinematicVehicleSurfaceSampler
}): {
  supported: boolean
  quaternion: THREE.Quaternion
  normal: THREE.Vector3
  supportY: number
  rideHeight: number
  supportProbeCount: number
  supportSamples: NonNullable<StepKinematicVehicleMotionResult['blockDetails']>['supportSamples']
} {
  const halfLength = Math.max(0.45, options.dimensions.length * 0.34)
  const halfWidth = Math.max(0.35, options.dimensions.width * 0.32)
  horizontalForwardFromYaw(options.yaw, forwardScratch)
  rightScratch.set(-forwardScratch.z, 0, forwardScratch.x)
  supportOffsets[0]!.copy(forwardScratch).multiplyScalar(halfLength).addScaledVector(rightScratch, -halfWidth)
  supportOffsets[1]!.copy(forwardScratch).multiplyScalar(halfLength).addScaledVector(rightScratch, halfWidth)
  supportOffsets[2]!.copy(forwardScratch).multiplyScalar(-halfLength).addScaledVector(rightScratch, -halfWidth)
  supportOffsets[3]!.copy(forwardScratch).multiplyScalar(-halfLength).addScaledVector(rightScratch, halfWidth)

  const fallbackQuaternion = quaternionScratch.setFromAxisAngle(WORLD_UP, options.yaw)
  if (!options.sampleSurface) {
    return {
      supported: true,
      quaternion: fallbackQuaternion.clone(),
      normal: new THREE.Vector3(0, 1, 0),
      supportY: options.position.y - (options.state.rideHeight ?? 0),
      rideHeight: options.state.rideHeight ?? 0,
      supportProbeCount: 0,
      supportSamples: [],
    }
  }

  let supportedCount = 0
  let maximumHeight = Number.NEGATIVE_INFINITY
  const supportSamples: NonNullable<
    NonNullable<StepKinematicVehicleMotionResult['blockDetails']>['supportSamples']
  > = []
  for (let index = 0; index < supportOffsets.length; index += 1) {
    const offset = supportOffsets[index]!
    const sample = options.sampleSurface(
      options.position.x + offset.x,
      options.position.z + offset.z,
      options.position.y,
      options.yaw,
    )
    if (!sample || !Number.isFinite(sample.point.y) || !Number.isFinite(sample.normal.y)) {
      supportSamples.push({
        kind: sample?.kind ?? null,
        nodeId: sample?.nodeId ?? null,
        height: sample && Number.isFinite(sample.point.y) ? sample.point.y : null,
        normalY: sample && Number.isFinite(sample.normal.y) ? sample.normal.y : null,
      })
      continue
    }
    supportedCount += 1
    supportHeights[index] = sample.point.y
    maximumHeight = Math.max(maximumHeight, sample.point.y)
    supportSamples.push({
      kind: sample.kind ?? null,
      nodeId: sample.nodeId ?? null,
      height: sample.point.y,
      normalY: sample.normal.y,
    })
  }

  if (supportedCount !== supportOffsets.length) {
    return {
      supported: false,
      quaternion: fallbackQuaternion.clone(),
      normal: new THREE.Vector3(0, 1, 0),
      supportY: options.position.y,
      rideHeight: options.state.rideHeight ?? 0,
      supportProbeCount: supportedCount,
      supportSamples,
    }
  }

  // A single procedural collision probe can occasionally land on a raw DEM
  // spike beside a flattened plaza/road. Do not let one isolated sample veto
  // the other three valid contacts. Find the largest height cluster that fits
  // the vehicle's physical slope envelope and replace lone outliers with its
  // median before deriving the support plane.
  const sortedHeights = supportHeights.slice().sort((left, right) => left - right)
  const supportSpread = (halfLength + halfWidth) * 2
  const supportHeightClusterTolerance = Math.max(
    0.75,
    supportSpread * MAX_SUPPORT_SLOPE,
  )
  let clusterStart = 0
  let clusterEnd = 0
  let clusterMean = Number.POSITIVE_INFINITY
  for (let start = 0; start < sortedHeights.length; start += 1) {
    let end = start
    while (
      end + 1 < sortedHeights.length
      && sortedHeights[end + 1]! - sortedHeights[start]! <= supportHeightClusterTolerance
    ) {
      end += 1
    }
    const count = end - start + 1
    let mean = 0
    for (let index = start; index <= end; index += 1) {
      mean += sortedHeights[index]!
    }
    mean /= count
    if (
      count > clusterEnd - clusterStart + 1
      || (count === clusterEnd - clusterStart + 1 && mean < clusterMean)
    ) {
      clusterStart = start
      clusterEnd = end
      clusterMean = mean
    }
  }
  const clusterCount = clusterEnd - clusterStart + 1
  if (clusterCount >= 3) {
    const clusterHeights = sortedHeights.slice(clusterStart, clusterEnd + 1)
    const clusterMedian = clusterHeights.length % 2 === 1
      ? clusterHeights[(clusterHeights.length - 1) / 2]!
      : (clusterHeights[clusterHeights.length / 2 - 1]! + clusterHeights[clusterHeights.length / 2]!) * 0.5
    for (let index = 0; index < supportHeights.length; index += 1) {
      if (Math.abs(supportHeights[index]! - clusterMedian) > supportHeightClusterTolerance) {
        supportHeights[index] = clusterMedian
      }
    }
    maximumHeight = Math.max(...supportHeights)
  }

  // Derive the contact plane from the four support heights. Per-sample
  // normals from a generated road can describe the surrounding mountainside
  // instead of the road ribbon itself and would incorrectly roll the chassis.
  const frontHeight = (supportHeights[0]! + supportHeights[1]!) * 0.5
  const rearHeight = (supportHeights[2]! + supportHeights[3]!) * 0.5
  const rightHeight = (supportHeights[1]! + supportHeights[3]!) * 0.5
  const leftHeight = (supportHeights[0]! + supportHeights[2]!) * 0.5
  const pitchSlope = THREE.MathUtils.clamp(
    (frontHeight - rearHeight) / Math.max(0.1, halfLength * 2),
    -MAX_SUPPORT_SLOPE,
    MAX_SUPPORT_SLOPE,
  )
  const rollSlope = THREE.MathUtils.clamp(
    (rightHeight - leftHeight) / Math.max(0.1, halfWidth * 2),
    -MAX_SUPPORT_SLOPE,
    MAX_SUPPORT_SLOPE,
  )
  averageNormalScratch.copy(WORLD_UP)
    .addScaledVector(forwardScratch, -pitchSlope)
    .addScaledVector(rightScratch, -rollSlope)
    .normalize()
  if (averageNormalScratch.y < Math.cos(Math.atan(MAX_SUPPORT_SLOPE))) {
    return {
      supported: false,
      quaternion: fallbackQuaternion.clone(),
      normal: averageNormalScratch.clone(),
      supportY: maximumHeight,
      rideHeight: options.state.rideHeight ?? 0,
      supportProbeCount: supportedCount,
      supportSamples,
    }
  }

  forwardProjectedScratch.copy(forwardScratch)
    .addScaledVector(averageNormalScratch, -forwardScratch.dot(averageNormalScratch))
  if (forwardProjectedScratch.lengthSq() <= 1e-8) {
    forwardProjectedScratch.copy(forwardScratch)
  } else {
    forwardProjectedScratch.normalize()
  }
  rightProjectedScratch.crossVectors(forwardProjectedScratch, averageNormalScratch).normalize()
  rotationMatrixScratch.makeBasis(forwardProjectedScratch, averageNormalScratch, rightProjectedScratch)
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(rotationMatrixScratch).normalize()

  // The controller supplies clearance from the visible model origin to its
  // lowest support geometry. Do not infer it from an authored air gap: old
  // physics scenes intentionally started above the road and relied on gravity.
  const rideHeight = THREE.MathUtils.clamp(options.state.rideHeight ?? 0, 0, MAX_RIDE_HEIGHT_METERS)
  return {
    supported: true,
    quaternion,
    normal: averageNormalScratch.clone(),
    supportY: maximumHeight,
    rideHeight,
    supportProbeCount: supportedCount,
    supportSamples,
  }
}

export function stepKinematicVehicleMotion(
  options: StepKinematicVehicleMotionOptions,
): StepKinematicVehicleMotionResult {
  const state = options.state
  const dt = THREE.MathUtils.clamp(Number.isFinite(options.deltaSeconds) ? options.deltaSeconds : 0, 0, 0.25)
  const dimensions = {
    width: positiveFinite(options.dimensions.width, 2.4),
    height: positiveFinite(options.dimensions.height, 1.4),
    length: positiveFinite(options.dimensions.length, 4.2),
  }
  if (dt <= 0) {
    return {
      supported: state.grounded,
      blocked: false,
      slopeFactor: 1,
      blockReason: null,
    }
  }

  horizontalForwardFromYaw(state.yaw, forwardScratch)
  const currentSupport = computeSupportPose({
    state,
    position: state.position,
    yaw: state.yaw,
    dimensions,
    sampleSurface: options.sampleSurface,
  })
  const uphillSlope = currentSupport.supported
    ? THREE.MathUtils.clamp(
      -(forwardScratch.x * currentSupport.normal.x + forwardScratch.z * currentSupport.normal.z),
      -MAX_SUPPORT_SLOPE,
      MAX_SUPPORT_SLOPE,
    )
    : 0
  const forwardSoftCap = positiveFinite(options.forwardSoftCap, 8.5)
  const forwardHardCap = Math.max(forwardSoftCap, positiveFinite(options.forwardHardCap, 12.5))
  const reverseCap = positiveFinite(options.reverseCap, 3)
  const throttle = clampUnit(options.throttle)
  const brake = Math.max(0, clampUnit(options.brake))

  let targetSpeed = 0
  if (throttle > 0.001) {
    targetSpeed = THREE.MathUtils.lerp(forwardSoftCap, forwardHardCap, throttle)
    targetSpeed *= uphillSpeedFactor(uphillSlope)
  } else if (throttle < -0.001) {
    targetSpeed = -reverseCap * Math.abs(throttle)
    targetSpeed *= THREE.MathUtils.lerp(1, 0.55, Math.max(0, -uphillSlope))
  }

  if (brake > 0.001) {
    state.speed = THREE.MathUtils.damp(state.speed, 0, 11 * brake, dt)
  } else if (Math.abs(throttle) > 0.001) {
    const response = state.speed !== 0 && Math.sign(state.speed) !== Math.sign(targetSpeed)
      ? 13
      : Math.abs(targetSpeed) > Math.abs(state.speed) ? 5.8 : 8.5
    state.speed = dampSignedSpeed(state.speed, targetSpeed, response, dt)
  } else {
    state.speed = THREE.MathUtils.damp(state.speed, 0, 2.8, dt)
  }
  if (Math.abs(state.speed) < MIN_SPEED_METERS_PER_SECOND) {
    state.speed = 0
  }

  const steeringTarget = clampUnit(options.steering)
  const steeringResponse = Math.abs(steeringTarget) > 0.001 ? 12 : 8
  state.steering = THREE.MathUtils.damp(state.steering, steeringTarget, steeringResponse, dt)
  if (Math.abs(state.steering) < 1e-4) {
    state.steering = 0
  }

  const effectiveSteerAngle = resolveKinematicVehicleFrontWheelSteeringAngle({
    steering: state.steering,
    speed: state.speed,
    forwardHardCap,
    maxSteerDegrees: options.maxSteerDegrees,
  })
  const wheelbase = Math.max(1.6, dimensions.length * 0.62)
  const yawRate = Math.abs(state.speed) > MIN_SPEED_METERS_PER_SECOND
    ? (state.speed / wheelbase) * Math.tan(effectiveSteerAngle)
    : 0
  const nextYaw = state.yaw + yawRate * dt
  horizontalForwardFromYaw(nextYaw, forwardScratch)

  proposedPositionScratch.copy(state.position).addScaledVector(forwardScratch, state.speed * dt)
  const proposedSupport = computeSupportPose({
    state,
    position: proposedPositionScratch,
    yaw: nextYaw,
    dimensions,
    sampleSurface: options.sampleSurface,
  })
  if (!proposedSupport.supported) {
    state.speed = 0
    state.velocityWorld.set(0, 0, 0)
    state.grounded = false
    return {
      supported: false,
      blocked: true,
      slopeFactor: uphillSpeedFactor(uphillSlope),
      blockReason: 'unsupported-surface',
      blockDetails: {
        supportProbeCount: proposedSupport.supportProbeCount,
        supportSamples: proposedSupport.supportSamples,
      },
    }
  }

  // A floor, road and the adjacent terrain can have different heights at an
  // authored edge. Treat a large instantaneous change as a broken surface
  // connection instead of teleporting the chassis onto whatever happens to be
  // sampled next. Continuous slopes still pass because their height delta is
  // proportional to horizontal travel.
  const horizontalTravel = Math.hypot(
    proposedPositionScratch.x - state.position.x,
    proposedPositionScratch.z - state.position.z,
  )
  if (currentSupport.supported) {
    const supportHeightDelta = proposedSupport.supportY - currentSupport.supportY
    const maximumContinuousDelta = Math.max(
      positiveFinite(
        options.surfaceStepAllowanceMeters,
        MIN_SURFACE_STEP_ALLOWANCE_METERS,
      ),
      horizontalTravel * MAX_CONTINUOUS_SLOPE_RATIO,
    )
    if (Math.abs(supportHeightDelta) > maximumContinuousDelta + 1e-5) {
      state.speed = 0
      state.velocityWorld.set(0, 0, 0)
      state.grounded = true
      return {
        supported: true,
        blocked: true,
        slopeFactor: uphillSpeedFactor(uphillSlope),
        blockReason: 'height-discontinuity',
        blockDetails: {
          supportHeightDelta,
          maximumContinuousDelta,
          horizontalTravel,
        },
      }
    }
  }

  proposedPositionScratch.y = proposedSupport.supportY + proposedSupport.rideHeight
  let collisionBlocked = false
  if (options.resolveCollision) {
    const collisionDimensions = options.collisionDimensions ?? dimensions
    const collisionCapsule = resolveKinematicVehicleCapsule(collisionDimensions)
    const resolved = options.resolveCollision({
      fromPosition: state.position,
      toPosition: proposedPositionScratch,
      fromQuaternion: state.quaternion,
      toQuaternion: proposedSupport.quaternion,
      ...collisionDimensions,
      capsuleRadius: collisionCapsule.radius,
      capsuleHalfSegmentLength: collisionCapsule.halfSegmentLength,
    })
    proposedPositionScratch.copy(resolved.position)
    collisionBlocked = resolved.blocked
  }

  const finalSupport = collisionBlocked
    ? computeSupportPose({
      state,
      position: proposedPositionScratch,
      yaw: nextYaw,
      dimensions,
      sampleSurface: options.sampleSurface,
    })
    : proposedSupport
  if (!finalSupport.supported) {
    state.speed = 0
    state.velocityWorld.set(0, 0, 0)
    state.grounded = false
    return {
      supported: false,
      blocked: true,
      slopeFactor: uphillSpeedFactor(uphillSlope),
      blockReason: 'unsupported-surface',
      blockDetails: {
        supportProbeCount: finalSupport.supportProbeCount,
        supportSamples: finalSupport.supportSamples,
      },
    }
  }

  proposedPositionScratch.y = finalSupport.supportY + finalSupport.rideHeight
  state.position.copy(proposedPositionScratch)
  state.quaternion.copy(finalSupport.quaternion)
  state.yaw = nextYaw
  state.grounded = true
  state.rideHeight = finalSupport.rideHeight
  state.velocityWorld.copy(forwardScratch).multiplyScalar(state.speed)
  if (collisionBlocked) {
    state.speed = 0
    state.velocityWorld.set(0, 0, 0)
  }
  return {
    supported: true,
    blocked: collisionBlocked,
    slopeFactor: uphillSpeedFactor(uphillSlope),
    blockReason: collisionBlocked ? 'collision' : null,
  }
}

export function resolveSweptKinematicVehiclePose(options: {
  request: KinematicVehicleCollisionRequest
  queryPenetrations: (position: THREE.Vector3, quaternion: THREE.Quaternion) => Array<{
    normal: THREE.Vector3
    depth: number
  }>
}): KinematicVehicleCollisionResult {
  const { request, queryPenetrations } = options
  const position = request.fromPosition.clone()
  const movement = request.toPosition.clone().sub(request.fromPosition)
  const distance = movement.length()
  if (distance <= 1e-6) {
    return { position, blocked: false }
  }

  const radius = Math.max(0.3, Math.min(request.width, request.height) * 0.45)
  // Collision proxies can be thin walls. Keep each sweep sample small enough
  // that a fast vehicle cannot jump completely across one between queries.
  const steps = Math.max(1, Math.ceil(distance / Math.max(0.08, Math.min(0.18, radius * 0.35))))
  const step = movement.multiplyScalar(1 / steps)
  let fullyBlocked = false
  for (let index = 0; index < steps; index += 1) {
    const fraction = (index + 1) / steps
    const quaternion = new THREE.Quaternion().slerpQuaternions(
      request.fromQuaternion,
      request.toQuaternion,
      fraction,
    )
    position.add(step)
    let combinedNormal = new THREE.Vector3()
    for (let iteration = 0; iteration < 3; iteration += 1) {
      const penetrations = queryPenetrations(position, quaternion)
        .filter((hit) => hit.depth > 1e-4 && Math.abs(hit.normal.y) < 0.72)
      if (!penetrations.length) {
        break
      }
      combinedNormal.set(0, 0, 0)
      for (const hit of penetrations) {
        const normal = hit.normal.clone()
        normal.y = 0
        if (normal.lengthSq() <= 1e-8) {
          continue
        }
        normal.normalize()
        position.addScaledVector(normal, hit.depth + 0.01)
        combinedNormal.add(normal)
      }
    }
    if (combinedNormal.lengthSq() > 1e-8) {
      combinedNormal.y = 0
      combinedNormal.normalize()
      const inwardDistance = step.dot(combinedNormal)
      if (inwardDistance < 0) {
        const slide = step.clone().addScaledVector(combinedNormal, -inwardDistance)
        if (slide.lengthSq() > 1e-6) {
          // Keep the tangential component. The next frame still attempts the
          // original heading, so the obstacle continuously redirects motion
          // along its surface without applying a bounce impulse.
          step.copy(slide)
        } else {
          step.set(0, 0, 0)
          fullyBlocked = true
        }
      } else {
        step.set(0, 0, 0)
        fullyBlocked = true
      }
    }
  }
  return { position, blocked: fullyBlocked }
}
