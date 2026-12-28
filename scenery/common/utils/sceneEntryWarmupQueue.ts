export type SceneEntryWarmupQueueState =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'cancelled'

export interface SceneEntryWarmupQueueSnapshot {
  state: SceneEntryWarmupQueueState
  reason: string | null
  total: number
  queued: number
  runningTaskId: string | null
  completed: number
  failed: number
  skipped: number
  deferred: number
  estimatedResidentBytes: number
  estimatedBudgetBytes: number
}

export interface SceneEntryWarmupTaskContext {
  readonly taskId: string
  isCancelled: () => boolean
}

export interface SceneEntryWarmupQueueOptions {
  canRun?: () => boolean
  canRunBlockedReason?: () => string
  yieldToMainThread?: () => Promise<void>
  maxResidentBytes?: number
  onStateChange?: (snapshot: SceneEntryWarmupQueueSnapshot) => void
  onTaskError?: (taskId: string, error: unknown) => void
}

type WarmupTask = {
  id: string
  estimatedBytes: number
  run: (context: SceneEntryWarmupTaskContext) => void | Promise<void>
}

function defaultYieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * Runs optional post-entry GPU work one indivisible asset/group at a time.
 * Nothing executes until start() is called, so callers can start the render
 * loop after all required scene work is complete.
 */
export class SceneEntryWarmupQueue {
  private readonly canRun: () => boolean
  private readonly canRunBlockedReason: () => string
  private readonly yieldToMainThread: () => Promise<void>
  private readonly maxResidentBytes: number
  private readonly onStateChange?: (snapshot: SceneEntryWarmupQueueSnapshot) => void
  private readonly onTaskError?: (taskId: string, error: unknown) => void
  private readonly tasks: WarmupTask[] = []
  private readonly completedTaskIds = new Set<string>()
  private generation = 0
  private started = false
  private pumping = false
  private state: SceneEntryWarmupQueueState = 'idle'
  private reason: string | null = null
  private runningTaskId: string | null = null
  private failed = 0
  private skipped = 0
  private deferred = 0
  private estimatedResidentBytes = 0

  constructor(options: SceneEntryWarmupQueueOptions = {}) {
    this.canRun = options.canRun ?? (() => true)
    this.canRunBlockedReason = options.canRunBlockedReason ?? (() => 'memory-pressure')
    this.yieldToMainThread = options.yieldToMainThread ?? defaultYieldToMainThread
    this.maxResidentBytes = Number.isFinite(options.maxResidentBytes)
      ? Math.max(0, options.maxResidentBytes ?? 0)
      : Number.MAX_SAFE_INTEGER
    this.onStateChange = options.onStateChange
    this.onTaskError = options.onTaskError
  }

  enqueue(
    id: string,
    run: (context: SceneEntryWarmupTaskContext) => void | Promise<void>,
    options: { estimatedBytes?: number } = {},
  ): boolean {
    const normalizedId = id.trim()
    if (!normalizedId || this.completedTaskIds.has(normalizedId)) {
      return false
    }
    if (this.tasks.some((task) => task.id === normalizedId)) {
      return false
    }
    const estimatedBytes = Number.isFinite(options.estimatedBytes)
      ? Math.max(0, options.estimatedBytes ?? 0)
      : 0
    this.tasks.push({ id: normalizedId, estimatedBytes, run })
    if (this.started && this.state === 'completed') {
      this.state = 'running'
      this.reason = null
    }
    this.emit()
    if (this.started) {
      void this.pump()
    }
    return true
  }

  start(): void {
    if (this.started && this.state !== 'completed' && this.state !== 'cancelled') {
      return
    }
    this.started = true
    this.state = 'running'
    this.reason = null
    this.emit()
    void this.pump()
  }

  pause(reason = 'paused'): void {
    if (this.state === 'completed' || this.state === 'cancelled') {
      return
    }
    this.state = 'paused'
    this.reason = reason
    this.emit()
  }

  resume(): void {
    if (!this.started || this.state !== 'paused') {
      return
    }
    this.state = 'running'
    this.reason = null
    this.emit()
    void this.pump()
  }

  /**
   * Drops not-yet-started work under hard memory pressure. The currently
   * running indivisible task is allowed to finish, but its context is marked
   * cancelled so cooperative tasks can stop at their next checkpoint.
   */
  skipPending(reason = 'memory-pressure'): void {
    if (this.tasks.length || this.runningTaskId) {
      this.skipped += this.tasks.length + (this.runningTaskId ? 1 : 0)
      this.tasks.length = 0
    }
    this.generation += 1
    this.runningTaskId = null
    this.state = 'paused'
    this.reason = reason
    this.emit()
  }

  cancel(reason = 'cancelled'): void {
    this.generation += 1
    this.tasks.length = 0
    this.runningTaskId = null
    this.started = false
    this.pumping = false
    this.state = 'cancelled'
    this.reason = reason
    this.emit()
  }

  reset(): void {
    this.generation += 1
    this.tasks.length = 0
    this.completedTaskIds.clear()
    this.runningTaskId = null
    this.started = false
    this.pumping = false
    this.failed = 0
    this.skipped = 0
    this.deferred = 0
    this.estimatedResidentBytes = 0
    this.state = 'idle'
    this.reason = null
    this.emit()
  }

  getSnapshot(): SceneEntryWarmupQueueSnapshot {
    const completed = this.completedTaskIds.size + this.failed
    return {
      state: this.state,
      reason: this.reason,
      total: completed + this.skipped + this.deferred + this.tasks.length + (this.runningTaskId ? 1 : 0),
      queued: this.tasks.length,
      runningTaskId: this.runningTaskId,
      completed: this.completedTaskIds.size,
      failed: this.failed,
      skipped: this.skipped,
      deferred: this.deferred,
      estimatedResidentBytes: this.estimatedResidentBytes,
      estimatedBudgetBytes: this.maxResidentBytes,
    }
  }

  private emit(): void {
    this.onStateChange?.(this.getSnapshot())
  }

  private async pump(): Promise<void> {
    if (this.pumping || !this.started) {
      return
    }
    this.pumping = true
    const generation = this.generation
    try {
      while (this.started && generation === this.generation) {
        if (this.state === 'paused') {
          return
        }
        if (!this.canRun()) {
          this.pause(this.canRunBlockedReason())
          return
        }
        const task = this.tasks.shift()
        if (!task) {
          this.state = 'completed'
          this.reason = null
          this.emit()
          return
        }
        if (
          task.estimatedBytes > 0
          && this.estimatedResidentBytes + task.estimatedBytes > this.maxResidentBytes
        ) {
          this.deferred += 1
          this.emit()
          continue
        }
        this.runningTaskId = task.id
        this.emit()
        await this.yieldToMainThread()
        if (!this.started || generation !== this.generation) {
          return
        }
        if (!this.canRun()) {
          this.tasks.unshift(task)
          this.runningTaskId = null
          this.pause(this.canRunBlockedReason())
          return
        }
        try {
          await task.run({
            taskId: task.id,
            isCancelled: () => generation !== this.generation || !this.started,
          })
          if (generation === this.generation) {
            this.completedTaskIds.add(task.id)
            this.estimatedResidentBytes += task.estimatedBytes
          }
        } catch (error) {
          if (generation === this.generation) {
            this.failed += 1
            this.onTaskError?.(task.id, error)
          }
        } finally {
          if (generation === this.generation) {
            this.runningTaskId = null
            this.emit()
          }
        }
        await this.yieldToMainThread()
      }
    } finally {
      this.pumping = false
      if (
        this.started
        && this.state === 'running'
        && (
          generation !== this.generation
          || this.tasks.length > 0
        )
      ) {
        void this.pump()
      }
    }
  }
}
