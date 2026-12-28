import assert from 'node:assert/strict'
import test from 'node:test'

import { SharedTemplateCache } from '../../schema/sharedTemplateCache.ts'

test('shared template cache coalesces concurrent loads and serves later cache hits', async () => {
  const cache = new SharedTemplateCache<{ id: string }>()
  let loads = 0
  let hits = 0
  let coalesced = 0
  let release: ((value: { id: string } | null) => void) | null = null
  const loader = () => {
    loads += 1
    return new Promise<{ id: string } | null>((resolve) => {
      release = resolve
    })
  }

  const first = cache.getOrLoad('tree', loader, {
    onHit: () => { hits += 1 },
    onCoalesced: () => { coalesced += 1 },
  })
  const second = cache.getOrLoad('tree', loader, {
    onHit: () => { hits += 1 },
    onCoalesced: () => { coalesced += 1 },
  })
  release?.({ id: 'tree' })
  const values = await Promise.all([first, second])

  assert.equal(loads, 1)
  assert.equal(coalesced, 1)
  assert.deepEqual(values, [{ id: 'tree' }, { id: 'tree' }])
  assert.deepEqual(await cache.getOrLoad('tree', loader, {
    onHit: () => { hits += 1 },
  }), { id: 'tree' })
  assert.equal(loads, 1)
  assert.equal(hits, 1)
})

test('shared template cache clears stale in-flight results and trims oldest entries', async () => {
  const cache = new SharedTemplateCache<{ id: string }>(2)
  let release: ((value: { id: string } | null) => void) | null = null
  const staleLoad = cache.getOrLoad('stale', () => new Promise((resolve) => {
    release = resolve
  }))
  cache.clear()
  release?.({ id: 'stale' })
  assert.deepEqual(await staleLoad, { id: 'stale' })
  assert.equal(cache.get('stale'), null)

  await cache.getOrLoad('a', async () => ({ id: 'a' }))
  await cache.getOrLoad('b', async () => ({ id: 'b' }))
  cache.get('a')
  await cache.getOrLoad('c', async () => ({ id: 'c' }))

  assert.deepEqual(cache.get('a'), { id: 'a' })
  assert.deepEqual(cache.get('c'), { id: 'c' })
  assert.equal(cache.get('b'), null)
  assert.equal(cache.size(), 2)
})
