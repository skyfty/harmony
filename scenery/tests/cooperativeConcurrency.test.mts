import assert from 'node:assert/strict'
import test from 'node:test'

import { runWithConcurrency } from '../common/utils/cooperativeConcurrency.ts'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

test('limits simultaneous asset work without dropping items', async () => {
  const items = ['a', 'b', 'c', 'd', 'e']
  const seen: string[] = []
  let active = 0
  let peak = 0
  await runWithConcurrency(items, 2, async (item) => {
    active += 1
    peak = Math.max(peak, active)
    seen.push(item)
    await tick()
    active -= 1
  })
  assert.equal(peak, 2)
  assert.deepEqual(new Set(seen), new Set(items))
})

test('stops admitting work after a failure', async () => {
  const seen: number[] = []
  let releaseFirst: (() => void) | null = null
  const run = runWithConcurrency([0, 1, 2, 3], 2, async (item) => {
    seen.push(item)
    if (item === 0) {
      await new Promise<void>((resolve) => {
        releaseFirst = resolve
      })
      throw new Error('decode failed')
    }
    await tick()
  })
  await tick()
  releaseFirst?.()
  await assert.rejects(run, /decode failed/)
  assert.ok(!seen.includes(3))
})
