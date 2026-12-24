import * as THREE from 'three'

import type { VehicleSurfaceSample } from './vehicleSurfaceSampler'

const WORLD_UP = new THREE.Vector3(0, 1, 0)
const MIN_SPEED_METERS_PER_SECOND = 0.03
const MAX_RIDE_HEIGHT_METERS = 3
const MAX_SUPPORT_SLOPE = 0.72
const MAX_CONTINUOUS_SLOPE_RATIO = 0.72
const MIN_SURFACE_STEP_ALLOWANCE_METERS = 0.08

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
) => Pick<VehicleSurfaceSample, 'point' | 'normal'> | null

export type KinematicVehicleCollisionRequest = {
  fromPosition: THREE.Vector3
  toPosition: THREE.Vector3
  fromQuaternion: THREE.Quaternion
  toQuaternion: THREE.Quaternion
  width: number
  height: number
  length: number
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
  sampleSurface?: KinematicVehicleSurfaceSampler
  resolveCollision?: KinematicVehicleCollisionResolver
}

export type StepKinematicVehicleMotionResult = {
  supported: boolean
  blocked: boolean
  slopeFactor: number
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

function positiveFinite(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback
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
    }
  }

  let supportedCount = 0
  let maximumHeight = Number.NEGATIVE_INFINITY
  for (let index = 0; index < supportOffsets.length; index += 1) {
    const offset = supportOffsets[index]!
    const sample = options.sampleSurface(
      options.position.x + offset.x,
      options.position.z + offset.z,
      options.position.y,
      options.yaw,
    )
    if (!sample || !Number.isFinite(sample.point.y) || !Number.isFinite(sample.normal.y)) {
      continue
    }
    supportedCount += 1
    supportHeights[index] = sample.point.y
    maximumHeight = Math.max(maximumHeight, sample.point.y)
  }

  if (supportedCount !== supportOffsets.length) {
    return {
      supported: false,
      quaternion: fallbackQuaternion.clone(),
      normal: new THREE.Vector3(0, 1, 0),
      supportY: options.position.y,
      rideHeight: options.state.rideHeight ?? 0,
    }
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
    return { supported: state.grounded, blocked: false, slopeFactor: 1 }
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

  const speedRatio = THREE.MathUtils.clamp(Math.abs(state.speed) / forwardHardCap, 0, 1)
  const maximumSteerAngle = THREE.MathUtils.degToRad(26)
  const effectiveSteerAngle = maximumSteerAngle
    * THREE.MathUtils.lerp(1, 0.3, speedRatio)
    * state.steering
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
    return { supported: false, blocked: true, slopeFactor: uphillSpeedFactor(uphillSlope) }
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
      MIN_SURFACE_STEP_ALLOWANCE_METERS,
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
      }
    }
  }

  proposedPositionScratch.y = proposedSupport.supportY + proposedSupport.rideHeight
  let collisionBlocked = false
  if (options.resolveCollision) {
    const resolved = options.resolveCollision({
      fromPosition: state.position,
      toPosition: proposedPositionScratch,
      fromQuaternion: state.quaternion,
      toQuaternion: proposedSupport.quaternion,
      ...dimensions,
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
    return { supported: false, blocked: true, slopeFactor: uphillSpeedFactor(uphillSlope) }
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
