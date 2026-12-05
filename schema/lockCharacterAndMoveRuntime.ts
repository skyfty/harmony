import type { LockCharacterAndMoveBehaviorParams } from './core'

export const DEFAULT_LOCK_CHARACTER_AND_MOVE_DURATION_SECONDS = 10

export function normalizeLockCharacterAndMoveDuration(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return DEFAULT_LOCK_CHARACTER_AND_MOVE_DURATION_SECONDS
  }
  return Math.max(0, numeric)
}

function normalizeNodeId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length ? trimmed : null
}

export function normalizeLockCharacterAndMoveBehaviorParams(
  value: Partial<LockCharacterAndMoveBehaviorParams> | null | undefined,
): LockCharacterAndMoveBehaviorParams {
  return {
    durationSeconds: normalizeLockCharacterAndMoveDuration(value?.durationSeconds),
    targetNodeId: normalizeNodeId(value?.targetNodeId),
    releaseAnimationTargetNodeId: normalizeNodeId(value?.releaseAnimationTargetNodeId),
  }
}

type CharacterControlLockEntry = {
  token: string
  deadlineMs: number
}

/**
 * Tracks character-only control locks independently from full gameplay input
 * blocking. The host owns timers; this class only records deterministic
 * deadlines and supports overlapping sequences.
 */
export class CharacterControlLockRuntime {
  private readonly entriesBySequenceId = new Map<string, CharacterControlLockEntry>()

  block(
    sequenceId: string,
    token: string,
    durationSeconds: unknown,
    nowMs: number,
  ): number {
    const normalizedNow = Number.isFinite(nowMs) ? nowMs : 0
    const durationMs = normalizeLockCharacterAndMoveDuration(durationSeconds) * 1000
    const deadlineMs = Math.max(normalizedNow, normalizedNow + durationMs)
    this.entriesBySequenceId.set(sequenceId, {
      token,
      deadlineMs,
    })
    return deadlineMs
  }

  getDeadlineMs(sequenceId: string): number | null {
    return this.entriesBySequenceId.get(sequenceId)?.deadlineMs ?? null
  }

  isSequenceActive(sequenceId: string, nowMs: number): boolean {
    const entry = this.entriesBySequenceId.get(sequenceId)
    if (!entry) {
      return false
    }
    if (Number.isFinite(nowMs) && nowMs < entry.deadlineMs) {
      return true
    }
    this.entriesBySequenceId.delete(sequenceId)
    return false
  }

  isBlocked(nowMs: number): boolean {
    const expired: string[] = []
    let blocked = false
    this.entriesBySequenceId.forEach((entry, sequenceId) => {
      if (Number.isFinite(nowMs) && nowMs < entry.deadlineMs) {
        blocked = true
      } else {
        expired.push(sequenceId)
      }
    })
    expired.forEach((sequenceId) => this.entriesBySequenceId.delete(sequenceId))
    return blocked
  }

  hasActiveSequence(sequenceId: string): boolean {
    return this.entriesBySequenceId.has(sequenceId)
  }

  release(sequenceId: string): void {
    this.entriesBySequenceId.delete(sequenceId)
  }

  reset(): void {
    this.entriesBySequenceId.clear()
  }
}
