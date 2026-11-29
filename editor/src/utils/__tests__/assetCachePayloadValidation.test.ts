import { describe, expect, it, vi } from 'vitest'
import { AssetCache } from '@schema/assetCache'
import type { PersistentAssetRecord, PersistentAssetStorage } from '@schema/persistentAssetStorage'

function htmlBytes(markup: string): ArrayBuffer {
  return new TextEncoder().encode(markup).buffer
}

function createStorage(record: PersistentAssetRecord): {
  storage: PersistentAssetStorage
  deleteRecord: ReturnType<typeof vi.fn>
} {
  const deleteRecord = vi.fn(async () => {})
  return {
    deleteRecord,
    storage: {
      async get(key) {
        return key === record.key ? record : null
      },
      async put() {},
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
})
