import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BehaviorComponentProps, SceneNodeComponentState } from '@schema/core'
import { applySceneOperations } from '@/agent/operations'
import { useSceneStore } from '@/stores/sceneStore'

function createBehaviorNode(
  store: ReturnType<typeof useSceneStore>,
  poseAnchorNodeId: string,
) {
  const object = new THREE.Object3D()
  object.name = 'Seat behavior'
  const node = store.addSceneNode({
    nodeType: 'Empty',
    object,
    name: 'Seat behavior',
  })
  const added = store.addNodeComponent(node.id, 'behavior')
  store.updateNodeComponentProps(node.id, added!.component.id, {
    behaviors: [{
      id: 'sit-step',
      name: 'Sit',
      action: 'approach',
      sequenceId: 'sit-sequence',
      script: {
        type: 'playAnimation',
        params: {
          targetNodeId: 'woman-animation',
          clipName: 'Sit',
          loop: false,
          waitForCompletion: false,
          holdCharacterPose: true,
          poseAnchorNodeId,
          poseOffset: { x: 0, y: -0.137, z: 0 },
        },
      },
    }],
  })
  return node
}

describe('Behavior pose exit Agent operations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'agent-pose-exit-test'
    store.currentSceneMeta = {
      name: 'Agent pose exit test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'agent-test-project',
    }
    store.isSceneReady = true
  })

  it('creates an exit anchor and binds it to the held pose in one revision', async () => {
    const store = useSceneStore()
    const poseAnchor = new THREE.Object3D()
    const poseAnchorNode = store.addSceneNode({
      nodeType: 'Empty',
      object: poseAnchor,
      name: 'Seat anchor',
    })
    const behaviorNode = createBehaviorNode(store, poseAnchorNode.id)
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
    const beforeRevision = store.sceneRevision

    const result = await applySceneOperations(store, {
      expectedRevision: beforeRevision,
      label: 'Configure pose exit anchor',
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'configure_pose_exit',
        args: {
          nodeId: behaviorNode.id,
          behaviorId: 'sit-step',
          exitAnchor: {
            name: 'Seat exit',
            parentId: null,
            local: {
              position: { x: 1, y: 0, z: 2 },
              rotation: { x: 0, y: 0.5, z: 0 },
            },
          },
        },
      }],
    })

    const updated = store.getNodeById(behaviorNode.id)
    const behavior = updated?.components?.behavior as
      | SceneNodeComponentState<BehaviorComponentProps>
      | undefined
    const script = behavior?.props.behaviors[0]?.script
    const playParams = script?.type === 'playAnimation' ? script.params : null
    const exitAnchorId = typeof playParams?.poseExitAnchorNodeId === 'string'
      ? playParams.poseExitAnchorNodeId
      : null
    const exitAnchor = exitAnchorId ? store.getNodeById(exitAnchorId) : null
    expect(result.afterRevision).toBe(beforeRevision + 1)
    expect(exitAnchor?.name).toBe('Seat exit')
    expect(exitAnchor?.position).toEqual({ x: 1, y: 0, z: 2 })
    expect(playParams?.poseExitAnchorNodeId).toBe(exitAnchorId)
    vi.clearAllTimers()
  })

  it('rejects an exit anchor that aliases the seat pose anchor', async () => {
    const store = useSceneStore()
    const poseAnchor = new THREE.Object3D()
    const poseAnchorNode = store.addSceneNode({
      nodeType: 'Empty',
      object: poseAnchor,
      name: 'Seat anchor',
    })
    const behaviorNode = createBehaviorNode(store, poseAnchorNode.id)
    const beforeRevision = store.sceneRevision

    await expect(applySceneOperations(store, {
      expectedRevision: beforeRevision,
      operations: [{
        op: 'domain.apply',
        domain: 'behavior',
        action: 'configure_pose_exit',
        args: {
          nodeId: behaviorNode.id,
          behaviorId: 'sit-step',
          exitAnchor: { nodeId: poseAnchorNode.id },
        },
      }],
    })).rejects.toThrow('poseExitAnchorNodeId must differ')
    expect(store.sceneRevision).toBe(beforeRevision)
    vi.clearAllTimers()
  })
})
