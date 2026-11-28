import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectAsset } from '@/types/project-asset'
import type { SceneAssetCatalogSnapshot } from '@/types/scene-history-entry'
import { deleteAssetsFromAgent } from '@/agent/assetDeleteOperations'
import { queryScene } from '@/agent/query'

vi.mock('@/agent/query', () => ({
  queryScene: vi.fn(),
}))

const mockedQueryScene = vi.mocked(queryScene)

function createAsset(id: string, internal = false): ProjectAsset {
  return {
    id,
    name: `${id}.jpg`,
    type: 'image',
    downloadUrl: id,
    previewColor: '#ffffff',
    thumbnail: null,
    description: id,
    extension: 'jpg',
    imageWidth: 512,
    imageHeight: 512,
    gleaned: true,
    internal,
    source: { type: 'local' },
  }
}

function queryResult(assetId: string, referencePaths: string[] = []) {
  return {
    sceneId: 'asset-delete-test',
    sceneName: 'Asset Delete Test',
    sceneRevision: 7,
    totalMatched: 0,
    nodes: [],
    assets: [{
      requestedAssetId: assetId,
      canonicalAssetId: assetId,
      referencePaths,
    }],
    nextCursor: null,
  } as never
}

function createStore(assets: ProjectAsset[]) {
  const snapshot: SceneAssetCatalogSnapshot = {
    assetCatalog: {
      'dir-assets-root': assets,
    },
    assetManifest: null,
    assetRegistry: {},
    activeDirectoryId: 'dir-assets-root',
    selectedAssetId: null,
  }
  const store = {
    isSceneReady: true,
    currentSceneId: 'asset-delete-test',
    sceneRevision: 7,
    collectCatalogAssetMap: vi.fn(() => new Map(assets.map((asset) => [asset.id, asset]))),
    snapshotAssetCatalog: vi.fn(() => snapshot),
    restoreAssetCatalogSnapshot: vi.fn(),
    deleteProjectAssets: vi.fn(async (assetIds: string[]) => assetIds),
  }
  return store
}

describe('Agent asset deletion', () => {
  beforeEach(() => {
    mockedQueryScene.mockReset()
  })

  it('deletes unreferenced assets without auto-saving and retains cache for undo', async () => {
    const store = createStore([createAsset('sha256-old')])
    mockedQueryScene.mockReturnValue(queryResult('sha256-old'))

    const result = await deleteAssetsFromAgent(store as never, {
      expectedRevision: 7,
      assetIds: ['sha256-old'],
    })

    expect(store.deleteProjectAssets).toHaveBeenCalledWith(
      ['sha256-old'],
      {
        autoSave: false,
        retainCache: true,
        captureAssetCatalogHistory: true,
      },
    )
    expect(result).toMatchObject({
      beforeRevision: 7,
      afterRevision: 7,
      deletedAssetIds: ['sha256-old'],
      retainedCacheAssetIds: ['sha256-old'],
      saved: false,
    })
  })

  it('rejects a stale scene revision before checking references', async () => {
    const store = createStore([createAsset('sha256-old')])

    await expect(deleteAssetsFromAgent(store as never, {
      expectedRevision: 6,
      assetIds: ['sha256-old'],
    })).rejects.toMatchObject({ code: 'STALE_REVISION' })

    expect(mockedQueryScene).not.toHaveBeenCalled()
    expect(store.deleteProjectAssets).not.toHaveBeenCalled()
  })

  it('returns all reference paths when an asset is still in use', async () => {
    const store = createStore([createAsset('sha256-old')])
    mockedQueryScene.mockReturnValue(queryResult('sha256-old', [
      'nodes.Wall 09(id).components.wall.props.bodyTextureAssetId',
    ]))

    await expect(deleteAssetsFromAgent(store as never, {
      expectedRevision: 7,
      assetIds: ['sha256-old'],
    })).rejects.toMatchObject({
      code: 'ASSET_IN_USE',
      details: {
        referencePathsByAssetId: {
          'sha256-old': [
            'nodes.Wall 09(id).components.wall.props.bodyTextureAssetId',
          ],
        },
      },
    })

    expect(store.deleteProjectAssets).not.toHaveBeenCalled()
  })

  it('rejects missing and internal catalog assets', async () => {
    const store = createStore([createAsset('sha256-internal', true)])
    mockedQueryScene.mockReturnValue(queryResult('sha256-internal'))

    await expect(deleteAssetsFromAgent(store as never, {
      assetIds: ['sha256-missing'],
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })

    await expect(deleteAssetsFromAgent(store as never, {
      assetIds: ['sha256-internal'],
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })

    expect(store.deleteProjectAssets).not.toHaveBeenCalled()
  })
})
