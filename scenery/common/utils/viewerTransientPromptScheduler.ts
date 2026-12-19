import type { AutoTourNotice } from '@harmony/schema/autoTourNotice'

export type ViewerTransientPromptKind = 'punch' | 'tour-start' | 'tour-complete'

export type ViewerTransientPrompt = {
  id: number
  kind: ViewerTransientPromptKind
  eyebrow: string
  title: string
  status: string
  message: string
  durationMs: number
  sessionId: number | null
}

export type ViewerPunchPromptInput = {
  eyebrow: string
  title: string
  status: string
  message: string
  durationMs: number
}

export interface ViewerTransientPromptTimerHost {
  now: () => number
  schedule: (callback: () => void, delayMs: number) => unknown
  cancel: (handle: unknown) => void
}

type ScheduledTourPrompt = {
  prompt: ViewerTransientPrompt
  readyAtMs: number
}

const TOUR_ARRIVAL_ARBITRATION_MS = 150

function createDefaultTimerHost(): ViewerTransientPromptTimerHost {
  return {
    now: () => Date.now(),
    schedule: (callback, delayMs) => setTimeout(callback, delayMs),
    cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }
}

function normalizeContent(value: string): string {
  return typeof value === 'string' ? value.trim() : ''
}

export class ViewerTransientPromptScheduler {
  private readonly timerHost: ViewerTransientPromptTimerHost
  private readonly onChange?: (prompt: ViewerTransientPrompt | null) => void
  private activePrompt: ViewerTransientPrompt | null = null
  private pendingArrival: ScheduledTourPrompt | null = null
  private pendingStart: ViewerTransientPrompt | null = null
  private displayTimer: unknown = null
  private wakeTimer: unknown = null
  private behaviorBubbleBlocked = false
  private nextPromptId = 1

  constructor(options: {
    timerHost?: ViewerTransientPromptTimerHost
    onChange?: (prompt: ViewerTransientPrompt | null) => void
    behaviorBubbleBlocked?: boolean
  } = {}) {
    this.timerHost = options.timerHost ?? createDefaultTimerHost()
    this.onChange = options.onChange
    this.behaviorBubbleBlocked = options.behaviorBubbleBlocked === true
  }

  getActivePrompt(): ViewerTransientPrompt | null {
    return this.activePrompt
  }

  submitPunch(input: ViewerPunchPromptInput): void {
    const durationMs = Number.isFinite(input.durationMs)
      ? Math.max(0, input.durationMs)
      : 0
    if (durationMs <= 0) {
      if (this.activePrompt?.kind === 'punch') {
        this.stopDisplayTimer()
        this.activePrompt = null
        this.advanceAfterActiveCleared()
      }
      return
    }
    const prompt = this.createPrompt({
      kind: 'punch',
      eyebrow: normalizeContent(input.eyebrow),
      title: normalizeContent(input.title),
      status: normalizeContent(input.status),
      message: normalizeContent(input.message),
      durationMs,
      sessionId: null,
    })
    const active = this.activePrompt
    if (active?.kind === 'tour-start') {
      this.pendingStart = active
    } else if (active?.kind === 'tour-complete') {
      this.pendingArrival = {
        prompt: active,
        readyAtMs: this.timerHost.now(),
      }
    }
    this.stopDisplayTimer()
    this.activePrompt = prompt
    this.activatePrompt(prompt)
  }

  submitTourNotice(notice: AutoTourNotice): void {
    if (!notice || !(notice.durationMs > 0)) {
      return
    }
    const prompt = this.createPrompt({
      kind: notice.phase === 'completed' ? 'tour-complete' : 'tour-start',
      eyebrow: normalizeContent(notice.eyebrow),
      title: normalizeContent(notice.title),
      status: normalizeContent(notice.status),
      message: normalizeContent(notice.message),
      durationMs: Math.max(0, notice.durationMs),
      sessionId: notice.sessionId,
    })

    this.clearTourPrompts()
    if (prompt.kind === 'tour-start') {
      this.pendingStart = prompt
    } else {
      this.pendingArrival = {
        prompt,
        readyAtMs: this.timerHost.now() + TOUR_ARRIVAL_ARBITRATION_MS,
      }
    }
    if (!this.activePrompt) {
      this.advanceAfterActiveCleared()
    }
  }

  cancelTour(sessionId?: number): void {
    const matches = (prompt: ViewerTransientPrompt): boolean => (
      prompt.sessionId !== null
      && (sessionId === undefined || prompt.sessionId === sessionId)
    )
    let changed = false
    if (this.activePrompt && matches(this.activePrompt)) {
      this.stopDisplayTimer()
      this.activePrompt = null
      changed = true
    }
    if (this.pendingStart && matches(this.pendingStart)) {
      this.pendingStart = null
      changed = true
    }
    if (this.pendingArrival && matches(this.pendingArrival.prompt)) {
      this.pendingArrival = null
      changed = true
    }
    if (changed) {
      this.advanceAfterActiveCleared()
    }
  }

  setBehaviorBubbleBlocked(blocked: boolean): void {
    const nextBlocked = blocked === true
    if (nextBlocked === this.behaviorBubbleBlocked) {
      return
    }
    this.behaviorBubbleBlocked = nextBlocked
    if (nextBlocked) {
      if (this.activePrompt?.kind === 'punch') {
        this.stopDisplayTimer()
        this.activePrompt = null
        this.notify()
        return
      }
      if (this.activePrompt?.kind === 'tour-start') {
        this.pendingStart = this.activePrompt
        this.stopDisplayTimer()
        this.activePrompt = null
        this.notify()
        return
      }
      if (this.activePrompt?.kind === 'tour-complete') {
        this.pendingArrival = {
          prompt: this.activePrompt,
          readyAtMs: this.timerHost.now(),
        }
        this.stopDisplayTimer()
        this.activePrompt = null
        this.notify()
        return
      }
      return
    }
    if (!this.activePrompt) {
      this.advanceAfterActiveCleared()
    }
  }

  clear(): void {
    this.stopDisplayTimer()
    this.stopWakeTimer()
    const hadPrompt = this.activePrompt !== null
      || this.pendingStart !== null
      || this.pendingArrival !== null
    this.activePrompt = null
    this.pendingStart = null
    this.pendingArrival = null
    if (hadPrompt) {
      this.notify()
    }
  }

  private createPrompt(
    prompt: Omit<ViewerTransientPrompt, 'id'>,
  ): ViewerTransientPrompt {
    return {
      ...prompt,
      id: this.nextPromptId++,
    }
  }

  private clearTourPrompts(): void {
    if (this.activePrompt && this.activePrompt.kind !== 'punch') {
      this.stopDisplayTimer()
      this.activePrompt = null
      this.notify()
    }
    this.pendingStart = null
    this.pendingArrival = null
    this.stopWakeTimer()
  }

  private activatePrompt(prompt: ViewerTransientPrompt): void {
    this.stopDisplayTimer()
    this.activePrompt = prompt
    this.notify()
    const promptId = prompt.id
    this.displayTimer = this.timerHost.schedule(() => {
      this.displayTimer = null
      if (this.activePrompt?.id !== promptId) {
        return
      }
      this.activePrompt = null
      this.advanceAfterActiveCleared()
    }, prompt.durationMs)
  }

  private advanceAfterActiveCleared(): void {
    this.stopWakeTimer()
    if (this.activePrompt) {
      return
    }
    if (this.pendingArrival && !this.behaviorBubbleBlocked) {
      const remainingMs = this.pendingArrival.readyAtMs - this.timerHost.now()
      if (remainingMs > 0) {
        this.wakeTimer = this.timerHost.schedule(() => {
          this.wakeTimer = null
          this.advanceAfterActiveCleared()
        }, remainingMs)
        this.notify()
        return
      }
      const pending = this.pendingArrival
      this.pendingArrival = null
      this.activatePrompt(pending.prompt)
      return
    }
    if (this.pendingStart && !this.behaviorBubbleBlocked) {
      const pending = this.pendingStart
      this.pendingStart = null
      this.activatePrompt(pending)
      return
    }
    this.notify()
  }

  private stopDisplayTimer(): void {
    if (this.displayTimer !== null) {
      this.timerHost.cancel(this.displayTimer)
      this.displayTimer = null
    }
  }

  private stopWakeTimer(): void {
    if (this.wakeTimer !== null) {
      this.timerHost.cancel(this.wakeTimer)
      this.wakeTimer = null
    }
  }

  private notify(): void {
    this.onChange?.(this.activePrompt)
  }
}
