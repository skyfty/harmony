import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SceneNode, SceneNodeComponentState } from '@schema/core'
import type { AnimationComponentProps } from '@schema/components'
import { resetExternalAnimationAssetCache } from '@schema/externalAnimationAssetCache'
import { applySceneOperations } from '@/agent/operations'
import {
  registerRuntimeObject,
  resetSceneNodeIndexCache,
  useSceneStore,
} from '@/stores/sceneStore'
import type { ProjectAsset } from '@/types/project-asset'

const externalLoaderState = vi.hoisted(() => ({
  object: null as THREE.Object3D | null,
}))

vi.mock('@/utils/externalAnimationClipOptions', () => ({
  loadExternalAnimationObject: vi.fn(async () => externalLoaderState.object),
}))

const ANIMATION_ASSET_ID = 'wave-skeleton-animation'

function createExternalAnimationObject(
  trackName = 'root.x.position',
  clipName = 'Wave',
): THREE.Object3D {
  const object = new THREE.Group()
  object.name = 'External animation'
  const track = new THREE.VectorKeyframeTrack(
    trackName,
    [0, 2],
    [0, 0, 0, 0, 0, 0],
  )
  ;(object as THREE.Object3D & { animations: THREE.AnimationClip[] }).animations = [
    new THREE.AnimationClip(clipName, 2, [track]),
  ]
  return object
}

function createAnimationAsset(): ProjectAsset {
  return {
    id: ANIMATION_ASSET_ID,
    name: 'wave_skeleton.glb',
    type: 'model',
    downloadUrl: ANIMATION_ASSET_ID,
    previewColor: '#ffffff',
    thumbnail: null,
    description: 'Animation-only skeleton asset',
    extension: 'glb',
    gleaned: true,
    source: { type: 'local' },
  }
}

type AnimationFixture = {
  store: ReturnType<typeof useSceneStore>
  node: SceneNode
  component: SceneNodeComponentState<AnimationComponentProps>
}

function createAnimationFixture(): AnimationFixture {
  const store = useSceneStore()
  const runtimeObject = new THREE.Group()
  runtimeObject.name = 'wave.glb'
  const bone = new THREE.Group()
  bone.name = 'root.x'
  runtimeObject.add(bone)

  const node = store.addSceneNode({
    nodeType: 'Group',
    object: runtimeObject,
    name: 'wave.glb',
  })
  node.sourceAssetId = 'wave-model-asset'
  registerRuntimeObject(node.id, runtimeObject)
  store.registerAsset(createAnimationAsset(), { autoSave: false })

  const added = store.addNodeComponent(node.id, 'animationComponent')
  if (!added) {
    throw new Error('Animation component fixture could not be created')
  }
  store.updateNodeComponentProps(node.id, added.component.id, {
    defaultClipName: 'Wave',
    animationAssetIds: [],
    autoplay: true,
    loop: true,
    timeScale: 1,
  })
  const component = node.components?.animationComponent as
    | SceneNodeComponentState<AnimationComponentProps>
    | undefined
  if (!component) {
    throw new Error('Animation component fixture was not attached')
  }
  return { store, node, component }
}

describe('animation.bind_assets Agent operation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    resetSceneNodeIndexCache()
    resetExternalAnimationAssetCache()
    externalLoaderState.object = createExternalAnimationObject()
    const store = useSceneStore()
    store.currentSceneId = 'animation-binding-test'
    store.currentSceneMeta = {
      name: 'Animation binding test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'animation-binding-project',
    }
    store.isSceneReady = true
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('binds external clips as one undoable revision and preserves playback settings', async () => {
    const { store, node, component } = createAnimationFixture()
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    const result = await applySceneOperations(store, {
      expectedRevision: initialRevision,
      operations: [{
        op: 'animation.bind_assets',
        nodeId: node.id,
        componentId: component.id,
        animationAssetIds: [ANIMATION_ASSET_ID, ` ${ANIMATION_ASSET_ID} `],
        defaultClipName: 'Wave',
      }],
    })

    const nextComponent = node.components?.animationComponent as
      | SceneNodeComponentState<AnimationComponentProps>
      | undefined
    expect(nextComponent?.props).toMatchObject({
      animationAssetIds: [ANIMATION_ASSET_ID],
      defaultClipName: 'Wave',
      autoplay: true,
      loop: true,
      timeScale: 1,
    })
    expect(result.afterRevision).toBe(initialRevision + 1)
    expect(store.undoStack).toHaveLength(initialUndoCount + 1)
    expect(result.results[0]).toMatchObject({
      animationAssetIds: [ANIMATION_ASSET_ID],
      clipNames: ['Wave'],
      defaultClipName: 'Wave',
      verifiedClipName: 'Wave',
      unresolvedTargets: [],
    })

    await store.undo()
    const restoredComponent = store.getNodeById(node.id)?.components?.animationComponent as
      | SceneNodeComponentState<AnimationComponentProps>
      | undefined
    expect(restoredComponent?.props).toMatchObject({
      animationAssetIds: [],
      defaultClipName: 'Wave',
      autoplay: true,
      loop: true,
      timeScale: 1,
    })
  })

  it('rejects a node without an Animation component without changing history', async () => {
    const store = useSceneStore()
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const runtimeObject = new THREE.Group()
    const node = store.addSceneNode({
      nodeType: 'Group',
      object: runtimeObject,
      name: 'No animation component',
    })
    registerRuntimeObject(node.id, runtimeObject)
    store.registerAsset(createAnimationAsset(), { autoSave: false })
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    await expect(applySceneOperations(store, {
      operations: [{
        op: 'animation.bind_assets',
        nodeId: node.id,
        animationAssetIds: [ANIMATION_ASSET_ID],
      }],
    })).rejects.toMatchObject({ code: 'COMPONENT_NOT_FOUND' })

    expect(store.sceneRevision).toBe(initialRevision)
    expect(store.undoStack).toHaveLength(initialUndoCount)
  })

  it('rejects unknown assets and blank asset ids before changing history', async () => {
    const { store, node, component } = createAnimationFixture()
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    await expect(applySceneOperations(store, {
      operations: [{
        op: 'animation.bind_assets',
        nodeId: node.id,
        componentId: component.id,
        animationAssetIds: ['missing-animation-asset'],
      }],
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    await expect(applySceneOperations(store, {
      operations: [{
        op: 'animation.bind_assets',
        nodeId: node.id,
        componentId: component.id,
        animationAssetIds: ['  '],
      }],
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })

    expect(store.sceneRevision).toBe(initialRevision)
    expect(store.undoStack).toHaveLength(initialUndoCount)
  })

  it('rejects a missing default clip and reports available clips', async () => {
    const { store, node, component } = createAnimationFixture()
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    await expect(applySceneOperations(store, {
      operations: [{
        op: 'animation.bind_assets',
        nodeId: node.id,
        componentId: component.id,
        animationAssetIds: [ANIMATION_ASSET_ID],
        defaultClipName: 'Missing Clip',
      }],
    })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { availableClipNames: ['Wave'] },
    })

    expect(store.sceneRevision).toBe(initialRevision)
    expect(store.undoStack).toHaveLength(initialUndoCount)
  })

  it('rejects clips whose tracks target missing runtime nodes', async () => {
    const { store, node, component } = createAnimationFixture()
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    externalLoaderState.object = createExternalAnimationObject('missing-bone.position')
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    await expect(applySceneOperations(store, {
      operations: [{
        op: 'animation.bind_assets',
        nodeId: node.id,
        componentId: component.id,
        animationAssetIds: [ANIMATION_ASSET_ID],
        defaultClipName: 'Wave',
      }],
    })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: {
        clipName: 'Wave',
        unresolvedTargets: ['missing-bone'],
      },
    })

    expect(store.sceneRevision).toBe(initialRevision)
    expect(store.undoStack).toHaveLength(initialUndoCount)
  })
})
