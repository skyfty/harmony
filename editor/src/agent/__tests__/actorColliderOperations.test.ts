import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  COLLIDER_METADATA_KEY,
  RIGIDBODY_COMPONENT_TYPE,
} from '@schema/components'
import { applySceneOperations } from '@/agent/operations'
import { useSceneStore } from '@/stores/sceneStore'

vi.mock('@/utils/convexDecompose', () => ({
  buildConvexMeshShapeFromObject: vi.fn(),
}))

describe('Agent actor collider operations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'agent-actor-collider-test'
    store.currentSceneMeta = {
      name: 'Agent actor collider test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'agent-test-project',
    }
    store.isSceneReady = true
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
  })

  it('fits a static Region Rigidbody from its polygon in one revision', async () => {
    const store = useSceneStore()
    const node = store.addSceneNode({
      nodeId: 'agent-static-region',
      nodeType: 'Mesh',
      object: new THREE.Group(),
      name: 'Static Region',
      position: { x: 10, y: 4, z: -8 },
      dynamicMesh: {
        type: 'Region',
        vertices: [[-4, -3], [4, -3], [4, 3], [-4, 3]],
      },
    })
    const component = store.addNodeComponent(node.id, RIGIDBODY_COMPONENT_TYPE)
    expect(component).not.toBeNull()
    store.updateNodeComponentProps(node.id, component!.component.id, {
      bodyType: 'STATIC',
      colliderType: 'convex',
    })

    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length
    const result = await applySceneOperations(store, {
      expectedRevision: initialRevision,
      operations: [{
        op: 'domain.apply',
        domain: 'actor',
        action: 'fit_region_collider',
        args: {
          nodeId: node.id,
          componentType: RIGIDBODY_COMPONENT_TYPE,
        },
      }],
    })

    const fitted = store.getNodeById(node.id)?.components?.[RIGIDBODY_COMPONENT_TYPE]
    const metadata = fitted?.metadata?.[COLLIDER_METADATA_KEY] as
      | { shape?: { kind?: string; parts?: unknown[] } }
      | undefined
    expect(result.afterRevision).toBe(initialRevision + 1)
    expect(store.undoStack).toHaveLength(initialUndoCount + 1)
    expect(fitted?.props).toMatchObject({
      bodyType: 'STATIC',
      colliderType: 'convex',
    })
    expect(metadata?.shape?.kind).toBe('convex-mesh')
    expect(metadata?.shape?.parts?.length).toBeGreaterThan(0)
    vi.clearAllTimers()
  })

  it('rejects Region collider fitting for non-Region nodes without changing history', async () => {
    const store = useSceneStore()
    const node = store.addSceneNode({
      nodeId: 'agent-static-box',
      nodeType: 'Box',
      object: new THREE.Group(),
      name: 'Static Box',
    })
    const component = store.addNodeComponent(node.id, RIGIDBODY_COMPONENT_TYPE)
    expect(component).not.toBeNull()
    store.updateNodeComponentProps(node.id, component!.component.id, {
      bodyType: 'STATIC',
      colliderType: 'convex',
    })

    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length
    await expect(applySceneOperations(store, {
      expectedRevision: initialRevision,
      operations: [{
        op: 'domain.apply',
        domain: 'actor',
        action: 'fit_region_collider',
        args: { nodeId: node.id },
      }],
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })

    expect(store.sceneRevision).toBe(initialRevision)
    expect(store.undoStack).toHaveLength(initialUndoCount)
    expect(
      store.getNodeById(node.id)?.components?.[RIGIDBODY_COMPONENT_TYPE]?.metadata?.[COLLIDER_METADATA_KEY],
    ).toBeUndefined()
    vi.clearAllTimers()
  })
})
