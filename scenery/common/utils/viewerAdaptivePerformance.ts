export type ViewerAdaptivePerformanceMode =
  | 'full'
  | 'reduced-shadows'

export interface ViewerAdaptivePerformanceOptions {
  warmupMs?: number
  windowMs?: number
  targetFps?: number
  lowFpsThreshold?: number
  highFrameP95Ms?: number
  consecutiveLowWindows?: number
  recoveryCooldownMs?: number
  consecutiveHealthyWindows?: number
}

export interface ViewerAdaptivePerformanceFrame {
  nowMs: number
  moving: boolean
  visible: boolean
}

export interface ViewerAdaptivePerformanceWindow {
  durationMs: number
  frames: number
  fps: number
  p95FrameMs: number
}

export interface ViewerAdaptivePerformanceChange {
  from: ViewerAdaptivePerformanceMode
  to: ViewerAdaptivePerformanceMode
  reason: ViewerAdaptivePerformanceWindow
}

export interface ViewerAdaptivePerformanceController {
  readonly mode: ViewerAdaptivePerformanceMode
  reset(): void
  observeFrame(frame: ViewerAdaptivePerformanceFrame): ViewerAdaptivePerformanceChange | null
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

function resolveP95(values: number[]): number {
  if (!values.length) {
    return 0
  }
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1))
  return sorted[index] ?? 0
}

export function createViewerAdaptivePerformanceController(
  options: ViewerAdaptivePerformanceOptions = {},
): ViewerAdaptivePerformanceController {
  const warmupMs = Math.max(0, options.warmupMs ?? 3000)
  const windowMs = Math.max(100, options.windowMs ?? 1000)
  const targetFps = Number.isFinite(options.targetFps) && (options.targetFps ?? 0) > 0
    ? options.targetFps as number
    : null
  const lowFpsThreshold = Math.max(
    1,
    options.lowFpsThreshold ?? (targetFps === null ? 50 : targetFps * 0.8),
  )
  const highFrameP95Ms = Math.max(
    1,
    options.highFrameP95Ms ?? (targetFps === null ? 25 : (1000 / targetFps) * 1.2),
  )
  const consecutiveLowWindows = Math.max(1, options.consecutiveLowWindows ?? 2)
  const recoveryCooldownMs = Math.max(0, options.recoveryCooldownMs ?? 12_000)
  const consecutiveHealthyWindows = Math.max(1, options.consecutiveHealthyWindows ?? 8)

  let mode: ViewerAdaptivePerformanceMode = 'full'
  let lastFrameAtMs: number | null = null
  let warmupStartedAtMs: number | null = null
  let windowStartedAtMs: number | null = null
  let frameDurations: number[] = []
  let lowWindowCount = 0
  let healthyWindowCount = 0
  let reducedAtMs: number | null = null

  const resetWindow = (nextWindowStartedAtMs: number | null): void => {
    windowStartedAtMs = nextWindowStartedAtMs
    frameDurations = []
    lowWindowCount = 0
    healthyWindowCount = 0
  }

  const reset = (): void => {
    mode = 'full'
    lastFrameAtMs = null
    warmupStartedAtMs = null
    resetWindow(null)
  }

  const observeFrame = (
    frame: ViewerAdaptivePerformanceFrame,
  ): ViewerAdaptivePerformanceChange | null => {
    const nowMs = Number.isFinite(frame.nowMs) ? frame.nowMs : 0
    if (lastFrameAtMs === null) {
      lastFrameAtMs = nowMs
      warmupStartedAtMs = nowMs
      return null
    }

    const frameDurationMs = Math.max(0, nowMs - lastFrameAtMs)
    lastFrameAtMs = nowMs
    if (
      warmupStartedAtMs === null
      || nowMs - warmupStartedAtMs < warmupMs
      || !frame.moving
      || !frame.visible
    ) {
      resetWindow(null)
      return null
    }

    if (
      mode === 'reduced-shadows'
      && (reducedAtMs === null || nowMs - reducedAtMs < recoveryCooldownMs)
    ) {
      resetWindow(null)
      return null
    }

    if (windowStartedAtMs === null) {
      windowStartedAtMs = nowMs
    }
    if (frameDurationMs > 0 && frameDurationMs <= Math.max(windowMs * 2, 1000)) {
      frameDurations.push(frameDurationMs)
      if (frameDurations.length > 600) {
        frameDurations.splice(0, frameDurations.length - 600)
      }
    }

    const elapsedMs = nowMs - windowStartedAtMs
    if (elapsedMs < windowMs) {
      return null
    }

    const frames = frameDurations.length
    const fps = frames > 0 ? frames / (elapsedMs / 1000) : 0
    const p95FrameMs = resolveP95(frameDurations)
    const summary: ViewerAdaptivePerformanceWindow = {
      durationMs: round(elapsedMs),
      frames,
      fps: round(fps),
      p95FrameMs: round(p95FrameMs),
    }
    const low = frames === 0 || fps < lowFpsThreshold || p95FrameMs > highFrameP95Ms
    lowWindowCount = low ? lowWindowCount + 1 : 0
    healthyWindowCount = low ? 0 : healthyWindowCount + 1
    windowStartedAtMs = nowMs
    frameDurations = []

    if (mode === 'reduced-shadows') {
      if (healthyWindowCount < consecutiveHealthyWindows) {
        return null
      }
      mode = 'full'
      warmupStartedAtMs = nowMs
      lowWindowCount = 0
      healthyWindowCount = 0
      reducedAtMs = null
      resetWindow(null)
      return {
        from: 'reduced-shadows',
        to: 'full',
        reason: summary,
      }
    }

    if (lowWindowCount < consecutiveLowWindows) {
      return null
    }

    const from = mode
    mode = 'reduced-shadows'
    lowWindowCount = 0
    healthyWindowCount = 0
    reducedAtMs = nowMs
    return {
      from,
      to: mode,
      reason: summary,
    }
  }

  return {
    get mode() {
      return mode
    },
    reset,
    observeFrame,
  }
}
