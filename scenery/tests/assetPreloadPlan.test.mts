import assert from 'node:assert/strict'
import test from 'node:test'

import {
  resolveEntryLargeAssetBudget,
  prioritizeEntryLargeAssetIds,
  selectEntryLargeAssetIds,
} from '../common/assetPreloadPlan.ts'

test('uses tighter loading-page budgets on WeChat', () => {
  assert.deepEqual(resolveEntryLargeAssetBudget(true), {
    maxEntries: 8,
    maxBytes: 24 * 1024 * 1024,
  })
  assert.deepEqual(resolveEntryLargeAssetBudget(false), {
    maxEntries: 16,
    maxBytes: 64 * 1024 * 1024,
  })
})

test('selects bounded non-essential assets without duplicates', () => {
  const bytes = new Map([
    ['a', 10],
    ['b', 20],
    ['c', 30],
  ])
  assert.deepEqual(selectEntryLargeAssetIds({
    assetIds: ['a', ' a ', 'essential', 'b', 'c'],
    excludedAssetIds: ['essential'],
    bytesByAssetId: bytes,
    budget: { maxEntries: 2, maxBytes: 100 },
  }), ['a', 'b'])
})

test('skips assets that would exceed the byte budget but can take a smaller later asset', () => {
  const bytes = new Map([
    ['large', 80],
    ['small', 5],
  ])
  assert.deepEqual(selectEntryLargeAssetIds({
    assetIds: ['large', 'small'],
    bytesByAssetId: bytes,
    budget: { maxEntries: 2, maxBytes: 64 },
  }), ['small'])
})

test('prioritizes assets near the initial character', () => {
  assert.deepEqual(prioritizeEntryLargeAssetIds(
    ['far', 'near', 'side'],
    [{
      id: 'character',
      position: { x: 10, z: 10 },
      components: { characterController: { props: {} } },
      children: [
        { sourceAssetId: 'far', position: { x: 100, z: 0 } },
        { sourceAssetId: 'near', position: { x: 2, z: 0 } },
      ],
    }, {
      sourceAssetId: 'side',
      position: { x: 10, z: 15 },
    }],
  ), ['near', 'side', 'far'])
})
