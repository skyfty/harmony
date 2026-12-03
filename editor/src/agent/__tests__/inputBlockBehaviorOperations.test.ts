import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BehaviorComponentProps, SceneNodeComponentState } from '@schema/core'
import { applySceneOperations } from '@/agent/operations'
import { useSceneStore } from '@/stores/sceneStore'

function createTestNode(
  store: ReturnType<typeof useSceneStore>,
  name: string,
) {
  const object = new THREE.Group()
  object.name = name
  return store.addSceneNode({
    nodeType: 'Group',
    object,
    name,
  })
}

function createInputBlockBehaviors(durationSeconds: number) {
  return [{
    id: 'block-input-step',
    name: 'Block gameplay input',
    action: 'click',
    sequenceId: 'block-input-sequence',
    script: {
      type: 'blockInput',
      params: { durationSeconds },
    },
  }]
}

describe('input block behavior Agent operations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'agent-input-block-test'
    store.currentSceneMeta = {
      name: 'Agent input block test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'agent-test-project',
    }
    store.isSceneReady = true
  })

  it('accepts and normalizes a valid input block duration', async () => {
    const store = useSceneStore()
    const node = createTestNode(store, 'Input block behavior test node')
    const flushSpy = vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const beforeRevision = store.sceneRevision

    const result = await applySceneOperations(store, {
      expectedRevision: beforeRevision,
      label: 'Configure input block',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: node.id,
          behaviors: createInputBlockBehaviors(2.5),
        },
      }],
    })

    const updated = store.getNodeById(node.id)
    const behavior = updated?.components?.behavior as
      | SceneNodeComponentState<BehaviorComponentProps>
      | undefined
    expect(result.afterRevision).toBe(beforeRevision + 1)
    expect(behavior?.props.behaviors[0]?.script).toEqual({
      type: 'blockInput',
      params: { durationSeconds: 2.5 },
    })
    expect(flushSpy).toHaveBeenCalledOnce()
    vi.clearAllTimers()
  })

  it('rejects a negative input block duration without changing the revision', async () => {
    const store = useSceneStore()
    const node = createTestNode(store, 'Invalid input block behavior test node')
    const revision = store.sceneRevision

    await expect(applySceneOperations(store, {
      expectedRevision: revision,
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: node.id,
          behaviors: createInputBlockBehaviors(-1),
        },
      }],
    })).rejects.toThrow('Block input durationSeconds')
    expect(store.sceneRevision).toBe(revision)
    vi.clearAllTimers()
  })
})
