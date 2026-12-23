import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveSkinAssetFallback } from '../common/skinAssetFallback.ts'

test('uses successfully loaded user slots over scene defaults', () => {
  const appearance = resolveSkinAssetFallback(
    { topAssetId: 'default-top', shoesAssetId: 'default-shoes' },
    { topAssetId: 'user-top' },
    [],
  )

  assert.deepEqual(appearance, {
    topAssetId: 'user-top',
    shoesAssetId: 'default-shoes',
  })
})

test('omits failed user overrides and keeps the authored scene appearance', () => {
  const appearance = resolveSkinAssetFallback(
    { topAssetId: 'default-top', hairAssetId: 'default-hair' },
    { topAssetId: 'failed-user-top' },
    ['failed-user-top'],
  )

  assert.deepEqual(appearance, {
    topAssetId: 'default-top',
    hairAssetId: 'default-hair',
  })
})

test('omits failed authored slots without blocking other appearance slots', () => {
  const appearance = resolveSkinAssetFallback(
    { topAssetId: 'missing-default-top', shoesAssetId: 'default-shoes' },
    {},
    ['missing-default-top'],
  )

  assert.deepEqual(appearance, {
    topAssetId: null,
    shoesAssetId: 'default-shoes',
  })
})

test('uses a loaded user slot when the authored slot asset is unavailable', () => {
  const appearance = resolveSkinAssetFallback(
    { topAssetId: 'missing-default-top' },
    { topAssetId: 'user-top' },
    ['missing-default-top'],
  )

  assert.deepEqual(appearance, { topAssetId: 'user-top' })
})
