import { rotateVectorByQuaternion } from './worldMath'
import type {
  PhysicsCharacterDesc,
  PhysicsCharacterGait,
  PhysicsQuaternion,
} from './types'

export type PhysicsCharacterMotorGroundProbe = {
  hit: boolean
  distance: number
  normalY: number
  normal?: [number, number, number]
}

export type PhysicsCharacterMotorState = {
  grounded: boolean
  jumpBuffered: boolean
  verticalVelocity: number
  yaw: number
  coyoteTimeRemaining: number
  horizontalVelocityX: number
  horizontalVelocityZ: number
}

export type PhysicsCharacterMotorInput = {
  moveX: number
  moveZ: number
  yaw?: number | null
  turnRateRadiansPerSecond?: number | null
  jump: boolean
  gait?: PhysicsCharacterGait
  speedScale?: number
  crouch: boolean
  interact?: boolean
  deltaSeconds: number
  gravityY: number
  probe: PhysicsCharacterMotorGroundProbe
  contactNormalY?: number | null
  contactNormal?: [number, number, number] | null
}

export type PhysicsCharacterMotorStepResult = {
  yaw: number
  grounded: boolean
  probeGrounded: boolean
  contactGrounded: boolean
  groundNormal: [number, number, number] | null
  linearVelocity: [number, number, number]
}

const COYOTE_TIME_SECONDS = 0.12
const GROUND_PROBE_EPSILON = 0.08
const GROUND_SNAP_DISTANCE = 0.18
const GROUND_STICK_VELOCITY = -2
const DEFAULT_TURN_RATE_RADIANS_PER_SECOND = Number.POSITIVE_INFINITY
const GROUND_ACCELERATION_RATE = 4
const GROUND_DECELERATION_RATE = 6
const AIR_ACCELERATION_RATE = 2
const AIR_DECELERATION_RATE = 1.5
const ANALOG_WALK_THRESHOLD = 0.5

export function createPhysicsCharacterMotorState(initialYaw = Math.PI): PhysicsCharacterMotorState {
  return {
    grounded: false,
    jumpBuffered: false,
    verticalVelocity: 0,
    yaw: initialYaw,
    coyoteTimeRemaining: 0,
    horizontalVelocityX: 0,
    horizontalVelocityZ: 0,
  }
}

export function resolvePhysicsCharacterMotorYawFromWorldQuaternion(
  quaternion: PhysicsQuaternion | { x?: number; y?: number; z?: number; w?: number } | null | undefined,
  forwardAxis: PhysicsCharacterDesc['forwardAxis'],
): number {
  const localForward = resolveCharacterLocalForwardVector(forwardAxis)
  const worldForward = rotateVectorByQuaternion(localForward, quaternion)
  const horizontalLength = Math.hypot(worldForward[0], worldForward[2])
  if (!(horizontalLength > 1e-6)) {
    return Math.PI
  }
  return Math.atan2(worldForward[0], worldForward[2])
}

// The character motor expresses movement direction as (sin(yaw), 0, cos(yaw)).
// A body whose local forward axis is not +Z must be rotated by this offset so
// that its authored forward axis points along the movement direction.
export function resolveCharacterForwardAxisYawOffset(forwardAxis: PhysicsCharacterDesc['forwardAxis']): number {
  switch (forwardAxis) {
    case '-x':
      return Math.PI * 0.5
    case '+z':
      return 0
    case '-z':
      return Math.PI
    case '+x':
    default:
      return -Math.PI * 0.5
  }
}

export function stepPhysicsCharacterMotor(
  desc: PhysicsCharacterDesc,
  state: PhysicsCharacterMotorState,
  input: PhysicsCharacterMotorInput,
): PhysicsCharacterMotorStepResult {
  const deltaSeconds = Number.isFinite(input.deltaSeconds) ? Math.max(0, input.deltaSeconds) : 0
  const slopeLimitRadians = (Math.max(0, Math.min(89, desc.slopeLimitDegrees)) * Math.PI) / 180
  const minGroundNormalY = Math.cos(slopeLimitRadians)
  const probeGrounded = input.probe.hit
    && input.probe.distance <= (Math.max(0.01, desc.stepHeight) + GROUND_PROBE_EPSILON)
    && input.probe.normalY >= minGroundNormalY
  const contactGrounded = Number.isFinite(input.contactNormalY ?? NaN)
    ? (input.contactNormalY as number) >= minGroundNormalY
    : false
  const grounded = probeGrounded || contactGrounded
  const groundNormal = resolveGroundNormal(input, probeGrounded, contactGrounded)

  if (typeof input.yaw === 'number' && Number.isFinite(input.yaw)) {
    const turnRate = Number.isFinite(input.turnRateRadiansPerSecond ?? NaN)
      ? Math.max(0, input.turnRateRadiansPerSecond as number)
      : DEFAULT_TURN_RATE_RADIANS_PER_SECOND
    const yawDelta = resolveShortestAngleDelta(state.yaw, input.yaw)
    state.yaw += Math.sign(yawDelta) * Math.min(Math.abs(yawDelta), turnRate * deltaSeconds)
    state.yaw = normalizeYaw(state.yaw)
  }
  if (grounded) {
    state.coyoteTimeRemaining = COYOTE_TIME_SECONDS
    if (state.verticalVelocity < 0) {
      state.verticalVelocity = 0
    }
  } else if (deltaSeconds > 0) {
    state.coyoteTimeRemaining = Math.max(0, state.coyoteTimeRemaining - deltaSeconds)
  }

  const movementMagnitude = Math.min(1, Math.hypot(input.moveX, input.moveZ))
  const speed = resolveCharacterSpeed(desc, movementMagnitude, input)
  const forwardX = Math.sin(state.yaw)
  const forwardZ = Math.cos(state.yaw)
  const rightX = -forwardZ
  const rightZ = forwardX
  let planarX = forwardX * input.moveZ + rightX * input.moveX
  let planarZ = forwardZ * input.moveZ + rightZ * input.moveX
  const planarLength = Math.hypot(planarX, planarZ)
  if (planarLength > 1e-6) {
    planarX /= planarLength
    planarZ /= planarLength
    if (grounded && groundNormal) {
      const projected = projectDirectionOntoGround([planarX, 0, planarZ], groundNormal)
      const projectedLength = Math.hypot(projected[0], projected[1], projected[2])
      if (projectedLength > 1e-6) {
        planarX = projected[0] / projectedLength
        planarZ = projected[2] / projectedLength
      }
    }
    planarX *= speed
    planarZ *= speed
  } else {
    planarX = 0
    planarZ = 0
  }

  if (!grounded && desc.airControl < 1) {
    const airControl = Math.max(0, Math.min(1, desc.airControl))
    planarX *= airControl
    planarZ *= airControl
  }

  const smoothedHorizontalVelocity = resolveSmoothedHorizontalVelocity(
    [state.horizontalVelocityX, state.horizontalVelocityZ],
    [planarX, planarZ],
    grounded ? GROUND_ACCELERATION_RATE : AIR_ACCELERATION_RATE,
    grounded ? GROUND_DECELERATION_RATE : AIR_DECELERATION_RATE,
    deltaSeconds,
  )
  planarX = smoothedHorizontalVelocity[0]
  planarZ = smoothedHorizontalVelocity[1]
  state.horizontalVelocityX = planarX
  state.horizontalVelocityZ = planarZ
  const slopeVelocityY = grounded
    && !state.jumpBuffered
    && groundNormal
    && Math.abs(groundNormal[1]) > 1e-4
    ? -(groundNormal[0] * planarX + groundNormal[2] * planarZ) / groundNormal[1]
    : 0

  if (input.jump && (grounded || state.coyoteTimeRemaining > 0)) {
    state.verticalVelocity = Math.max(0, desc.jumpImpulse)
    state.coyoteTimeRemaining = 0
    state.jumpBuffered = true
  } else {
    state.jumpBuffered = false
  }

  if (!grounded && deltaSeconds > 0) {
    state.verticalVelocity += input.gravityY * deltaSeconds
  } else if (grounded && !state.jumpBuffered) {
    state.verticalVelocity = Math.min(0, state.verticalVelocity)
    if (probeGrounded && input.probe.distance <= GROUND_SNAP_DISTANCE) {
      state.verticalVelocity = Math.min(0, Math.max(state.verticalVelocity, GROUND_STICK_VELOCITY))
    }
  }

  state.grounded = grounded && !state.jumpBuffered
  return {
    yaw: state.yaw,
    grounded: state.grounded,
    probeGrounded,
    contactGrounded,
    groundNormal,
    linearVelocity: [planarX, state.verticalVelocity + slopeVelocityY, planarZ],
  }
}

function resolveSmoothedHorizontalVelocity(
  currentVelocity: [number, number],
  targetVelocity: [number, number],
  accelerationRate: number,
  decelerationRate: number,
  deltaSeconds: number,
): [number, number] {
  if (!(deltaSeconds > 0)) {
    return [targetVelocity[0], targetVelocity[1]]
  }
  const currentSpeed = Math.hypot(currentVelocity[0], currentVelocity[1])
  const targetSpeed = Math.hypot(targetVelocity[0], targetVelocity[1])
  const isReversing = currentSpeed > 1e-6
    && targetSpeed > 1e-6
    && currentVelocity[0] * targetVelocity[0] + currentVelocity[1] * targetVelocity[1] < 0
  const isAccelerating = targetSpeed > currentSpeed && !isReversing
  const rate = isAccelerating ? accelerationRate : decelerationRate
  const alpha = 1 - Math.exp(-rate * deltaSeconds)
  const nextX = currentVelocity[0] + (targetVelocity[0] - currentVelocity[0]) * alpha
  const nextZ = currentVelocity[1] + (targetVelocity[1] - currentVelocity[1]) * alpha
  const nextSpeed = Math.hypot(nextX, nextZ)
  const maxSpeed = Math.max(currentSpeed, targetSpeed)
  if (nextSpeed > maxSpeed && nextSpeed > 1e-6) {
    const scale = maxSpeed / nextSpeed
    return [nextX * scale, nextZ * scale]
  }
  return [nextX, nextZ]
}

function resolveShortestAngleDelta(current: number, target: number): number {
  return normalizeYaw(target - current)
}

function normalizeYaw(value: number): number {
  return ((value + Math.PI) % (Math.PI * 2) + (Math.PI * 2)) % (Math.PI * 2) - Math.PI
}

function resolveCharacterSpeed(
  desc: PhysicsCharacterDesc,
  movementMagnitude: number,
  input: Pick<PhysicsCharacterMotorInput, 'crouch' | 'gait' | 'speedScale'>,
): number {
  if (movementMagnitude <= 0.05) {
    return 0
  }
  let baseSpeed = 0
  if (input.crouch) {
    baseSpeed = Math.max(0, desc.walkSpeed * 0.4)
  } else {
    switch (input.gait) {
      case 'walk':
        baseSpeed = Math.max(0, desc.walkSpeed)
        break
      case 'run':
        baseSpeed = Math.max(0, desc.runSpeed)
        break
      default: {
        const normalizedMagnitude = Math.min(1, Math.max(0, movementMagnitude))
        if (normalizedMagnitude <= ANALOG_WALK_THRESHOLD) {
          baseSpeed = Math.max(0, desc.walkSpeed * normalizedMagnitude / ANALOG_WALK_THRESHOLD)
        } else {
          const blend = (normalizedMagnitude - ANALOG_WALK_THRESHOLD)
            / (1 - ANALOG_WALK_THRESHOLD)
          baseSpeed = Math.max(0, desc.walkSpeed + (desc.runSpeed - desc.walkSpeed) * blend)
        }
        break
      }
    }
  }
  const speedScale = typeof input.speedScale === 'number' && Number.isFinite(input.speedScale)
    ? Math.max(0, input.speedScale)
    : 1
  return baseSpeed * speedScale
}

function resolveGroundNormal(
  input: Pick<PhysicsCharacterMotorInput, 'probe' | 'contactNormal'>,
  probeGrounded: boolean,
  contactGrounded: boolean,
): [number, number, number] | null {
  if (probeGrounded && Array.isArray(input.probe.normal)) {
    const normalizedProbeNormal = normalizeVector(input.probe.normal)
    if (normalizedProbeNormal[1] > 1e-4) {
      return normalizedProbeNormal
    }
  }
  if (contactGrounded && Array.isArray(input.contactNormal)) {
    const normalizedContactNormal = normalizeVector(input.contactNormal)
    if (normalizedContactNormal[1] > 1e-4) {
      return normalizedContactNormal
    }
  }
  return null
}

function projectDirectionOntoGround(
  direction: [number, number, number],
  normal: [number, number, number],
): [number, number, number] {
  const dot = direction[0] * normal[0] + direction[1] * normal[1] + direction[2] * normal[2]
  return [
    direction[0] - normal[0] * dot,
    direction[1] - normal[1] * dot,
    direction[2] - normal[2] * dot,
  ]
}

function normalizeVector(vector: [number, number, number]): [number, number, number] {
  const length = Math.hypot(vector[0], vector[1], vector[2])
  if (!(length > 1e-6)) {
    return [0, 1, 0]
  }
  return [vector[0] / length, vector[1] / length, vector[2] / length]
}

function resolveCharacterLocalForwardVector(forwardAxis: PhysicsCharacterDesc['forwardAxis']): [number, number, number] {
  switch (forwardAxis) {
    case '-x':
      return [-1, 0, 0]
    case '+z':
      return [0, 0, 1]
    case '-z':
      return [0, 0, -1]
    case '+x':
    default:
      return [1, 0, 0]
  }
}
