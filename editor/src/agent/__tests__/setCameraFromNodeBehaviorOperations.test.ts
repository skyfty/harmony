import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BehaviorComponentProps, SceneNodeComponentState } from '@schema/core'
import { createBehaviorTemplate } from '@schema/behaviors/definitions'
import { applySceneOperations } from '@/agent/operations'
import { useSceneStore } from '@/stores/sceneStore'

function createTestNode(store: ReturnType<typeof useSceneStore>, name: string) {
  const node = store.addSceneNode({
    nodeType: 'Empty',
    object: new THREE.Object3D(),
    name,
  })
  if (!node) throw new Error(`Failed to create ${name}`)
  return node
}

describe('Set Camera from Node behavior Agent operations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'agent-node-camera-test'
    store.currentSceneMeta = {
      name: 'Agent node camera test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'agent-test-project',
    }
    store.isSceneReady = true
  })

  it('validates and stores an explicit reference node atomically', async () => {
    const store = useSceneStore()
    const reference = createTestNode(store, 'Camera Reference')
    const behaviorNode = createTestNode(store, 'Behavior Owner')
    const flushSpy = vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const behavior = createBehaviorTemplate('perform', 'setCameraFromNode')
    if (behavior.script.type !== 'setCameraFromNode') {
      throw new Error('expected setCameraFromNode script')
    }
    behavior.script.params.targetNodeId = ` ${reference.id} `
    const revision = store.sceneRevision
    const result = await applySceneOperations(store, {
      expectedRevision: revision,
      label: 'Set camera from node',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: behaviorNode.id,
          behaviors: [behavior],
        },
      }],
    })
    const component = store.getNodeById(behaviorNode.id)?.components?.behavior as
      | SceneNodeComponentState<BehaviorComponentProps>
      | undefined
    expect(result.afterRevision).toBe(revision + 1)
    expect(component?.props.behaviors[0]?.script).toEqual({
      type: 'setCameraFromNode',
      params: { targetNodeId: reference.id },
    })
    expect(flushSpy).toHaveBeenCalledOnce()
    vi.clearAllTimers()
  })

  it('allows a null target for owner-node fallback', async () => {
    const store = useSceneStore()
    const behaviorNode = createTestNode(store, 'Behavior Owner')
    const behavior = createBehaviorTemplate('perform', 'setCameraFromNode')
    const revision = store.sceneRevision
    await applySceneOperations(store, {
      expectedRevision: revision,
      label: 'Set camera from owner node',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: behaviorNode.id,
          behaviors: [behavior],
        },
      }],
    })
    const component = store.getNodeById(behaviorNode.id)?.components?.behavior as
      | SceneNodeComponentState<BehaviorComponentProps>
      | undefined
    expect(component?.props.behaviors[0]?.script).toEqual({
      type: 'setCameraFromNode',
      params: { targetNodeId: null },
    })
    vi.clearAllTimers()
  })

  it('rejects a missing reference node without changing the revision', async () => {
    const store = useSceneStore()
    const behaviorNode = createTestNode(store, 'Behavior Owner')
    const behavior = createBehaviorTemplate('perform', 'setCameraFromNode')
    if (behavior.script.type !== 'setCameraFromNode') {
      throw new Error('expected setCameraFromNode script')
    }
    behavior.script.params.targetNodeId = 'missing-node'
    const revision = store.sceneRevision
    await expect(applySceneOperations(store, {
      expectedRevision: revision,
      label: 'Invalid node camera',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: behaviorNode.id,
          behaviors: [behavior],
        },
      }],
    })).rejects.toThrow('Set Camera from Node target missing-node was not found')
    expect(store.sceneRevision).toBe(revision)
    vi.clearAllTimers()
  })
})
