export type AutoTourNoticePhase = 'started' | 'completed'

export type AutoTourNoticeContent = {
  eyebrow: string
  title: string
  status: string
  message: string
}

export type AutoTourNotice = AutoTourNoticeContent & {
  phase: AutoTourNoticePhase
  sessionId: number
  durationMs: number
}

export const DEFAULT_AUTO_TOUR_NOTICE_DURATION_MS = 2500

const AUTO_TOUR_NOTICE_CONTENT: Record<AutoTourNoticePhase, AutoTourNoticeContent> = {
  started: {
    eyebrow: '开始',
    title: '自动导览',
    status: '导览已开始',
    message: '自动导览已开始',
  },
  completed: {
    eyebrow: '到达',
    title: '到达目的地',
    status: '导览已结束',
    message: '已到达目的地，导览已结束',
  },
}

export function resolveAutoTourNoticeContent(
  phase: AutoTourNoticePhase,
): AutoTourNoticeContent {
  return { ...AUTO_TOUR_NOTICE_CONTENT[phase] }
}

/**
 * Keeps transient tour feedback tied to one accepted tour session. Runtime
 * callbacks are allowed to arrive after a replacement tour has started; the
 * session check prevents those callbacks from completing the newer tour.
 */
export class AutoTourNoticeTracker {
  private readonly activeSessionIds = new Map<string, number>()
  private nextSessionId = 1

  begin(key: string): AutoTourNotice {
    const normalizedKey = normalizeKey(key)
    const sessionId = this.nextSessionId++
    this.activeSessionIds.set(normalizedKey, sessionId)
    return createNotice('started', sessionId)
  }

  complete(key: string, sessionId?: number): AutoTourNotice | null {
    const normalizedKey = normalizeKey(key)
    const activeSessionId = this.activeSessionIds.get(normalizedKey)
    if (
      activeSessionId === undefined
      || (sessionId !== undefined && activeSessionId !== sessionId)
    ) {
      return null
    }
    this.activeSessionIds.delete(normalizedKey)
    return createNotice('completed', activeSessionId)
  }

  cancel(key: string, sessionId?: number): void {
    const normalizedKey = normalizeKey(key)
    const activeSessionId = this.activeSessionIds.get(normalizedKey)
    if (
      activeSessionId === undefined
      || (sessionId !== undefined && activeSessionId !== sessionId)
    ) {
      return
    }
    this.activeSessionIds.delete(normalizedKey)
  }

  clear(): void {
    this.activeSessionIds.clear()
  }

  getSessionId(key: string): number | null {
    return this.activeSessionIds.get(normalizeKey(key)) ?? null
  }
}

function normalizeKey(key: string): string {
  return key.trim() || 'default'
}

function createNotice(phase: AutoTourNoticePhase, sessionId: number): AutoTourNotice {
  return {
    ...resolveAutoTourNoticeContent(phase),
    phase,
    sessionId,
    durationMs: DEFAULT_AUTO_TOUR_NOTICE_DURATION_MS,
  }
}
