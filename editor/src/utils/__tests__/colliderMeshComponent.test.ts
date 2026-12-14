import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  COLLIDER_METADATA_KEY,
  RIGIDBODY_COMPONENT_TYPE,
  clampColliderComponentProps,
  colliderMeshComponentDefinition,
  componentManager,
  createColliderMeshComponentState,
  rigidbodyComponentDefinition,
  vehicleComponentDefinition,
} from '@schema/components'

function createNode(components: SceneNode['components'] = {}): SceneNode {
  return {
    id: 'collider-target-node',
    name: 'Collider Target Node',
    nodeType: 'Group',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    children: [],
    components,
  }
}

describe('Collider Mesh component', () => {
  it('registers a shape-only component with Convex defaults', () => {
    expect(componentManager.getDefinition(COLLIDER_MESH_COMPONENT_TYPE)).toBe(
      colliderMeshComponentDefinition,
    )
    expect(colliderMeshComponentDefinition.label).toBe('Collider Mesh')

    const node = createNode()
    const state = createColliderMeshComponentState(node)
    expect(state.type).toBe(COLLIDER_MESH_COMPONENT_TYPE)
    expect(state.props).toMatchObject({
      colliderType: 'convex',
      targetNodeId: node.id,
      convexDecompositionLevel: 'default',
    })
    expect(state.props).not.toHaveProperty('mass')
    expect(state.props).not.toHaveProperty('bodyType')
  })

  it('clamps invalid shared collider props', () => {
    expect(clampColliderComponentProps({
      colliderType: 'invalid' as never,
      targetNodeId: '  target-node  ',
      convexDecompositionLevel: 'custom',
      convexDecompositionConfig: {
        maxHulls: 999,
        voxelResolution: 1,
        maxVerticesPerHull: 1,
        minVolumePercentError: -1,
        maxRecursionDepth: 99,
        shrinkWrap: false,
        fillMode: 'surface',
        findBestPlane: false,
      },
    })).toMatchObject({
      colliderType: 'convex',
      targetNodeId: 'target-node',
      convexDecompositionLevel: 'custom',
      convexDecompositionConfig: {
        maxHulls: 128,
        voxelResolution: 10000,
        maxVerticesPerHull: 4,
        minVolumePercentError: 0.01,
        maxRecursionDepth: 8,
        shrinkWrap: false,
        fillMode: 'surface',
        findBestPlane: false,
      },
    })
  })

  it('prevents Collider Mesh and Rigidbody from coexisting', () => {
    const colliderMeshState = createColliderMeshComponentState(createNode())
    const rigidbodyState = rigidbodyComponentDefinition.createDefaultProps(createNode())

    expect(colliderMeshComponentDefinition.canAttach(createNode({
      [RIGIDBODY_COMPONENT_TYPE]: {
        id: 'rigidbody',
        type: RIGIDBODY_COMPONENT_TYPE,
        enabled: true,
        props: rigidbodyState,
      },
    }))).toBe(false)
    expect(rigidbodyComponentDefinition.canAttach(createNode({
      [COLLIDER_MESH_COMPONENT_TYPE]: colliderMeshState,
    }))).toBe(false)
    expect(vehicleComponentDefinition.canAttach(createNode({
      [COLLIDER_MESH_COMPONENT_TYPE]: colliderMeshState,
    }))).toBe(false)
  })

  it('allows Collider Mesh and Rigidbody on Region nodes', () => {
    const region = {
      ...createNode(),
      dynamicMesh: {
        type: 'Region' as const,
        vertices: [[-1, -1], [1, -1], [1, 1], [-1, 1]] as Array<[number, number]>,
      },
    }

    expect(colliderMeshComponentDefinition.canAttach(region)).toBe(true)
    expect(rigidbodyComponentDefinition.canAttach(region)).toBe(true)
  })

  it('uses the shared collider metadata key and shape payload', () => {
    expect(COLLIDER_METADATA_KEY).toBe('__harmonyCollider')
    expect(COLLIDER_METADATA_KEY).not.toBe('__harmonyRigidbody')
  })
})
