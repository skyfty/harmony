import { describe, expect, it } from 'vitest'

import {
  PhysicsSceneAssetBuildAbortedError,
  buildPhysicsSceneAsset,
} from '@schema/physicsSceneAsset'
import { ComponentManager } from '@schema/components/componentManager'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  RIGIDBODY_COMPONENT_TYPE,
} from '@schema/components'

function createNode(index: number) {
  return {
    id: `node-${index}`,
    name: `Node ${index}`,
    nodeType: 'Node',
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    components: {},
    children: [],
  }
}

function createDocument(nodeCount: number) {
  return {
    id: 'cooperative-test',
    name: 'Cooperative test',
    nodes: Array.from({ length: nodeCount }, (_value, index) => createNode(index)),
  } as any
}

describe('buildPhysicsSceneAsset cooperative scheduling', () => {
  it('yields by elapsed time while visiting nodes', async () => {
    let nowMs = 0
    let yieldCount = 0
    const asset = await buildPhysicsSceneAsset(createDocument(6), {
      now: () => {
        nowMs += 4
        return nowMs
      },
      timeBudgetMs: 8,
      yieldToMainThread: async () => {
        yieldCount += 1
      },
    })

    expect(asset.bodies).toHaveLength(0)
    expect(yieldCount).toBeGreaterThanOrEqual(2)
  })

  it('does not create a physics body for a Collider Mesh component', async () => {
    const document = createDocument(1)
    document.nodes[0].components = {
      [COLLIDER_MESH_COMPONENT_TYPE]: {
        id: 'collider-mesh',
        type: COLLIDER_MESH_COMPONENT_TYPE,
        enabled: true,
        props: {
          colliderType: 'convex',
          targetNodeId: 'node-0',
          convexDecompositionLevel: 'default',
        },
      },
    }

    const asset = await buildPhysicsSceneAsset(document)
    expect(asset.bodies).toHaveLength(0)
  })

  it('builds Region geometry into a Rigidbody physics body', async () => {
    const document = createDocument(1)
    Object.assign(document.nodes[0], {
      nodeType: 'Mesh',
      dynamicMesh: {
        type: 'Region',
        vertices: [[-4, -3], [4, -3], [4, 3], [-4, 3]],
      },
      components: {
        [RIGIDBODY_COMPONENT_TYPE]: {
          id: 'region-rigidbody',
          type: RIGIDBODY_COMPONENT_TYPE,
          enabled: true,
          props: {
            bodyType: 'STATIC',
            mass: 0,
            colliderType: 'convex',
            friction: 0.75,
            restitution: 0.1,
            targetNodeId: 'node-0',
          },
        },
      },
    })

    const asset = await buildPhysicsSceneAsset(document)
    expect(asset.bodies).toHaveLength(1)
    expect(asset.shapes.length).toBeGreaterThan(0)
    expect(asset.bodies[0]?.shapeId).toBeDefined()
  })

  it('aborts cooperative asset construction after a scene switch', async () => {
    let aborted = false
    const promise = buildPhysicsSceneAsset(createDocument(6), {
      now: () => 0,
      timeBudgetMs: 0,
      shouldAbort: () => aborted,
      yieldToMainThread: async () => {
        aborted = true
      },
    })

    await expect(promise).rejects.toBeInstanceOf(PhysicsSceneAssetBuildAbortedError)
  })
})

describe('ComponentManager cooperative scene sync', () => {
  it('yields while syncing scene nodes', async () => {
    let nowMs = 0
    let yieldCount = 0
    const manager = new ComponentManager()

    await manager.syncSceneCooperatively(createDocument(6).nodes, {
      now: () => {
        nowMs += 4
        return nowMs
      },
      timeBudgetMs: 8,
      yieldToMainThread: async () => {
        yieldCount += 1
      },
    })

    expect(yieldCount).toBeGreaterThanOrEqual(2)
  })

  it('stops syncing when the scene initialization token changes', async () => {
    let aborted = false
    const manager = new ComponentManager()
    const promise = manager.syncSceneCooperatively(createDocument(6).nodes, {
      now: () => 0,
      timeBudgetMs: 0,
      shouldAbort: () => aborted,
      yieldToMainThread: async () => {
        aborted = true
      },
    })

    await expect(promise).rejects.toBeInstanceOf(PhysicsSceneAssetBuildAbortedError)
  })
})
