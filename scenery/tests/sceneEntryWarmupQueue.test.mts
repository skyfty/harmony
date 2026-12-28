import assert from 'node:assert/strict'
import test from 'node:test'

import { SceneEntryWarmupQueue } from '../common/utils/sceneEntryWarmupQueue.ts'

const yieldSoon = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) {
      return
    }
    await yieldSoon()
  }
  throw new Error('Timed out waiting for warmup queue state')
}

test('does not execute optional work before entry becomes interactive', async () => {
  const executed: string[] = []
  const queue = new SceneEntryWarmupQueue()
  queue.enqueue('lod', () => {
    executed.push('lod')
  })
  await yieldSoon()
  assert.deepEqual(executed, [])

  queue.start()
  await waitFor(() => queue.getSnapshot().state === 'completed')
  assert.deepEqual(executed, ['lod'])
})

test('runs one task at a time, deduplicates ids, and can be cancelled', async () => {
  const executed: string[] = []
  let releaseFirst: (() => void) | null = null
  const queue = new SceneEntryWarmupQueue()
  queue.enqueue('first', async ({ isCancelled }) => {
    executed.push('first:start')
    await new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    if (!isCancelled()) {
      executed.push('first:end')
    }
  })
  assert.equal(queue.enqueue('first', () => executed.push('duplicate')), false)
  queue.enqueue('second', () => executed.push('second'))
  queue.start()
  await waitFor(() => executed.includes('first:start'))
  assert.equal(queue.getSnapshot().runningTaskId, 'first')

  queue.cancel('scene-switch')
  releaseFirst?.()
  await yieldSoon()
  assert.deepEqual(executed, ['first:start'])
  assert.equal(queue.getSnapshot().state, 'cancelled')
})

test('memory pressure pauses admission and critical pressure drops pending work', async () => {
  let allowed = true
  const executed: string[] = []
  const queue = new SceneEntryWarmupQueue({ canRun: () => allowed })
  queue.enqueue('first', () => {
    executed.push('first')
    allowed = false
  })
  queue.enqueue('second', () => executed.push('second'))
  queue.start()
  await waitFor(() => queue.getSnapshot().state === 'paused')
  assert.deepEqual(executed, ['first'])
  assert.equal(queue.getSnapshot().queued, 1)

  queue.skipPending('critical')
  assert.equal(queue.getSnapshot().queued, 0)
  assert.equal(queue.getSnapshot().skipped, 1)
  allowed = true
  queue.resume()
  await yieldSoon()
  assert.deepEqual(executed, ['first'])
})

test('waits for first-frame readiness and resumes without dropping queued work', async () => {
  let firstFrameReady = false
  const executed: string[] = []
  const queue = new SceneEntryWarmupQueue({
    canRun: () => firstFrameReady,
    canRunBlockedReason: () => 'waiting-first-frame',
  })
  queue.enqueue('appearance', () => {
    executed.push('appearance')
  })
  queue.start()
  await waitFor(() => queue.getSnapshot().state === 'paused')

  assert.deepEqual(executed, [])
  assert.equal(queue.getSnapshot().reason, 'waiting-first-frame')
  assert.equal(queue.getSnapshot().queued, 1)

  firstFrameReady = true
  queue.resume()
  await waitFor(() => queue.getSnapshot().state === 'completed')
  assert.deepEqual(executed, ['appearance'])
})

test('reset prevents stale task completion from leaking into a new scene', async () => {
  let release: (() => void) | null = null
  let oldCancelled = false
  const queue = new SceneEntryWarmupQueue()
  queue.enqueue('old', async ({ isCancelled }) => {
    await new Promise<void>((resolve) => {
      release = resolve
    })
    oldCancelled = isCancelled()
  })
  queue.start()
  await waitFor(() => release !== null)
  queue.reset()
  release?.()
  await yieldSoon()
  assert.equal(oldCancelled, true)
  assert.deepEqual(queue.getSnapshot(), {
    state: 'idle',
    reason: null,
    total: 0,
    queued: 0,
    runningTaskId: null,
    completed: 0,
    failed: 0,
    skipped: 0,
    deferred: 0,
    estimatedResidentBytes: 0,
    estimatedBudgetBytes: Number.MAX_SAFE_INTEGER,
  })
})

test('defers tasks that would exceed the estimated resident-memory budget', async () => {
  const executed: string[] = []
  const queue = new SceneEntryWarmupQueue({ maxResidentBytes: 10 })
  queue.enqueue('fits', () => {
    executed.push('fits')
  }, { estimatedBytes: 4 })
  queue.enqueue('would-exceed', () => {
    executed.push('would-exceed')
  }, { estimatedBytes: 7 })
  queue.enqueue('fits-again', () => {
    executed.push('fits-again')
  }, { estimatedBytes: 6 })
  queue.start()
  await waitFor(() => queue.getSnapshot().state === 'completed')

  assert.deepEqual(executed, ['fits', 'fits-again'])
  assert.equal(queue.getSnapshot().completed, 2)
  assert.equal(queue.getSnapshot().deferred, 1)
  assert.equal(queue.getSnapshot().estimatedResidentBytes, 10)
})
