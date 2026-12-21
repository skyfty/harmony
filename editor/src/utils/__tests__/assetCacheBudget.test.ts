import { describe, expect, it } from 'vitest'
import { AssetCache } from '@schema/assetCache'

function payload(bytes: number): Blob {
  return new Blob([new Uint8Array(bytes)])
}

describe('AssetCache memory budget', () => {
  it('evicts least-recently-used entries to stay within the byte budget', async () => {
    const cache = new AssetCache({ maxEntries: 10, maxBytes: 100 })
    await cache.storeBlob('first', payload(60))
    await cache.storeBlob('second', payload(60))

    const result = cache.evictIfNeeded()

    expect(result.evictedEntries).toBe(1)
    expect(result.remainingBytes).toBe(60)
    expect(result.overBudget).toBe(false)
    expect(cache.getInMemoryBytes()).toBe(60)
  })

  it('does not evict a pinned parse input', async () => {
    const cache = new AssetCache({ maxEntries: 10, maxBytes: 100 })
    cache.pin('active')
    await cache.storeBlob('active', payload(60))
    await cache.storeBlob('queued', payload(60))

    expect(cache.evictIfNeeded('queued').overBudget).toBe(true)
    expect(cache.peekEntry('active')?.blob?.size).toBe(60)

    cache.unpin('active')
    const afterRelease = cache.evictIfNeeded()
    expect(afterRelease.overBudget).toBe(false)
    expect(cache.getInMemoryBytes()).toBeLessThanOrEqual(100)
  })
})
