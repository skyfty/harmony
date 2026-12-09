export interface ScenePerformanceProbeOptions {
  enabled?: boolean
  windowMs?: number
  fastWindowMs?: number
  steadyWindowMs?: number
  steadyAfterMs?: number
  longFrameThresholdMs?: number
  stallThresholdMs?: number
  stallLogIntervalMs?: number
  now?: () => number
  log?: (message: string) => void
}

export interface ScenePerformanceProbe {
  readonly enabled: false
  readonly runId: ''
  now: () => number
  recordStage: (stage: string, durationMs: number) => void
  recordEvent: (
    event: string,
    durationMs: number,
    details?: Record<string, unknown>,
  ) => void
  increment: (counter: string, amount?: number) => void
  setContext: (context: Record<string, unknown>) => void
  finishFrame: (
    startedAtMs: number,
    details: Record<string, unknown>,
    frameIntervalMs?: number,
  ) => void
  flush: (reason?: string) => void
}

const noop = (): void => {}

/** Runtime instrumentation is disabled in production builds. */
export function createScenePerformanceProbe(
  options: ScenePerformanceProbeOptions = {},
): ScenePerformanceProbe {
  const now = options.now ?? (() => (
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()
  ))
  return {
    enabled: false,
    runId: '',
    now,
    recordStage: noop,
    recordEvent: noop,
    increment: noop,
    setContext: noop,
    finishFrame: noop,
    flush: noop,
  }
}
