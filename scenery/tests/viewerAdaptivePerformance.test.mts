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

test('downgrades shadows and then resolution after sustained low movement FPS', () => {
  const controller = createViewerAdaptivePerformanceController()
  const changes = observeSequence(controller, {
    startMs: 0,
    endMs: 8500,
    frameMs: 40,
    moving: true,
    visible: true,
  })

  assert.deepEqual(changes.map((change) => change?.to), [
    'reduced-shadows',
    'reduced-resolution',
  ])
  assert.deepEqual(changes[0]?.reason, {
    durationMs: 1000,
    frames: 25,
    fps: 25,
    p95FrameMs: 40,
  })
  assert.equal(controller.mode, 'reduced-resolution')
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
