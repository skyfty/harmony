import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampGaussianSplatClip,
  clampGaussianSplatNormalization,
  resolveGaussianSplatSettings,
  DEFAULT_GAUSSIAN_SPLAT_RENDER_DEFAULTS,
} from '../gaussianSplatConfig.ts'

test('component overrides inherit omitted settings and clamp values', () => {
  const resolved = resolveGaussianSplatSettings(
    {
      ...DEFAULT_GAUSSIAN_SPLAT_RENDER_DEFAULTS,
      appearance: { opacity: 0.7, tint: [1, 0.8, 0.6], brightness: 1.2 },
      performance: { quality: 'high', lod: 2, maxGaussians: 500_000 },
    },
    {
      appearance: { opacity: 2 },
      performance: { quality: 'medium', lod: null },
    },
  )
  assert.equal(resolved.appearance.opacity, 1)
  assert.deepEqual(resolved.appearance.tint, [1, 0.8, 0.6])
  assert.equal(resolved.performance.quality, 'medium')
  assert.equal(resolved.performance.lod, null)
  assert.equal(resolved.performance.maxGaussians, 500_000)
})

test('clip bounds are ordered and axis normalization cannot duplicate an axis', () => {
  assert.deepEqual(clampGaussianSplatClip({ min: [3, 2, 1], max: [1, 4, -1] }), {
    enabled: false,
    min: [1, 2, -1],
    max: [3, 4, 1],
  })
  const normalization = clampGaussianSplatNormalization({
    sourceUp: '+Z',
    sourceForward: '-Z',
    unitScale: 0,
  })
  assert.equal(normalization.unitScale, 1e-9)
  assert.notEqual(normalization.sourceForward.slice(1), normalization.sourceUp.slice(1))
})
