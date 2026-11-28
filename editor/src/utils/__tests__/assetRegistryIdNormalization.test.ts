import { describe, expect, it } from 'vitest'
import {
  buildAssetRegistryAliasMap,
  normalizeAssetIdWithRegistry,
  withCatalogContentHashes,
} from '../assetRegistryIdNormalization'

describe('asset registry id normalization', () => {
  it('resolves content-hash references to the canonical catalog id', () => {
    const registry = {
      'catalog-image': {
        sourceType: 'server' as const,
        serverAssetId: 'catalog-image',
        resolvedUrl: 'https://assets.example.test/catalog-image.png',
        contentHash: 'sha256-content',
      },
    }

    expect(buildAssetRegistryAliasMap(registry).get('sha256-content')).toBe('catalog-image')
    expect(normalizeAssetIdWithRegistry('sha256-content', registry)).toBe('catalog-image')
  })

  it('keeps canonical ids authoritative when aliases collide', () => {
    const registry = {
      'actual-asset': {
        sourceType: 'server' as const,
        resolvedUrl: 'https://assets.example.test/actual.glb',
      },
      'other-asset': {
        sourceType: 'server' as const,
        serverAssetId: 'actual-asset',
        resolvedUrl: 'https://assets.example.test/other.glb',
      },
    }

    expect(normalizeAssetIdWithRegistry('actual-asset', registry)).toBe('actual-asset')
  })

  it('adds catalog content hashes to legacy registry entries', () => {
    const registry = withCatalogContentHashes({
      'catalog-image': {
        sourceType: 'server',
        serverAssetId: 'catalog-image',
        resolvedUrl: 'https://assets.example.test/catalog-image.png',
      },
    }, {
      root: [{
        id: 'catalog-image',
        contentHash: 'sha256-content',
      }],
    })

    expect(registry['catalog-image']?.contentHash).toBe('sha256-content')
    expect(normalizeAssetIdWithRegistry('sha256-content', registry)).toBe('catalog-image')
  })
})
