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

function createLockCharacterAndMoveBehaviors(
  targetNodeId: string | null,
  releaseAnimationTargetNodeId: string | null,
  durationSeconds = 10,
) {
  return [{
    id: 'lock-character-and-move-step',
    name: 'Lock character and move',
    action: 'click',
    sequenceId: 'lock-character-and-move-sequence',
    script: {
      type: 'lockCharacterAndMove',
      params: {
        durationSeconds,
        targetNodeId,
        releaseAnimationTargetNodeId,
      },
    },
  }]
}

describe('lock character and move Agent operations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'agent-lock-character-move-test'
    store.currentSceneMeta = {
      name: 'Agent lock character and move test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'agent-test-project',
    }
    store.isSceneReady = true
  })

  it('accepts a valid target and animation release node', async () => {
    const store = useSceneStore()
    const behaviorNode = createTestNode(store, 'Behavior node')
    const exitNode = createTestNode(store, 'Exit node')
    const animationNode = createTestNode(store, 'Animation node')
    const flushSpy = vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const beforeRevision = store.sceneRevision

    const result = await applySceneOperations(store, {
      expectedRevision: beforeRevision,
      label: 'Configure lock character and move',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: behaviorNode.id,
          behaviors: createLockCharacterAndMoveBehaviors(exitNode.id, animationNode.id),
        },
      }],
    })

    const updated = store.getNodeById(behaviorNode.id)
    const behavior = updated?.components?.behavior as
      | SceneNodeComponentState<BehaviorComponentProps>
      | undefined
    expect(result.afterRevision).toBe(beforeRevision + 1)
    expect(behavior?.props.behaviors[0]?.script).toEqual({
      type: 'lockCharacterAndMove',
      params: {
        durationSeconds: 10,
        targetNodeId: exitNode.id,
        releaseAnimationTargetNodeId: animationNode.id,
      },
    })
    expect(flushSpy).toHaveBeenCalledOnce()
    vi.clearAllTimers()
  })

  it('rejects a missing move target without changing the revision', async () => {
    const store = useSceneStore()
    const behaviorNode = createTestNode(store, 'Behavior node')
    const revision = store.sceneRevision

    await expect(applySceneOperations(store, {
      expectedRevision: revision,
      label: 'Reject missing move target',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: behaviorNode.id,
          behaviors: createLockCharacterAndMoveBehaviors(null, null),
        },
      }],
    })).rejects.toThrow('targetNodeId is required')
    expect(store.sceneRevision).toBe(revision)
    vi.clearAllTimers()
  })

  it('rejects a negative duration without changing the revision', async () => {
    const store = useSceneStore()
    const behaviorNode = createTestNode(store, 'Behavior node')
    const exitNode = createTestNode(store, 'Exit node')
    const revision = store.sceneRevision

    await expect(applySceneOperations(store, {
      expectedRevision: revision,
      label: 'Reject negative lock duration',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: behaviorNode.id,
          behaviors: createLockCharacterAndMoveBehaviors(exitNode.id, null, -1),
        },
      }],
    })).rejects.toThrow('durationSeconds must be a non-negative finite number')
    expect(store.sceneRevision).toBe(revision)
    vi.clearAllTimers()
  })
})
