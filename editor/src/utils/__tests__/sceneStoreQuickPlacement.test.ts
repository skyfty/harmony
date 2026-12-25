import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { SceneNode } from '@schema/core'
import { resetSceneNodeIndexCache, useSceneStore } from '@/stores/sceneStore'

function makeNode(
  payload: Partial<SceneNode> & Pick<SceneNode, 'id' | 'name' | 'nodeType'>,
): SceneNode {
  return {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    visible: true,
    ...payload,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  resetSceneNodeIndexCache()
  const store = useSceneStore()
  store.currentSceneId = 'quick-placement-test'
  store.currentSceneMeta = {
    name: 'Quick placement test',
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    projectId: 'quick-placement-project',
  }
  store.isSceneReady = true
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('scene store quick placement commit', () => {
  it('writes one parent-local translation without changing rotation, scale or hierarchy', () => {
    const store = useSceneStore()
    const parentRotation = { x: 0.2, y: 0.6, z: -0.1 }
    const childRotation = { x: -0.3, y: 0.15, z: 0.4 }
    store.nodes = [
      makeNode({
        id: 'parent',
        name: 'Rotated and scaled parent',
        nodeType: 'Group',
        position: { x: 20, y: -3, z: 8 },
        rotation: parentRotation,
        scale: { x: 2, y: 4, z: 0.5 },
        children: [
          makeNode({
            id: 'child',
            name: 'Moved child',
            nodeType: 'Mesh',
            position: { x: 1, y: 2, z: -1 },
            rotation: childRotation,
            scale: { x: 0.75, y: 1.25, z: 2 },
          }),
        ],
      }),
    ]
    const expectedRotation = JSON.parse(JSON.stringify(childRotation))
    const expectedScale = { x: 0.75, y: 1.25, z: 2 }
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    // This is the world-space translation corresponding to local (3, -2, 5).
    const localDelta = { x: 3, y: -2, z: 5 }
    const parentWorld = new THREE.Matrix4().compose(
      new THREE.Vector3(20, -3, 8),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(
        parentRotation.x,
        parentRotation.y,
        parentRotation.z,
      )),
      new THREE.Vector3(2, 4, 0.5),
    )
    const delta = new THREE.Vector3(localDelta.x, localDelta.y, localDelta.z)
      .applyMatrix3(new THREE.Matrix3().setFromMatrix4(parentWorld))
    const worldDelta = {
      x: delta.x,
      y: delta.y,
      z: delta.z,
    }

    const result = store.commitQuickPlacement({
      nodeId: 'child',
      worldDelta,
      expectedSceneId: store.currentSceneId,
      expectedRevision: initialRevision,
    })

    expect(result).toMatchObject({ ok: true, unchanged: false })
    const child = store.getNodeById('child')!
    expect(child.position.x).toBeCloseTo(4, 8)
    expect(child.position.y).toBeCloseTo(0, 8)
    expect(child.position.z).toBeCloseTo(4, 8)
    expect(child.rotation).toEqual(expectedRotation)
    expect(child.scale).toEqual(expectedScale)
    expect(child.children).toBeUndefined()
    expect(store.getNodeById('parent')?.children?.[0]?.id).toBe('child')
    expect(store.sceneRevision).toBe(initialRevision + 1)
    expect(store.undoStack).toHaveLength(initialUndoCount + 1)
  })

  it('rejects a stale revision before preparing history or runtime patches', () => {
    const store = useSceneStore()
    store.nodes = [
      makeNode({
        id: 'node',
        name: 'Node',
        nodeType: 'Mesh',
        position: { x: 1, y: 2, z: 3 },
      }),
    ]
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    const result = store.commitQuickPlacement({
      nodeId: 'node',
      worldDelta: { x: 10, y: 20, z: 30 },
      expectedSceneId: store.currentSceneId,
      expectedRevision: initialRevision - 1,
    })

    expect(result).toMatchObject({ ok: false, code: 'revision-changed' })
    expect(store.getNodeById('node')?.position).toEqual({ x: 1, y: 2, z: 3 })
    expect(store.sceneRevision).toBe(initialRevision)
    expect(store.undoStack).toHaveLength(initialUndoCount)
  })

  it('rejects a locked primary node without changing its position', () => {
    const store = useSceneStore()
    store.nodes = [
      makeNode({
        id: 'locked',
        name: 'Locked node',
        nodeType: 'Mesh',
        position: { x: 7, y: 8, z: 9 },
      }),
    ]
    store.setNodeSelectionLock('locked', true, { preserveSelection: true })
    const initialRevision = store.sceneRevision

    const result = store.commitQuickPlacement({
      nodeId: 'locked',
      worldDelta: { x: 1, y: 1, z: 1 },
      expectedSceneId: store.currentSceneId,
      expectedRevision: initialRevision,
    })

    expect(result).toMatchObject({ ok: false, code: 'selection-locked' })
    expect(store.getNodeById('locked')?.position).toEqual({ x: 7, y: 8, z: 9 })
    expect(store.sceneRevision).toBe(initialRevision)
  })
})
