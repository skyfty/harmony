import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSceneStore } from '@/stores/sceneStore'
import { useAssetCacheStore } from '@/stores/assetCacheStore'
import type { ProjectAsset } from '@/types/project-asset'
import { applySceneOperations } from '@/agent/operations'
import { queryScene } from '@/agent/query'

describe('Agent scene transactions', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'agent-transaction-test'
    store.currentSceneMeta = {
      name: 'Agent transaction test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'agent-test-project',
    }
    store.isSceneReady = true
  })

  it('commits a batch as one undo entry and one revision', async () => {
    const store = useSceneStore()
    const initialUndoCount = store.undoStack.length
    const initialRevision = store.sceneRevision
    await store.runAgentTransaction(() => {
      const first = new THREE.Group()
      first.name = 'Agent Group A'
      store.addSceneNode({ nodeType: 'Group', object: first, name: first.name })
      const second = new THREE.Group()
      second.name = 'Agent Group B'
      store.addSceneNode({ nodeType: 'Group', object: second, name: second.name })
    })
    expect(store.undoStack).toHaveLength(initialUndoCount + 1)
    expect(store.sceneRevision).toBe(initialRevision + 1)
    expect(store.getNodeById(store.nodes.find((node) => node.name === 'Agent Group A')?.id ?? ''))
      .toBeTruthy()
    vi.clearAllTimers()
  })

  it('rolls back content and history when a batch fails', async () => {
    const store = useSceneStore()
    const initialNodeCount = store.nodes.length
    const initialUndoCount = store.undoStack.length
    const initialRevision = store.sceneRevision

    await expect(store.runAgentTransaction(() => {
      const group = new THREE.Group()
      group.name = 'Rolled Back Group'
      store.addSceneNode({ nodeType: 'Group', object: group, name: group.name })
      throw new Error('forced failure')
    })).rejects.toThrow('forced failure')

    expect(store.nodes).toHaveLength(initialNodeCount)
    expect(store.nodes.some((node) => node.name === 'Rolled Back Group')).toBe(false)
    expect(store.undoStack).toHaveLength(initialUndoCount)
    expect(store.sceneRevision).toBe(initialRevision)
    vi.clearAllTimers()
  })

  it('persists an Agent camera update as one revision without altering scene nodes', () => {
    const store = useSceneStore()
    const initialNodeCount = store.nodes.length
    const initialRevision = store.sceneRevision
    const changed = store.setAgentCameraState({
      position: { x: 12, y: 8, z: 14 },
      target: { x: 1, y: 0, z: 2 },
      fov: 55,
    }, {
      projection: 'orthographic',
      controlMode: 'orbit',
    })
    expect(changed).toBe(true)
    expect(store.sceneRevision).toBe(initialRevision + 1)
    expect(store.nodes).toHaveLength(initialNodeCount)
    expect(store.camera).toMatchObject({
      position: { x: 12, y: 8, z: 14 },
      target: { x: 1, y: 0, z: 2 },
      fov: 55,
    })
    expect(store.viewportSettings.cameraProjection).toBe('orthographic')
    expect(store.viewportSettings.cameraControlMode).toBe('orbit')
    vi.clearAllTimers()
  })

  it('tracks a local asset import as one undoable catalog revision', async () => {
    const store = useSceneStore()
    const before = store.snapshotAssetCatalog()
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length
    const asset: ProjectAsset = {
      id: 'sha256-agent-asset',
      name: 'Agent texture',
      type: 'image',
      downloadUrl: 'agent-texture.png',
      previewColor: '#ffffff',
      thumbnail: null,
      description: 'Agent texture',
      extension: 'png',
      gleaned: true,
      source: { type: 'local' },
    }

    store.registerAsset(asset, { autoSave: false })
    store.commitAssetCatalogImport(before)

    expect(store.findAssetInCatalog(asset.id)?.name).toBe('Agent texture')
    expect(store.sceneRevision).toBe(initialRevision + 1)
    expect(store.undoStack).toHaveLength(initialUndoCount + 1)

    await store.undo()
    expect(store.findAssetInCatalog(asset.id)).toBeNull()

    await store.redo()
    expect(store.findAssetInCatalog(asset.id)?.name).toBe('Agent texture')
    vi.clearAllTimers()
  })

  it('repairs a cached local asset registry entry as one undoable revision', async () => {
    const store = useSceneStore()
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const assetId = 'cached-model-asset'
    const assetCache = useAssetCacheStore()
    Object.assign(assetCache.ensureEntry(assetId), {
      status: 'cached',
      blob: new Blob(['glb'], { type: 'model/gltf-binary' }),
      size: 3,
      mimeType: 'model/gltf-binary',
      filename: 'cached-model.glb',
    })
    const object = new THREE.Group()
    object.name = 'Cached model root'
    const node = store.addSceneNode({
      nodeType: 'Group',
      object,
      name: object.name,
    })
    node.sourceAssetId = assetId

    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length
    const result = await applySceneOperations(store, {
      expectedRevision: initialRevision,
      operations: [{
        op: 'asset.registry.set',
        assetId,
        entry: {
          sourceType: 'package',
          zipPath: `local::${assetId}`,
          assetType: 'model',
          name: 'Cached model',
        },
      }],
    })

    expect(result.afterRevision).toBe(initialRevision + 1)
    expect(store.undoStack).toHaveLength(initialUndoCount + 1)
    expect(store.assetRegistry[assetId]).toMatchObject({
      sourceType: 'package',
      zipPath: `local::${assetId}`,
      bytes: 3,
    })
    expect(queryScene(store, { assetId }).assets?.[0]).toMatchObject({
      requestedAssetId: assetId,
      canonicalAssetId: assetId,
      runtimeValid: true,
      diagnosticCode: null,
      registryEntry: {
        sourceType: 'package',
        validForRuntime: true,
        zipPath: `local::${assetId}`,
      },
      cache: {
        status: 'cached',
        hasData: true,
        size: 3,
      },
    })

    await store.undo()
    expect(store.assetRegistry[assetId]).toBeUndefined()
    vi.clearAllTimers()
  })

  it('rejects invalid registry entries without changing scene history', async () => {
    const store = useSceneStore()
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    await expect(applySceneOperations(store, {
      operations: [{
        op: 'asset.registry.set',
        assetId: 'invalid-entry-asset',
        entry: {
          sourceType: 'url',
          url: '   ',
        },
      }],
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })

    expect(store.sceneRevision).toBe(initialRevision)
    expect(store.undoStack).toHaveLength(initialUndoCount)
    expect(store.assetRegistry['invalid-entry-asset']).toBeUndefined()
    vi.clearAllTimers()
  })
})
