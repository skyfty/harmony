export const HARMONY_PERF_LOG_PREFIX = '[HarmonyPerf]'

const PERF_DEBUG_STORAGE_KEY = 'harmony.perfDebug'

export interface HarmonyPerfDebugEnvironment {
  search?: string
  hash?: string
  storedFlag?: string | null
}

export interface NumericSummary {
  avg: number
  p50: number
  p95: number
  max: number
}

export interface ScenePerformanceBottleneck {
  stage: string
  p95Ms: number
  shareOfCpuFrameP95: number
}

interface AsyncEventAccumulator {
  count: number
  totalMs: number
  maxMs: number
  values: number[]
}

export interface ScenePerformanceProbeOptions {
  enabled: boolean
  windowMs?: number
  now?: () => number
  log?: (message: string) => void
}

export interface ScenePerformanceProbe {
  readonly enabled: boolean
  now: () => number
  recordStage: (stage: string, durationMs: number) => void
  recordEvent: (
    event: string,
    durationMs: number,
    details?: Record<string, unknown>,
  ) => void
  increment: (counter: string, amount?: number) => void
  setContext: (context: Record<string, unknown>) => void
  finishFrame: (startedAtMs: number, details: Record<string, unknown>) => void
  flush: (reason?: string) => void
}

function roundMetric(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.round(value * 100) / 100
}

function percentile(sortedValues: number[], ratio: number): number {
  if (!sortedValues.length) {
    return 0
  }
  const index = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil(sortedValues.length * ratio) - 1),
  )
  return sortedValues[index] ?? 0
}

export function summarizeNumericSamples(values: number[]): NumericSummary {
  const finiteValues = values.filter(Number.isFinite)
  if (!finiteValues.length) {
    return { avg: 0, p50: 0, p95: 0, max: 0 }
  }
  const sorted = [...finiteValues].sort((left, right) => left - right)
  const total = finiteValues.reduce((sum, value) => sum + value, 0)
  return {
    avg: roundMetric(total / finiteValues.length),
    p50: roundMetric(percentile(sorted, 0.5)),
    p95: roundMetric(percentile(sorted, 0.95)),
    max: roundMetric(sorted[sorted.length - 1] ?? 0),
  }
}

export function resolveScenePerformanceBottleneck(
  stages: Record<string, NumericSummary>,
  cpuFrameP95Ms: number,
): ScenePerformanceBottleneck | null {
  let dominantStage = ''
  let dominantP95Ms = 0
  Object.entries(stages).forEach(([stage, summary]) => {
    if (summary.p95 > dominantP95Ms) {
      dominantStage = stage
      dominantP95Ms = summary.p95
    }
  })
  if (!dominantStage) {
    return null
  }
  return {
    stage: dominantStage,
    p95Ms: roundMetric(dominantP95Ms),
    shareOfCpuFrameP95: cpuFrameP95Ms > 0
      ? roundMetric(Math.min(1, Math.max(0, dominantP95Ms / cpuFrameP95Ms)))
      : 0,
  }
}

export function resolveHarmonyPerfDebugEnabled(
  environment: HarmonyPerfDebugEnvironment = {},
): boolean {
  if ((environment.storedFlag ?? '').trim() === '1') {
    return true
  }
  const source = `${environment.search ?? ''}&${environment.hash ?? ''}`
  return /(?:^|[?&#])harmonyPerf(?:Debug)?=1(?:&|$)/i.test(source)
}

export function formatHarmonyPerfLog(payload: Record<string, unknown>): string {
  return `${HARMONY_PERF_LOG_PREFIX} ${JSON.stringify(payload)}`
}

export function resolveBrowserHarmonyPerfDebugEnabled(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  let storedFlag: string | null = null
  try {
    storedFlag = window.localStorage?.getItem(PERF_DEBUG_STORAGE_KEY) ?? null
  } catch {
    storedFlag = null
  }
  return resolveHarmonyPerfDebugEnabled({
    search: window.location?.search ?? '',
    hash: window.location?.hash ?? '',
    storedFlag,
  })
}

export function createScenePerformanceProbe(
  options: ScenePerformanceProbeOptions,
): ScenePerformanceProbe {
  const enabled = options.enabled === true
  const windowMs = Math.max(250, options.windowMs ?? 1000)
  const now = options.now ?? (() => (
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()
  ))
  const log = options.log ?? ((message: string) => console.log(message))
  const frameDurations: number[] = []
  const stages = new Map<string, number[]>()
  const asyncEvents = new Map<string, AsyncEventAccumulator>()
  const eventDetails = new Map<string, Record<string, unknown>>()
  const counters = new Map<string, number>()
  let context: Record<string, unknown> = {}
  let lastFrameDetails: Record<string, unknown> = {}
  let windowStartedAtMs = now()

  const recordStage = (stage: string, durationMs: number): void => {
    if (!enabled || !Number.isFinite(durationMs) || durationMs < 0) {
      return
    }
    let values = stages.get(stage)
    if (!values) {
      values = []
      stages.set(stage, values)
    }
    values.push(durationMs)
  }

  const flush = (reason = 'interval'): void => {
    if (!enabled || !frameDurations.length) {
      windowStartedAtMs = now()
      return
    }
    const endedAtMs = now()
    const elapsedMs = Math.max(1, endedAtMs - windowStartedAtMs)
    const frameSummary = summarizeNumericSamples(frameDurations)
    const stageSummary: Record<string, NumericSummary> = {}
    stages.forEach((values, stage) => {
      stageSummary[stage] = summarizeNumericSamples(values)
    })
    const bottleneck = resolveScenePerformanceBottleneck(stageSummary, frameSummary.p95)
    const asyncSummary: Record<string, {
      count: number
      avgMs: number
      maxMs: number
      p95Ms: number
      details?: Record<string, unknown>
    }> = {}
    asyncEvents.forEach((entry, event) => {
      const summary = summarizeNumericSamples(entry.values)
      asyncSummary[event] = {
        count: entry.count,
        avgMs: roundMetric(entry.totalMs / Math.max(1, entry.count)),
        maxMs: roundMetric(entry.maxMs),
        p95Ms: summary.p95,
        ...(eventDetails.has(event) ? { details: eventDetails.get(event) } : {}),
      }
    })
    log(formatHarmonyPerfLog({
      schema: 'harmony.viewer.performance.v1',
      time: new Date().toISOString(),
      reason,
      windowMs: roundMetric(elapsedMs),
      frames: frameDurations.length,
      fps: roundMetric(frameDurations.length / (elapsedMs / 1000)),
      cpuFrameMs: frameSummary,
      bottleneck,
      stagesMs: stageSummary,
      async: asyncSummary,
      counters: Object.fromEntries(counters),
      context,
      lastFrame: lastFrameDetails,
    }))
    frameDurations.length = 0
    stages.clear()
    asyncEvents.clear()
    eventDetails.clear()
    counters.clear()
    windowStartedAtMs = endedAtMs
  }

  return {
    enabled,
    now,
    recordStage,
    recordEvent(event, durationMs, details) {
      if (!enabled || !Number.isFinite(durationMs) || durationMs < 0) {
        return
      }
      let entry = asyncEvents.get(event)
      if (!entry) {
        entry = { count: 0, totalMs: 0, maxMs: 0, values: [] }
        asyncEvents.set(event, entry)
      }
      entry.count += 1
      entry.totalMs += durationMs
      entry.maxMs = Math.max(entry.maxMs, durationMs)
      if (entry.values.length < 512) {
        entry.values.push(durationMs)
      }
      if (details) {
        eventDetails.set(event, details)
      }
    },
    increment(counter, amount = 1) {
      if (!enabled || !Number.isFinite(amount)) {
        return
      }
      counters.set(counter, (counters.get(counter) ?? 0) + amount)
    },
    setContext(nextContext) {
      if (enabled) {
        context = nextContext
      }
    },
    finishFrame(startedAtMs, details) {
      if (!enabled || !Number.isFinite(startedAtMs)) {
        return
      }
      const endedAtMs = now()
      frameDurations.push(Math.max(0, endedAtMs - startedAtMs))
      lastFrameDetails = details
      if (endedAtMs - windowStartedAtMs >= windowMs) {
        flush('interval')
      }
    },
    flush,
  }
}
