export type VehicleHeadingUpdateReason = 'changed' | 'unchanged' | 'throttled'

export interface VehicleHeadingUpdateInput {
  currentHeading: number
  nextHeading: number
  lastCommitAtMs: number
  nowMs: number
  epsilonDegrees?: number
  intervalMs?: number
}

export interface VehicleHeadingUpdateDecision {
  normalizedHeading: number
  reason: VehicleHeadingUpdateReason
}

export interface SceneCompassHeadingInput {
  vehicleSubjectActive: boolean
  vehicleHeadingDegrees?: number | null
  characterControlActive: boolean
  characterHeadingDegrees?: number | null
  northDirectionAngleDegrees?: number | null
}

function normalizeHeadingDegrees(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return ((value % 360) + 360) % 360
}

function isHeadingCloseDegrees(current: number, next: number, epsilon: number): boolean {
  const normalizedCurrent = normalizeHeadingDegrees(current)
  const normalizedNext = normalizeHeadingDegrees(next)
  const delta = Math.abs(normalizedCurrent - normalizedNext)
  return Math.min(delta, 360 - delta) <= epsilon
}

/**
 * Keeps a visual heading continuous across the 0/360 boundary.
 *
 * CSS rotates between the numeric values it receives. Passing normalized
 * values makes 359 -> 0 look like a -359 degree turn, so the pointer spins
 * backwards around the dial. Accumulating the shortest signed delta instead
 * makes the same turn 359 -> 360 and keeps the CSS transition on that arc.
 */
export function resolveContinuousHeadingDegrees(
  currentDisplayHeadingDegrees: number,
  nextHeadingDegrees: number,
): number {
  const currentHeading = Number.isFinite(currentDisplayHeadingDegrees)
    ? currentDisplayHeadingDegrees
    : 0
  let delta = normalizeHeadingDegrees(nextHeadingDegrees) - normalizeHeadingDegrees(currentHeading)
  if (delta > 180) {
    delta -= 360
  } else if (delta < -180) {
    delta += 360
  }
  return currentHeading + delta
}

export function resolveVehicleHeadingUpdate(
  input: VehicleHeadingUpdateInput,
): VehicleHeadingUpdateDecision {
  const normalizedHeading = normalizeHeadingDegrees(input.nextHeading)
  const epsilonDegrees = Math.max(0, input.epsilonDegrees ?? 0.25)
  const intervalMs = Math.max(0, input.intervalMs ?? 50)
  if (isHeadingCloseDegrees(input.currentHeading, normalizedHeading, epsilonDegrees)) {
    return { normalizedHeading, reason: 'unchanged' }
  }
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : 0
  if (
    input.lastCommitAtMs > 0
    && Number.isFinite(input.lastCommitAtMs)
    && nowMs - input.lastCommitAtMs < intervalMs
  ) {
    return { normalizedHeading, reason: 'throttled' }
  }
  return { normalizedHeading, reason: 'changed' }
}

/**
 * Resolves the single heading written to the compass on a frame.
 *
 * A controllable vehicle runtime can exist in a scene without that vehicle
 * being the active subject. Its missing telemetry must not replace the
 * heading of a character that the user is currently controlling.
 */
export function resolveSceneCompassHeadingDegrees(
  input: SceneCompassHeadingInput,
): number {
  let headingDegrees = 0
  if (input.vehicleSubjectActive) {
    headingDegrees = Number.isFinite(input.vehicleHeadingDegrees ?? NaN)
      ? input.vehicleHeadingDegrees as number
      : 0
  } else if (
    input.characterControlActive
    && Number.isFinite(input.characterHeadingDegrees ?? NaN)
  ) {
    headingDegrees = input.characterHeadingDegrees as number
  }

  const northDirectionAngleDegrees = Number.isFinite(input.northDirectionAngleDegrees ?? NaN)
    ? input.northDirectionAngleDegrees as number
    : 0
  return normalizeHeadingDegrees(headingDegrees - northDirectionAngleDegrees)
}
