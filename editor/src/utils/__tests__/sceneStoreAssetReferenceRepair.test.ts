import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { SceneNode } from '@schema/core'
import {
  resetSceneNodeIndexCache,
  useSceneStore,
} from '@/stores/sceneStore'
import { extractSurfaceImageMetadataFromUserData } from '@/utils/surfaceImageDecal'

function findNode(nodes: SceneNode[], nodeId: string): SceneNode | null {
  for (const node of nodes) {
    if (node.id === nodeId) {
      return node
    }
    const child = node.children ? findNode(node.children, nodeId) : null
    if (child) {
      return child
    }
  }
  return null
}

function createSurfaceImageNode(): SceneNode {
  return {
    id: 'surface-image',
    name: 'Surface Image 01',
    nodeType: 'Mesh',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    visible: true,
    userData: {
      __surfaceImage: {
        version: 1,
        assetId: 'sha256-stale',
        targetNodeId: 'target',
        attachmentMode: 'world',
        widthMeters: 1,
        heightMeters: 1,
      },
    },
    materials: [{
      id: 'material',
      type: 'MeshBasicMaterial',
      textures: {
        albedo: { assetId: 'server-image' },
      },
    }],
  } as unknown as SceneNode
}

beforeEach(() => {
  setActivePinia(createPinia())
  resetSceneNodeIndexCache()
})

describe('scene store asset reference repair', () => {
  it('previews without revision changes and applies as one undoable revision', async () => {
    const store = useSceneStore()
    store.currentSceneId = 'scene-asset-repair'
    store.currentSceneMeta = {
      name: 'Asset Repair',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'project',
    }
    store.isSceneReady = true
    store.nodes = [createSurfaceImageNode()]
    store.assetCatalog = {
      images: [{
        id: 'server-image',
        name: 'server.png',
        type: 'image',
        downloadUrl: 'https://assets.example.test/server.png',
        previewColor: '#ffffff',
        gleaned: false,
      }],
    }
    store.assetRegistry = {
      'server-image': {
        sourceType: 'server',
        serverAssetId: 'server-image',
        resolvedUrl: 'https://assets.example.test/server.png',
        assetType: 'image',
      },
    }
    const beforeRevision = store.sceneRevision
    const beforeUndoCount = store.undoStack.length

    const preview = await store.repairAssetReferences({ mode: 'preview' })

    expect(preview).toMatchObject({
      changed: false,
      beforeRevision,
      afterRevision: beforeRevision,
      blockingIssueCountBefore: 1,
      blockingIssueCountAfter: 1,
      unresolved: [],
    })
    expect(preview.changes).toHaveLength(1)
    expect(store.sceneRevision).toBe(beforeRevision)

    const applied = await store.repairAssetReferences({
      mode: 'apply',
      expectedRevision: beforeRevision,
    })

    expect(applied).toMatchObject({
      changed: true,
      beforeRevision,
      afterRevision: beforeRevision + 1,
      blockingIssueCountBefore: 1,
      blockingIssueCountAfter: 0,
    })
    expect(extractSurfaceImageMetadataFromUserData(store.getNodeById('surface-image')?.userData)?.assetId)
      .toBe('server-image')
    expect(store.undoStack).toHaveLength(beforeUndoCount + 1)
    const historyEntry = store.undoStack[store.undoStack.length - 1]
    expect(
      historyEntry?.kind === 'content-snapshot'
        ? extractSurfaceImageMetadataFromUserData(historyEntry.nodes[0]?.userData)?.assetId
        : null,
    ).toBe('sha256-stale')

    expect(await store.undo()).toBe(true)
    expect(extractSurfaceImageMetadataFromUserData(findNode(store.nodes, 'surface-image')?.userData)?.assetId)
      .toBe('sha256-stale')
  })

  it('rejects apply when the expected revision is stale', async () => {
    const store = useSceneStore()
    store.currentSceneId = 'scene-asset-repair-stale'
    store.currentSceneMeta = {
      name: 'Asset Repair Stale',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'project',
    }
    store.isSceneReady = true
    store.nodes = [createSurfaceImageNode()]

    await expect(store.repairAssetReferences({
      mode: 'apply',
      expectedRevision: store.sceneRevision + 1,
    })).rejects.toThrow('Scene revision changed before asset reference repair')
  })
})
