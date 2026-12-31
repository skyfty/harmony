import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampGaussianSplatComponentProps,
  createGaussianSplatNormalizationMatrix,
} from '../components/definitions/gaussianSplatComponent.ts'

test('component props preserve explicit null overrides', () => {
  const props = clampGaussianSplatComponentProps({
    configAssetId: ' asset-1 ',
    overrides: { performance: { lod: null, maxGaussians: null } },
  })
  assert.equal(props.configAssetId, 'asset-1')
  assert.deepEqual(props.overrides.performance, { lod: null, maxGaussians: null })
})

test('normalization maps +Z-up source into Harmony +Y-up space', () => {
  const matrix = createGaussianSplatNormalizationMatrix({
    normalization: {
      sourceUp: '+Z',
      sourceForward: '-Y',
      unitScale: 2,
      originOffset: [1, 2, 3],
    },
  })
  assert.equal(matrix.determinant(), 8)
  assert.deepEqual(
    [matrix.elements[12], matrix.elements[13], matrix.elements[14]],
    [1, 2, 3],
  )
})
