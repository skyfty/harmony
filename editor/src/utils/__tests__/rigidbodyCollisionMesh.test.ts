import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import {
  RIGIDBODY_COMPONENT_TYPE,
  RIGIDBODY_METADATA_KEY,
  type RigidbodyPhysicsShape,
  type RigidbodyVector3Tuple,
} from '@schema/components'
import {
  buildRigidbodyCollisionGeometry,
  createRigidbodyCollisionMeshProxyForNode,
  isCollidableRenderMesh,
} from '@schema/rigidbodyCollisionMesh'
import { createCapsuleCollisionWorld } from '@schema/capsuleCollision'
import {
  createNonPhysicsCharacterState,
  updateNonPhysicsCharacter,
} from '@schema/nonPhysicsCharacterController'
import { clampCharacterControllerComponentProps } from '@schema/components'

function createBoxPart(
  size: [number, number, number],
  offset: [number, number, number],
): {
  vertices: RigidbodyVector3Tuple[]
  faces: number[][]
  offset: [number, number, number]
  rotation: [number, number, number]
} {
  const [width, height, depth] = size
  const halfWidth = width * 0.5
  const halfHeight = height * 0.5
  const halfDepth = depth * 0.5
  return {
    vertices: [
      [-halfWidth, -halfHeight, -halfDepth],
      [halfWidth, -halfHeight, -halfDepth],
      [halfWidth, halfHeight, -halfDepth],
      [-halfWidth, halfHeight, -halfDepth],
      [-halfWidth, -halfHeight, halfDepth],
      [halfWidth, -halfHeight, halfDepth],
      [halfWidth, halfHeight, halfDepth],
      [-halfWidth, halfHeight, halfDepth],
    ],
    faces: [
      [0, 1, 2], [0, 2, 3],
      [4, 6, 5], [4, 7, 6],
      [0, 4, 5], [0, 5, 1],
      [3, 2, 6], [3, 6, 7],
      [0, 3, 7], [0, 7, 4],
      [1, 5, 6], [1, 6, 2],
    ],
    offset,
    rotation: [0, 0, 0],
  }
}

function createRigidbodyNode(
  shape: RigidbodyPhysicsShape | null,
  options: {
    bodyType?: 'STATIC' | 'DYNAMIC' | 'KINEMATIC'
    enabled?: boolean
  } = {},
): SceneNode {
  return {
    id: 'stair-node',
    name: '小台阶2',
    nodeType: 'Group',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    children: [],
    components: {
      [RIGIDBODY_COMPONENT_TYPE]: {
        id: 'rigidbody-component',
        type: RIGIDBODY_COMPONENT_TYPE,
        enabled: options.enabled ?? true,
        props: {
          bodyType: options.bodyType ?? 'STATIC',
          mass: 0,
          colliderType: 'convex',
          friction: 0.75,
          restitution: 0.1,
          targetNodeId: 'stair-node',
        },
        metadata: {
          [RIGIDBODY_METADATA_KEY]: {
            shape,
          },
        },
      },
    },
  } as SceneNode
}

describe('Rigidbody collision mesh fallback', () => {
  it('builds a multi-part convex mesh with scale, offset, and part transforms', () => {
    const shape: RigidbodyPhysicsShape = {
      kind: 'convex-mesh',
      parts: [
        createBoxPart([2, 2, 2], [1, 2, 3]),
        createBoxPart([1, 1, 1], [-2, 0, 0]),
      ],
      offset: [4, 5, 6],
      applyScale: true,
    }

    const built = buildRigidbodyCollisionGeometry({
      shape,
      scale: new THREE.Vector3(2, 3, 4),
    })

    expect(built).not.toBeNull()
    expect(built!.offset.toArray()).toEqual([8, 15, 24])
    expect(built!.geometry.getAttribute('position').count).toBe(16)
    expect(built!.geometry.getIndex()?.count).toBe(72)
    expect(Array.from(built!.geometry.getAttribute('position').array.slice(0, 3))).toEqual([
      0,
      3,
      8,
    ])
  })

  it('keeps static-mesh offsets outside the geometry for a single transform application', () => {
    const shape: RigidbodyPhysicsShape = {
      kind: 'static-mesh',
      vertices: [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
      ],
      indices: [0, 1, 2],
      offset: [10, 20, 30],
      applyScale: true,
    }

    const built = buildRigidbodyCollisionGeometry({
      shape,
      scale: new THREE.Vector3(2, 2, 2),
    })

    expect(built).not.toBeNull()
    expect(built!.offset.toArray()).toEqual([20, 40, 60])
    expect(Array.from(built!.geometry.getAttribute('position').array)).toEqual([
      0, 0, 0,
      2, 0, 0,
      0, 2, 0,
    ])
  })

  it('creates a collision-only proxy from an instanced node without render meshes', () => {
    const runtimeObject = new THREE.Object3D()
    runtimeObject.position.set(10, 2, -4)
    runtimeObject.updateMatrixWorld(true)
    const node = createRigidbodyNode({
      kind: 'convex',
      vertices: [
        [-1, -1, -1],
        [1, -1, -1],
        [1, 1, -1],
        [-1, 1, 1],
      ],
      faces: [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]],
      offset: [1, 0.5, -2],
      applyScale: true,
    })

    const result = createRigidbodyCollisionMeshProxyForNode({ node, runtimeObject })

    expect(result.status).toBe('created')
    if (result.status !== 'created') {
      throw new Error('Expected a collision proxy')
    }
    expect(result.proxy.root.name).toBe('小台阶2')
    expect(result.proxy.root.userData.nodeId).toBe('stair-node')
    expect(result.proxy.mesh.name).toBe('RigidbodyCollisionMesh')
    expect(result.proxy.mesh.parent).toBe(result.proxy.root)
    expect(result.proxy.root.parent).toBeNull()
    expect(result.proxy.root.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([11, 2.5, -6])
  })

  it('does not create a proxy when a real collision mesh is already available', () => {
    const realMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    )
    expect(isCollidableRenderMesh(realMesh)).toBe(true)

    const instancedMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
      1,
    )
    expect(isCollidableRenderMesh(instancedMesh)).toBe(false)
  })

  it('reports disabled, missing, and unsupported Rigidbody shapes safely', () => {
    const runtimeObject = new THREE.Object3D()
    const disabled = createRigidbodyCollisionMeshProxyForNode({
      node: createRigidbodyNode(null, { enabled: false }),
      runtimeObject,
    })
    expect(disabled.status).toBe('not-static-rigidbody')

    const dynamic = createRigidbodyCollisionMeshProxyForNode({
      node: createRigidbodyNode(null, { bodyType: 'DYNAMIC' }),
      runtimeObject,
    })
    expect(dynamic.status).toBe('not-static-rigidbody')

    const missing = createRigidbodyCollisionMeshProxyForNode({
      node: createRigidbodyNode(null),
      runtimeObject,
    })
    expect(missing.status).toBe('missing-shape')

    const unsupported = createRigidbodyCollisionMeshProxyForNode({
      node: createRigidbodyNode({
        kind: 'box',
        halfExtents: [1, 1, 1],
        applyScale: true,
      }),
      runtimeObject,
    })
    expect(unsupported.status).toBe('unsupported-shape')
  })

  it('lets the character climb stairs built only from convex-mesh metadata', () => {
    const shape: RigidbodyPhysicsShape = {
      kind: 'convex-mesh',
      parts: [
        createBoxPart([4, 0.2, 3], [0, -0.1, -1.5]),
        createBoxPart([4, 0.18, 0.3], [0, 0.09, 0]),
        createBoxPart([4, 0.36, 0.3], [0, 0.18, 0.3]),
        createBoxPart([4, 0.54, 0.3], [0, 0.27, 0.6]),
        createBoxPart([4, 0.8, 2.5], [0, 0.4, 2]),
      ],
      applyScale: true,
    }
    const runtimeObject = new THREE.Object3D()
    runtimeObject.updateMatrixWorld(true)
    const proxyResult = createRigidbodyCollisionMeshProxyForNode({
      node: createRigidbodyNode(shape),
      runtimeObject,
    })
    expect(proxyResult.status).toBe('created')
    if (proxyResult.status !== 'created') {
      throw new Error('Expected a collision proxy')
    }

    const collisionWorld = createCapsuleCollisionWorld()
    collisionWorld.addMesh(proxyResult.proxy.mesh)
    const object = new THREE.Object3D()
    object.position.set(0, 0.85, -1.6)
    object.updateMatrixWorld(true)
    const state = createNonPhysicsCharacterState({
      nodeId: 'character',
      object,
      props: clampCharacterControllerComponentProps({
        forwardAxis: '-z',
        walkSpeed: 3,
        runSpeed: 6,
        colliderRadius: 0.35,
        colliderHeight: 1.7,
        stepHeight: 0.3,
      }),
    })
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(0, 5, -6)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld(true)

    for (let frame = 0; frame < 90; frame += 1) {
      updateNonPhysicsCharacter(
        state,
        {
          moveX: 0,
          moveZ: 1,
          turn: 0,
          jump: false,
          gait: 'walk',
          crouch: false,
          interact: false,
          camera,
        },
        collisionWorld,
        1 / 60,
      )
    }

    expect(object.position.z).toBeGreaterThan(1.2)
    expect(object.position.y).toBeGreaterThan(0.75)
    expect(state.grounded).toBe(true)
  })
})
