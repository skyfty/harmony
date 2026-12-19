import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createViewerAdaptivePerformanceController,
} from '../common/utils/viewerAdaptivePerformance.ts'

function observeSequence(
  controller: ReturnType<typeof createViewerAdaptivePerformanceController>,
  options: {
    startMs: number
    endMs: number
    frameMs: number
    moving: boolean
    visible: boolean
  },
): ReturnType<typeof controller.observeFrame>[] {
  const changes = []
  for (let nowMs = options.startMs; nowMs <= options.endMs; nowMs += options.frameMs) {
    const change = controller.observeFrame({
      nowMs,
      moving: options.moving,
      visible: options.visible,
    })
    if (change) {
      changes.push(change)
    }
  }
  return changes
}

test('does not downgrade during warmup, idle input, or while the tab is hidden', () => {
  const controller = createViewerAdaptivePerformanceController()

  assert.deepEqual(observeSequence(controller, {
    startMs: 0,
    endMs: 8000,
    frameMs: 40,
    moving: false,
    visible: true,
  }), [])
  assert.deepEqual(observeSequence(controller, {
    startMs: 8040,
    endMs: 16_000,
    frameMs: 40,
    moving: true,
    visible: false,
  }), [])
  assert.equal(controller.mode, 'full')
})

test('downgrades shadows once after sustained low movement FPS while preserving pixel ratio', () => {
  const controller = createViewerAdaptivePerformanceController()
  const changes = observeSequence(controller, {
    startMs: 0,
    endMs: 16_000,
    frameMs: 40,
    moving: true,
    visible: true,
  })

  assert.deepEqual(changes.map((change) => change?.to), [
    'reduced-shadows',
  ])
  assert.deepEqual(changes[0]?.reason, {
    durationMs: 1000,
    frames: 25,
    fps: 25,
    p95FrameMs: 40,
  })
  assert.equal(controller.mode, 'reduced-shadows')
})

test('healthy movement and reset restore or retain full quality appropriately', () => {
  const controller = createViewerAdaptivePerformanceController()
  const changes = observeSequence(controller, {
    startMs: 0,
    endMs: 10_000,
    frameMs: 16,
    moving: true,
    visible: true,
  })

  assert.deepEqual(changes, [])
  assert.equal(controller.mode, 'full')

  controller.reset()
  assert.equal(controller.mode, 'full')
})

test('treats the configured target frame rate as healthy rather than a low-FPS failure', () => {
  const controller = createViewerAdaptivePerformanceController({ targetFps: 30 })
  const changes = observeSequence(controller, {
    startMs: 0,
    endMs: 16_000,
    frameMs: 1000 / 30,
    moving: true,
    visible: true,
  })

  assert.deepEqual(changes, [])
  assert.equal(controller.mode, 'full')
})

test('still downgrades a capped viewer when sustained performance falls materially below target', () => {
  const controller = createViewerAdaptivePerformanceController({ targetFps: 30 })
  const changes = observeSequence(controller, {
    startMs: 0,
    endMs: 16_000,
    frameMs: 50,
    moving: true,
    visible: true,
  })

  assert.deepEqual(changes.map((change) => change?.to), [
    'reduced-shadows',
  ])
})

test('restores full quality only after a sustained healthy recovery window', () => {
  const controller = createViewerAdaptivePerformanceController({
    recoveryCooldownMs: 2000,
    consecutiveHealthyWindows: 3,
  })
  const slow = observeSequence(controller, {
    startMs: 0,
    endMs: 6000,
    frameMs: 40,
    moving: true,
    visible: true,
  })
  assert.equal(slow.at(-1)?.to, 'reduced-shadows')
  const healthy = observeSequence(controller, {
    startMs: 6040,
    endMs: 13_000,
    frameMs: 16,
    moving: true,
    visible: true,
  })
  assert.equal(healthy.length, 1)
  assert.equal(healthy[0]?.from, 'reduced-shadows')
  assert.equal(healthy[0]?.to, 'full')
  assert.equal(controller.mode, 'full')
})
