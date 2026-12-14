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
