export interface ViewerFrameRateLimiterFrame {
  nowMs: number
  deltaSeconds: number
}

export interface ViewerFrameRateLimiterResult {
  shouldRender: boolean
  accumulatedDeltaSeconds: number
}

export interface ViewerFrameRateLimiter {
  readonly maxFps: number
  readonly minimumFrameIntervalMs: number
  reset(): void
  beginFrame(frame: ViewerFrameRateLimiterFrame): ViewerFrameRateLimiterResult
}

const MAX_FRAME_INTERVAL_TOLERANCE_MS = 2

export function resolveViewerMaxFps(
  configuredMaxFps: number | undefined,
  fallbackMaxFps: number,
): number {
  const maxFps = configuredMaxFps === undefined ? fallbackMaxFps : configuredMaxFps
  return Number.isFinite(maxFps) && maxFps > 0 ? maxFps : 0
}

/**
 * Limits work to the requested rendered-frame rate while preserving elapsed
 * time across skipped callbacks. A max FPS of zero disables the limit.
 */
export function createViewerFrameRateLimiter(maxFps: number): ViewerFrameRateLimiter {
  const normalizedMaxFps = Number.isFinite(maxFps) && maxFps > 0 ? maxFps : 0
  const minimumFrameIntervalMs = normalizedMaxFps > 0 ? 1000 / normalizedMaxFps : 0
  const frameIntervalToleranceMs = Math.min(
    MAX_FRAME_INTERVAL_TOLERANCE_MS,
    minimumFrameIntervalMs * 0.1,
  )
  const minimumRenderIntervalMs = Math.max(
    0,
    minimumFrameIntervalMs - frameIntervalToleranceMs,
  )

  let lastRenderedAtMs: number | null = null
  let accumulatedDeltaSeconds = 0

  const reset = (): void => {
    lastRenderedAtMs = null
    accumulatedDeltaSeconds = 0
  }

  const beginFrame = (
    frame: ViewerFrameRateLimiterFrame,
  ): ViewerFrameRateLimiterResult => {
    if (Number.isFinite(frame.deltaSeconds) && frame.deltaSeconds > 0) {
      accumulatedDeltaSeconds += frame.deltaSeconds
    }

    const nowMs = Number.isFinite(frame.nowMs) ? frame.nowMs : null
    let shouldRender = normalizedMaxFps === 0 || nowMs === null || lastRenderedAtMs === null

    if (!shouldRender && nowMs !== null && lastRenderedAtMs !== null) {
      if (nowMs < lastRenderedAtMs) {
        shouldRender = true
      } else {
        shouldRender = nowMs - lastRenderedAtMs >= minimumRenderIntervalMs
      }
    }

    if (!shouldRender) {
      return {
        shouldRender: false,
        accumulatedDeltaSeconds: 0,
      }
    }

    if (nowMs !== null) {
      lastRenderedAtMs = nowMs
    }
    const resultDeltaSeconds = accumulatedDeltaSeconds
    accumulatedDeltaSeconds = 0
    return {
      shouldRender: true,
      accumulatedDeltaSeconds: resultDeltaSeconds,
    }
  }

  return {
    maxFps: normalizedMaxFps,
    minimumFrameIntervalMs,
    reset,
    beginFrame,
  }
}
