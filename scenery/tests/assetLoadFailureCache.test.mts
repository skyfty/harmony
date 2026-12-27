import assert from 'node:assert/strict'
import test from 'node:test'

import { AssetLoadFailureCache } from '../../schema/assetLoadFailureCache.ts'

test('shares one failure for the same asset and source until its ttl expires', () => {
  let now = 1_000
  const cache = new AssetLoadFailureCache({ now: () => now, ttlMs: 5_000 })

  assert.equal(cache.shouldSkip('asset-a', 'remote:first'), false)
  cache.record('asset-a', 'remote:first')

  now = 2_000
  assert.equal(cache.shouldSkip('asset-a', 'remote:first'), true)

  now = 6_001
  assert.equal(cache.shouldSkip('asset-a', 'remote:first'), false)
})

test('invalidates a failure when the resolved source changes', () => {
  const cache = new AssetLoadFailureCache({ now: () => 1_000 })
  cache.record('asset-a', 'remote:first')

  assert.equal(cache.shouldSkip('asset-a', 'remote:second'), false)
  assert.equal(cache.shouldSkip('asset-a', 'remote:first'), false)
})

test('supports explicit retry and context-wide invalidation', () => {
  const cache = new AssetLoadFailureCache({ now: () => 1_000 })
  cache.record('asset-a', 'remote:first')
  cache.clearAsset('asset-a')
  assert.equal(cache.shouldSkip('asset-a', 'remote:first'), false)

  cache.record('asset-a', 'remote:first')
  cache.record('asset-b', 'remote:second')
  cache.clear()
  assert.equal(cache.shouldSkip('asset-a', 'remote:first'), false)
  assert.equal(cache.shouldSkip('asset-b', 'remote:second'), false)
})
