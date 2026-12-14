import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createViewerFrameRateLimiter,
  resolveViewerMaxFps,
} from '../common/viewerFrameRateLimit.ts'

function simulateFrames(options: {
  attemptFps: number
  maxFps: number
  durationMs?: number
  flushPending?: boolean
}): {
  renderedFrames: number
  renderedDeltaSeconds: number
  attemptedDeltaSeconds: number
} {
  const durationMs = options.durationMs ?? 1000
  const frameIntervalMs = 1000 / options.attemptFps
  const deltaSeconds = 1 / options.attemptFps
  const limiter = createViewerFrameRateLimiter(options.maxFps)
  let renderedFrames = 0
  let renderedDeltaSeconds = 0
  let attemptedDeltaSeconds = 0
  const attemptedFrames = Math.round((durationMs / 1000) * options.attemptFps)

  for (let frameIndex = 0; frameIndex < attemptedFrames; frameIndex += 1) {
    const nowMs = frameIndex * frameIntervalMs
    attemptedDeltaSeconds += deltaSeconds
    const result = limiter.beginFrame({ nowMs, deltaSeconds })
    if (result.shouldRender) {
      renderedFrames += 1
      renderedDeltaSeconds += result.accumulatedDeltaSeconds
    }
  }
  if (options.flushPending) {
    const result = limiter.beginFrame({ nowMs: durationMs, deltaSeconds: 0 })
    if (result.shouldRender) {
      renderedFrames += 1
      renderedDeltaSeconds += result.accumulatedDeltaSeconds
    }
  }

  return {
    renderedFrames,
    renderedDeltaSeconds,
    attemptedDeltaSeconds,
  }
}

test('resolves platform defaults and treats non-positive values as uncapped', () => {
  assert.equal(resolveViewerMaxFps(undefined, 30), 30)
  assert.equal(resolveViewerMaxFps(undefined, 0), 0)
  assert.equal(resolveViewerMaxFps(24, 30), 24)
  assert.equal(resolveViewerMaxFps(0, 30), 0)
  assert.equal(resolveViewerMaxFps(-1, 30), 0)
  assert.equal(resolveViewerMaxFps(Number.NaN, 30), 0)
})

test('caps 60, 90, and 120 Hz callbacks at approximately 30 rendered FPS', () => {
  for (const attemptFps of [60, 90, 120]) {
    const result = simulateFrames({ attemptFps, maxFps: 30 })
    assert.ok(
      result.renderedFrames <= 30,
      `${attemptFps} Hz produced ${result.renderedFrames} rendered frames`,
    )
    assert.ok(
      result.renderedFrames >= 29,
      `${attemptFps} Hz produced only ${result.renderedFrames} rendered frames`,
    )
  }
})

test('does not reduce frame rate when callbacks are already at or below the cap', () => {
  for (const attemptFps of [30, 24]) {
    const result = simulateFrames({ attemptFps, maxFps: 30 })
    assert.equal(result.renderedFrames, attemptFps)
  }
})

test('preserves elapsed time while callbacks are skipped', () => {
  const result = simulateFrames({ attemptFps: 60, maxFps: 30, flushPending: true })
  assert.ok(Math.abs(result.renderedDeltaSeconds - 1) < 1e-9)
  assert.ok(Math.abs(result.renderedDeltaSeconds - result.attemptedDeltaSeconds) < 1e-9)
})

test('zero disables throttling and renders every callback', () => {
  const result = simulateFrames({ attemptFps: 120, maxFps: 0 })
  assert.equal(result.renderedFrames, 120)
  assert.ok(Math.abs(result.renderedDeltaSeconds - 1) < 1e-9)
})

test('reset discards pending time and establishes a fresh render window', () => {
  const limiter = createViewerFrameRateLimiter(30)
  assert.equal(limiter.beginFrame({ nowMs: 0, deltaSeconds: 1 / 60 }).shouldRender, true)
  assert.equal(
    limiter.beginFrame({ nowMs: 1000 / 60, deltaSeconds: 1 / 60 }).shouldRender,
    false,
  )

  limiter.reset()
  const result = limiter.beginFrame({ nowMs: 1000 / 60, deltaSeconds: 1 / 60 })
  assert.equal(result.shouldRender, true)
  assert.equal(result.accumulatedDeltaSeconds, 1 / 60)
})
