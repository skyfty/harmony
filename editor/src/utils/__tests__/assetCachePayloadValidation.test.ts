import { describe, expect, it, vi } from 'vitest'
import { AssetCache } from '@schema/assetCache'
import type { PersistentAssetRecord, PersistentAssetStorage } from '@schema/persistentAssetStorage'

function htmlBytes(markup: string): ArrayBuffer {
  return new TextEncoder().encode(markup).buffer
}

function createStorage(record: PersistentAssetRecord): {
  storage: PersistentAssetStorage
  deleteRecord: ReturnType<typeof vi.fn>
  putRecord: ReturnType<typeof vi.fn>
} {
  const deleteRecord = vi.fn(async () => {})
  const putRecord = vi.fn(async () => {})
  return {
    deleteRecord,
    putRecord,
    storage: {
      async get(key) {
        return key === record.key ? record : null
      },
      put: putRecord,
      delete: deleteRecord,
    },
  }
}

describe('asset payload validation', () => {
  it('drops a persisted HTML fallback for a JPEG texture', async () => {
    const bytes = htmlBytes('<!doctype html><html><body>assets</body></html>')
    const { storage, deleteRecord } = createStorage({
      key: 'sha256-wrong',
      bytes,
      size: bytes.byteLength,
      mimeType: 'text/html',
      filename: 'sha256-wrong.html',
      downloadUrl: 'http://localhost:8088/src/workers/sha256-wrong',
      storedAt: 1,
      lastAccessedAt: 1,
    })
    const cache = new AssetCache({ persistentStorage: storage })

    const hydrated = await cache.hydrateFromPersistent('6b0987e892661fe2364dbc54', {
      contentHash: 'sha256-wrong',
      expectedFilename: 'wall-texture.jpg',
    })

    expect(hydrated).toBeNull()
    expect(deleteRecord).toHaveBeenCalledWith('sha256-wrong')
  })

  it('keeps a valid persisted binary asset', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer
    const { storage, deleteRecord } = createStorage({
      key: 'sha256-valid',
      bytes,
      size: bytes.byteLength,
      mimeType: 'image/jpeg',
      filename: 'wall-texture.jpg',
      downloadUrl: 'https://example.com/wall-texture.jpg',
      storedAt: 1,
      lastAccessedAt: 1,
    })
    const cache = new AssetCache({ persistentStorage: storage })

    const hydrated = await cache.hydrateFromPersistent('6b0987e892661fe2364dbc54', {
      contentHash: 'sha256-valid',
      expectedFilename: 'wall-texture.jpg',
    })

    expect(hydrated?.status).toBe('cached')
    expect(hydrated?.mimeType).toBe('image/jpeg')
    expect(deleteRecord).not.toHaveBeenCalled()
  })

  it('drops a zero-byte persisted asset so it can be downloaded again', async () => {
    const bytes = new ArrayBuffer(0)
    const { storage, deleteRecord } = createStorage({
      key: '6b019f3692661fe2364d9803',
      bytes,
      size: 0,
      mimeType: 'application/octet-stream',
      filename: 'jLmt8nIO3cYJqIcl.glb',
      downloadUrl: 'https://v.touchmagic.cn/uploads/jLmt8nIO3cYJqIcl.glb',
      storedAt: 1,
      lastAccessedAt: 1,
    })
    const cache = new AssetCache({ persistentStorage: storage })

    const hydrated = await cache.hydrateFromPersistent('6b019f3692661fe2364d9803', {
      expectedFilename: 'jLmt8nIO3cYJqIcl.glb',
    })

    expect(hydrated).toBeNull()
    expect(deleteRecord).toHaveBeenCalledWith('6b019f3692661fe2364d9803')
  })

  it('rejects zero-byte downloads before they enter the cache', async () => {
    const bytes = new ArrayBuffer(0)
    const { storage, putRecord } = createStorage({
      key: 'unused',
      bytes: new Uint8Array([1]).buffer,
      size: 1,
      mimeType: 'application/octet-stream',
      filename: 'unused.glb',
      downloadUrl: null,
      storedAt: 1,
      lastAccessedAt: 1,
    })
    const cache = new AssetCache({ persistentStorage: storage })

    await expect(cache.storeArrayBuffer('empty-array-buffer', bytes))
      .rejects.toThrow('资源数据为空')
    await expect(cache.storeBlob('empty-blob', new Blob([])))
      .rejects.toThrow('资源数据为空')
    expect(putRecord).not.toHaveBeenCalled()
  })
})
