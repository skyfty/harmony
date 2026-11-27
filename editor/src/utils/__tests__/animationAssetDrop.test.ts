import { describe, expect, it } from 'vitest'
import type { ProjectAsset } from '@/types/project-asset'
import {
  appendAnimationAssetId,
  isAnimationAssetDropAsset,
  parseAnimationAssetDragId,
} from '@/utils/animationAssetDrop'

function createAsset(type: ProjectAsset['type']): ProjectAsset {
  return {
    id: `asset-${type}`,
    name: `asset.${type}`,
    type,
    downloadUrl: `asset-${type}`,
    previewColor: '#ffffff',
    thumbnail: null,
    gleaned: true,
  }
}

describe('animation asset drop helpers', () => {
  it('parses AssetsPanel payloads and falls back to the active drag id', () => {
    expect(parseAnimationAssetDragId('{"assetId":" skeleton "}', null)).toBe('skeleton')
    expect(parseAnimationAssetDragId('', ' skeleton ')).toBe('skeleton')
    expect(parseAnimationAssetDragId('malformed', 'fallback')).toBe('fallback')
    expect(parseAnimationAssetDragId(null, null)).toBeNull()
  })

  it('accepts only model and mesh assets', () => {
    expect(isAnimationAssetDropAsset(createAsset('model'))).toBe(true)
    expect(isAnimationAssetDropAsset(createAsset('mesh'))).toBe(true)
    expect(isAnimationAssetDropAsset(createAsset('image'))).toBe(false)
    expect(isAnimationAssetDropAsset(null)).toBe(false)
  })

  it('appends one asset while preserving order and removing duplicates', () => {
    expect(appendAnimationAssetId(['first', ' second ', 'first'], 'third')).toEqual([
      'first',
      'second',
      'third',
    ])
    expect(appendAnimationAssetId(['first'], ' first ')).toEqual(['first'])
    expect(appendAnimationAssetId([], 'next')).toEqual(['next'])
  })
})
