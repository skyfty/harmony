import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getCachedSkinAsset,
  getOrLoadSkinAsset,
  getUnreadySkinAssetIds,
  resetSkinRuntimeCache,
} from '@schema/skinRuntime'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  resetSkinRuntimeCache()
})

describe('skin runtime asset cache', () => {
  it('does not permanently cache transient load failures', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    let attempts = 0
    const first = await getOrLoadSkinAsset('hat-a', async () => {
      attempts += 1
      throw new Error('network')
    })
    expect(first).toBeNull()
    expect(getCachedSkinAsset('hat-a')).toBeUndefined()

    const duringCooldown = await getOrLoadSkinAsset('hat-a', async () => {
      attempts += 1
      return new THREE.Group()
    })
    expect(duringCooldown).toBeNull()
    expect(attempts).toBe(1)

    vi.advanceTimersByTime(5001)
    const retried = await getOrLoadSkinAsset('hat-a', async () => {
      attempts += 1
      return new THREE.Group()
    })
    expect(retried).toBeInstanceOf(THREE.Object3D)
    expect(getCachedSkinAsset('hat-a')).toBe(retried)
    expect(attempts).toBe(2)
  })

  it('reports in-flight slots so callers can wait before detaching old clothes', () => {
    expect(getUnreadySkinAssetIds({
      hatAssetId: 'hat-a',
      glassesAssetId: null,
      hairAssetId: 'hair-a',
      topAssetId: null,
      pantsAssetId: null,
      shoesAssetId: null,
    })).toEqual(['hat-a', 'hair-a'])
  })
})
