import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveLimitedTextureSize } from '../../schema/textureDimensionBudget.ts'

test('caps oversized textures while preserving aspect ratio', () => {
  assert.deepEqual(resolveLimitedTextureSize(2048, 1024, 1024), {
    width: 1024,
    height: 512,
    changed: true,
  })
})

test('leaves textures at or below the budget unchanged', () => {
  assert.deepEqual(resolveLimitedTextureSize(1024, 1024, 1024), {
    width: 1024,
    height: 1024,
    changed: false,
  })
})

test('caps portrait textures by their longest edge', () => {
  assert.deepEqual(resolveLimitedTextureSize(512, 2048, 1024), {
    width: 256,
    height: 1024,
    changed: true,
  })
})
