import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BehaviorComponentProps, SceneNodeComponentState } from '@schema/core'
import { createDefaultCameraShotBehaviorParams } from '@schema/behaviors/cameraShotRuntime'
import { VIEW_POINT_COMPONENT_TYPE } from '@schema/components'
import { applySceneOperations } from '@/agent/operations'
import { useSceneStore } from '@/stores/sceneStore'

function createTestNode(store: ReturnType<typeof useSceneStore>, name: string) {
  return store.addSceneNode({
    nodeType: 'Group',
    object: new THREE.Group(),
    name,
  })
}

function createViewPointNode(store: ReturnType<typeof useSceneStore>, name: string) {
  const node = createTestNode(store, name)
  if (!node) {
    throw new Error(`Failed to create ${name}`)
  }
  store.addNodeComponent(node.id, VIEW_POINT_COMPONENT_TYPE)
  return node
}

function createCameraShotBehaviors(startNodeId: string, endNodeId: string) {
  const params = createDefaultCameraShotBehaviorParams()
  params.keyframes[0]!.viewPointNodeId = startNodeId
  params.keyframes[1]!.viewPointNodeId = endNodeId
  return [{
    id: 'camera-shot-step',
    name: 'Opening fly-through',
    action: 'perform',
    sequenceId: 'camera-shot-sequence',
    script: {
      type: 'cameraShot',
      params,
    },
  }]
}

describe('Camera Shot behavior Agent operations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'agent-camera-shot-test'
    store.currentSceneMeta = {
      name: 'Agent camera shot test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'agent-test-project',
    }
    store.isSceneReady = true
  })

  it('validates and applies a Camera Shot behavior atomically', async () => {
    const store = useSceneStore()
    const start = createViewPointNode(store, 'Shot Start')
    const end = createViewPointNode(store, 'Shot End')
    const behaviorNode = createTestNode(store, 'Camera Shot Behavior')
    const flushSpy = vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const revision = store.sceneRevision
    const behaviors = createCameraShotBehaviors(start!.id, end!.id)
    const cameraShot = behaviors[0]!.script.params
    cameraShot.opening = {
      mode: 'transition',
      durationSeconds: 1,
      easing: 'linear',
    }

    const result = await applySceneOperations(store, {
      expectedRevision: revision,
      label: 'Create camera shot',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: behaviorNode!.id,
          behaviors,
        },
      }],
    })

    const component = store.getNodeById(behaviorNode!.id)?.components?.behavior as
      | SceneNodeComponentState<BehaviorComponentProps>
      | undefined
    expect(result.afterRevision).toBe(revision + 1)
    expect(component?.props.behaviors[0]?.script.type).toBe('cameraShot')
    if (component?.props.behaviors[0]?.script.type !== 'cameraShot') {
      throw new Error('expected cameraShot script')
    }
    expect(component.props.behaviors[0].script.params.opening).toEqual({
      mode: 'cut',
      durationSeconds: 0,
      easing: 'linear',
    })
    expect(flushSpy).toHaveBeenCalledOnce()
    vi.clearAllTimers()
  })

  it('rejects missing View Point references without changing the revision', async () => {
    const store = useSceneStore()
    const start = createViewPointNode(store, 'Shot Start')
    const behaviorNode = createTestNode(store, 'Invalid Camera Shot Behavior')
    const revision = store.sceneRevision

    await expect(applySceneOperations(store, {
      expectedRevision: revision,
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'replace',
        args: {
          nodeId: behaviorNode!.id,
          behaviors: createCameraShotBehaviors(start!.id, 'missing-view-point'),
        },
      }],
    })).rejects.toThrow('Camera Shot View Point missing-view-point')
    expect(store.sceneRevision).toBe(revision)
    vi.clearAllTimers()
  })
})
