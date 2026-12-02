import { describe, expect, it } from 'vitest'
import { rewriteAssetReferenceIds } from '../assetReferenceRewrite'

describe('asset reference rewriting', () => {
  it('rewrites nested asset ids including Surface Image metadata', () => {
    const value = {
      __surfaceImage: {
        assetId: 'local-image',
        targetNodeId: 'target-node',
      },
      authored: {
        thumbnailAssetId: 'local-image',
        dependencyAssetIds: ['local-image', 'other-asset'],
      },
      nodeId: 'local-image',
    }

    expect(rewriteAssetReferenceIds(value, 'local-image', 'server-image')).toBe(true)
    expect(value).toEqual({
      __surfaceImage: {
        assetId: 'server-image',
        targetNodeId: 'target-node',
      },
      authored: {
        thumbnailAssetId: 'server-image',
        dependencyAssetIds: ['server-image', 'other-asset'],
      },
      nodeId: 'local-image',
    })
  })

  it('does not treat prefab source metadata or unrelated values as asset references', () => {
    const value = {
      __prefabAssetId: 'local-image',
      profileId: 'local-image',
      label: 'local-image',
      nested: {
        sourceAssetId: 'different-asset',
      },
    }

    expect(rewriteAssetReferenceIds(value, 'local-image', 'server-image')).toBe(false)
    expect(value.__prefabAssetId).toBe('local-image')
    expect(value.profileId).toBe('local-image')
    expect(value.label).toBe('local-image')
  })
})
