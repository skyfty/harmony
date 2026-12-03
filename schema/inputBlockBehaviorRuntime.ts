import type { InputBlockBehaviorParams } from './core'

export const DEFAULT_INPUT_BLOCK_DURATION_SECONDS = 2

export function normalizeInputBlockDuration(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return 0
  }
  return Math.max(0, numeric)
}

export function normalizeInputBlockBehaviorParams(
  value: Partial<InputBlockBehaviorParams> | null | undefined,
): InputBlockBehaviorParams {
  return {
    durationSeconds: normalizeInputBlockDuration(value?.durationSeconds),
  }
}

/**
 * Tracks the absolute end of the current local-input block. Timing is supplied
 * by the host so the state is deterministic and never survives a scene reload.
 */
export class InputBlockRuntime {
  private deadlineMs = 0

  block(durationSeconds: unknown, nowMs: number): number {
    const normalizedNow = Number.isFinite(nowMs) ? nowMs : 0
    const durationMs = normalizeInputBlockDuration(durationSeconds) * 1000
    if (durationMs <= 0) {
      return Math.max(this.deadlineMs, normalizedNow)
    }
    this.deadlineMs = Math.max(this.deadlineMs, normalizedNow + durationMs)
    return this.deadlineMs
  }

  isBlocked(nowMs: number): boolean {
    if (!Number.isFinite(nowMs)) {
      return this.deadlineMs > 0
    }
    return nowMs < this.deadlineMs
  }

  getDeadlineMs(): number {
    return this.deadlineMs
  }

  reset(): void {
    this.deadlineMs = 0
  }
}
