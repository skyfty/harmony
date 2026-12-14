import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  RIGIDBODY_COMPONENT_TYPE,
  COLLIDER_METADATA_KEY,
  type ColliderPhysicsShape,
  type ColliderVector3Tuple,
} from '@schema/components'
import {
  buildColliderCollisionGeometry,
  createColliderCollisionMeshProxyForNode,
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
  vertices: ColliderVector3Tuple[]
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
  shape: ColliderPhysicsShape | null,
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
          [COLLIDER_METADATA_KEY]: {
            shape,
          },
        },
      },
    },
  } as SceneNode
}

function createColliderMeshNode(
  shape: ColliderPhysicsShape | null,
  options: { enabled?: boolean } = {},
): SceneNode {
  return {
    id: 'collider-mesh-node',
    name: 'Collider Mesh Node',
    nodeType: 'Group',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    children: [],
    components: {
      [COLLIDER_MESH_COMPONENT_TYPE]: {
        id: 'collider-mesh-component',
        type: COLLIDER_MESH_COMPONENT_TYPE,
        enabled: options.enabled ?? true,
        props: {
          colliderType: 'convex',
          targetNodeId: 'collider-mesh-node',
          convexDecompositionLevel: 'default',
        },
        metadata: {
          [COLLIDER_METADATA_KEY]: {
            shape,
          },
        },
      },
    },
  } as SceneNode
}

function createRegionColliderNode(
  componentType: typeof COLLIDER_MESH_COMPONENT_TYPE | typeof RIGIDBODY_COMPONENT_TYPE,
  options: {
    enabled?: boolean
    shape?: ColliderPhysicsShape | null
    vertices?: Array<[number, number]>
  } = {},
): SceneNode {
  const componentProps = componentType === RIGIDBODY_COMPONENT_TYPE
    ? {
        bodyType: 'STATIC',
        mass: 0,
        colliderType: 'convex',
        friction: 0.75,
        restitution: 0.1,
        targetNodeId: 'region-node',
      }
    : {
        colliderType: 'convex',
        targetNodeId: 'region-node',
        convexDecompositionLevel: 'default',
      }
  return {
    id: 'region-node',
    name: 'Region Collider Node',
    nodeType: 'Mesh',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    children: [],
    dynamicMesh: {
      type: 'Region',
      vertices: options.vertices ?? [[-4, -3], [4, -3], [4, 3], [-4, 3]],
    },
    components: {
      [componentType]: {
        id: `${componentType}-component`,
        type: componentType,
        enabled: options.enabled ?? true,
        props: componentProps,
        metadata: options.shape
          ? {
              [COLLIDER_METADATA_KEY]: {
                shape: options.shape,
              },
            }
          : undefined,
      },
    },
  } as SceneNode
}

describe('Rigidbody collision mesh fallback', () => {
  it('builds a multi-part convex mesh with scale, offset, and part transforms', () => {
    const shape: ColliderPhysicsShape = {
      kind: 'convex-mesh',
      parts: [
        createBoxPart([2, 2, 2], [1, 2, 3]),
        createBoxPart([1, 1, 1], [-2, 0, 0]),
      ],
      offset: [4, 5, 6],
      applyScale: true,
    }

    const built = buildColliderCollisionGeometry({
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
    const shape: ColliderPhysicsShape = {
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

    const built = buildColliderCollisionGeometry({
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

  it('builds scaled, rotated, and offset box collision geometry', () => {
    const shape: ColliderPhysicsShape = {
      kind: 'box',
      halfExtents: [1, 2, 3],
      offset: [5, 6, 7],
      rotation: [0, Math.PI / 2, 0],
      applyScale: true,
    }

    const built = buildColliderCollisionGeometry({
      shape,
      scale: new THREE.Vector3(2, 3, 4),
    })

    expect(built).not.toBeNull()
    expect(built!.offset.toArray()).toEqual([10, 18, 28])
    expect(built!.geometry.getAttribute('position').count).toBe(8)
    expect(built!.geometry.getIndex()?.count).toBe(36)
    const bounds = new THREE.Box3().setFromBufferAttribute(
      built!.geometry.getAttribute('position') as THREE.BufferAttribute,
    )
    const size = bounds.getSize(new THREE.Vector3())
    expect(size.x).toBeCloseTo(24, 5)
    expect(size.y).toBeCloseTo(12, 5)
    expect(size.z).toBeCloseTo(4, 5)
    const positions = built!.geometry.getAttribute('position')
    const indices = built!.geometry.getIndex()!
    const vertex = (index: number) => new THREE.Vector3().fromBufferAttribute(positions, index)
    for (let index = 0; index < indices.count; index += 3) {
      const a = vertex(indices.getX(index))
      const b = vertex(indices.getX(index + 1))
      const c = vertex(indices.getX(index + 2))
      const normal = b.clone().sub(a).cross(c.clone().sub(a))
      const center = a.clone().add(b).add(c).multiplyScalar(1 / 3)
      expect(normal.dot(center)).toBeGreaterThan(0)
    }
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

    const result = createColliderCollisionMeshProxyForNode({ node, runtimeObject })

    expect(result.status).toBe('created')
    if (result.status !== 'created') {
      throw new Error('Expected a collision proxy')
    }
    expect(result.proxy.root.name).toBe('小台阶2')
    expect(result.proxy.root.userData.nodeId).toBe('stair-node')
    expect(result.proxy.mesh.name).toBe('ColliderCollisionMesh')
    expect(result.proxy.mesh.parent).toBe(result.proxy.root)
    expect(result.proxy.root.parent).toBeNull()
    expect(result.proxy.root.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([11, 2.5, -6])
  })

  it('creates a Collider Mesh proxy without a Rigidbody component', () => {
    const result = createColliderCollisionMeshProxyForNode({
      node: createColliderMeshNode({
        kind: 'box',
        halfExtents: [1, 0.5, 2],
        applyScale: true,
      }),
      runtimeObject: new THREE.Object3D(),
    })

    expect(result.status).toBe('created')
    if (result.status !== 'created') {
      throw new Error('Expected a Collider Mesh proxy')
    }
    expect(result.proxy.componentType).toBe(COLLIDER_MESH_COMPONENT_TYPE)
    expect(result.proxy.mesh.name).toBe('ColliderCollisionMesh')
  })

  it('keeps a character grounded on a Collider Mesh proxy', () => {
    const proxyResult = createColliderCollisionMeshProxyForNode({
      node: createColliderMeshNode({
        kind: 'box',
        halfExtents: [2, 0.5, 2],
        applyScale: true,
      }),
      runtimeObject: new THREE.Object3D(),
    })
    expect(proxyResult.status).toBe('created')
    if (proxyResult.status !== 'created') {
      throw new Error('Expected a Collider Mesh proxy')
    }

    const collisionWorld = createCapsuleCollisionWorld()
    collisionWorld.addMesh(proxyResult.proxy.mesh)
    const object = new THREE.Object3D()
    object.position.set(0, 1.85, 0)
    object.updateMatrixWorld(true)
    const state = createNonPhysicsCharacterState({
      nodeId: 'character',
      object,
      props: clampCharacterControllerComponentProps({
        forwardAxis: '+z',
        walkSpeed: 3,
        runSpeed: 6,
        colliderRadius: 0.35,
        colliderHeight: 1.7,
        stepHeight: 0.3,
      }),
    })
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(0, 5, -6)
    camera.lookAt(0, 1, 0)
    camera.updateMatrixWorld(true)

    for (let frame = 0; frame < 60; frame += 1) {
      updateNonPhysicsCharacter(
        state,
        {
          moveX: 0,
          moveZ: 0,
          turn: 0,
          jump: false,
          gait: 'analog',
          crouch: false,
          interact: false,
          camera,
        },
        collisionWorld,
        1 / 60,
      )
    }

    expect(state.grounded).toBe(true)
    expect(state.object.position.y).toBeCloseTo(1.35, 2)
    expect(state.lastGroundProbeNodeId).toBe('collider-mesh-node')
  })

  it('builds sphere, capsule, and cylinder collision geometry', () => {
    expect(buildColliderCollisionGeometry({
      shape: { kind: 'sphere', radius: 0.75, applyScale: true },
      scale: new THREE.Vector3(1, 1, 1),
    })).not.toBeNull()
    expect(buildColliderCollisionGeometry({
      shape: { kind: 'capsule', radius: 0.4, height: 1.8, applyScale: true },
      scale: new THREE.Vector3(1, 1, 1),
    })).not.toBeNull()
    expect(buildColliderCollisionGeometry({
      shape: {
        kind: 'cylinder',
        radiusTop: 0.4,
        radiusBottom: 0.4,
        height: 1.2,
        segments: 20,
        applyScale: true,
      },
      scale: new THREE.Vector3(1, 1, 1),
    })).not.toBeNull()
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
    const disabled = createColliderCollisionMeshProxyForNode({
      node: createRigidbodyNode(null, { enabled: false }),
      runtimeObject,
    })
    expect(disabled.status).toBe('not-collider')

    const dynamic = createColliderCollisionMeshProxyForNode({
      node: createRigidbodyNode(null, { bodyType: 'DYNAMIC' }),
      runtimeObject,
    })
    expect(dynamic.status).toBe('not-static-collider')

    const missing = createColliderCollisionMeshProxyForNode({
      node: createRigidbodyNode(null),
      runtimeObject,
    })
    expect(missing.status).toBe('missing-shape')

    const box = createColliderCollisionMeshProxyForNode({
      node: createRigidbodyNode({
        kind: 'box',
        halfExtents: [1, 1, 1],
        applyScale: true,
      }),
      runtimeObject,
    })
    expect(box.status).toBe('created')

    const unsupported = createColliderCollisionMeshProxyForNode({
      node: createRigidbodyNode({
        kind: 'sphere',
        radius: 1,
        applyScale: true,
      }),
      runtimeObject,
    })
    expect(unsupported.status).toBe('created')
  })

  it('derives Region collision geometry for Collider Mesh and static Rigidbody components', () => {
    for (const componentType of [COLLIDER_MESH_COMPONENT_TYPE, RIGIDBODY_COMPONENT_TYPE] as const) {
      const result = createColliderCollisionMeshProxyForNode({
        node: createRegionColliderNode(componentType),
        runtimeObject: new THREE.Object3D(),
      })
      expect(result.status).toBe('created')
      if (result.status === 'created') {
        expect(result.proxy.shapeKind).toBe('convex-mesh')
        expect(result.proxy.componentType).toBe(componentType)
        expect(result.proxy.geometry.getAttribute('position').count).toBeGreaterThan(0)
      }
    }
  })

  it('preserves a valid custom Region collider shape before generating from the outline', () => {
    const result = createColliderCollisionMeshProxyForNode({
      node: createRegionColliderNode(COLLIDER_MESH_COMPONENT_TYPE, {
        shape: {
          kind: 'box',
          halfExtents: [1, 0.5, 1],
          applyScale: true,
        },
      }),
      runtimeObject: new THREE.Object3D(),
    })
    expect(result.status).toBe('created')
    if (result.status === 'created') {
      expect(result.proxy.shapeKind).toBe('box')
    }
  })

  it('does not derive Region geometry when the collider component is disabled', () => {
    const result = createColliderCollisionMeshProxyForNode({
      node: createRegionColliderNode(COLLIDER_MESH_COMPONENT_TYPE, { enabled: false }),
      runtimeObject: new THREE.Object3D(),
    })
    expect(result.status).toBe('not-collider')
  })

  it('follows the latest Region outline when no custom collider shape is stored', () => {
    const runtimeObject = new THREE.Object3D()
    const small = createColliderCollisionMeshProxyForNode({
      node: createRegionColliderNode(COLLIDER_MESH_COMPONENT_TYPE, {
        vertices: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
      }),
      runtimeObject,
    })
    const large = createColliderCollisionMeshProxyForNode({
      node: createRegionColliderNode(COLLIDER_MESH_COMPONENT_TYPE, {
        vertices: [[-5, -4], [5, -4], [5, 4], [-5, 4]],
      }),
      runtimeObject,
    })
    expect(small.status).toBe('created')
    expect(large.status).toBe('created')
    if (small.status === 'created' && large.status === 'created') {
      small.proxy.geometry.computeBoundingBox()
      large.proxy.geometry.computeBoundingBox()
      expect(large.proxy.geometry.boundingBox!.max.x).toBeGreaterThan(
        small.proxy.geometry.boundingBox!.max.x,
      )
      expect(large.proxy.geometry.boundingBox!.max.z).toBeGreaterThan(
        small.proxy.geometry.boundingBox!.max.z,
      )
    }
  })

  it('keeps a character grounded on a static box collision proxy', () => {
    const shape: ColliderPhysicsShape = {
      kind: 'box',
      halfExtents: [2, 0.5, 2],
      applyScale: true,
    }
    const proxyResult = createColliderCollisionMeshProxyForNode({
      node: createRigidbodyNode(shape),
      runtimeObject: new THREE.Object3D(),
    })
    expect(proxyResult.status).toBe('created')
    if (proxyResult.status !== 'created') {
      throw new Error('Expected a box collision proxy')
    }

    const collisionWorld = createCapsuleCollisionWorld()
    collisionWorld.addMesh(proxyResult.proxy.mesh)
    const object = new THREE.Object3D()
    object.position.set(0, 1.85, 0)
    object.updateMatrixWorld(true)
    const state = createNonPhysicsCharacterState({
      nodeId: 'character',
      object,
      props: clampCharacterControllerComponentProps({
        forwardAxis: '+z',
        walkSpeed: 3,
        runSpeed: 6,
        colliderRadius: 0.35,
        colliderHeight: 1.7,
        stepHeight: 0.3,
      }),
    })
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(0, 5, -6)
    camera.lookAt(0, 1, 0)
    camera.updateMatrixWorld(true)

    for (let frame = 0; frame < 60; frame += 1) {
      updateNonPhysicsCharacter(
        state,
        {
          moveX: 0,
          moveZ: 0,
          turn: 0,
          jump: false,
          gait: 'analog',
          crouch: false,
          interact: false,
          speedScale: 1,
          camera,
        },
        collisionWorld,
        1 / 60,
      )
    }

    expect(state.grounded).toBe(true)
    expect(state.object.position.y).toBeCloseTo(1.35, 2)
    expect(state.lastGroundProbePointY).toBeCloseTo(0.5, 5)
    expect(state.lastGroundProbeNodeId).toBe('stair-node')
  })

  it('keeps a character grounded on an implicit Region Collider Mesh', () => {
    const proxyResult = createColliderCollisionMeshProxyForNode({
      node: createRegionColliderNode(COLLIDER_MESH_COMPONENT_TYPE),
      runtimeObject: new THREE.Object3D(),
    })
    expect(proxyResult.status).toBe('created')
    if (proxyResult.status !== 'created') {
      throw new Error('Expected a Region collision proxy')
    }

    const collisionWorld = createCapsuleCollisionWorld()
    collisionWorld.addMesh(proxyResult.proxy.mesh)
    const object = new THREE.Object3D()
    object.position.set(0, 1.85, 0)
    object.updateMatrixWorld(true)
    const state = createNonPhysicsCharacterState({
      nodeId: 'character',
      object,
      props: clampCharacterControllerComponentProps({
        forwardAxis: '+z',
        walkSpeed: 3,
        runSpeed: 6,
        colliderRadius: 0.35,
        colliderHeight: 1.7,
        stepHeight: 0.3,
      }),
    })
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(0, 5, -6)
    camera.lookAt(0, 1, 0)
    camera.updateMatrixWorld(true)

    for (let frame = 0; frame < 60; frame += 1) {
      updateNonPhysicsCharacter(
        state,
        {
          moveX: 0,
          moveZ: 0,
          turn: 0,
          jump: false,
          gait: 'analog',
          crouch: false,
          interact: false,
          speedScale: 1,
          camera,
        },
        collisionWorld,
        1 / 60,
      )
    }

    expect(state.grounded).toBe(true)
    expect(state.object.position.y).toBeCloseTo(0.851, 2)
    expect(state.lastGroundProbeNodeId).toBe('region-node')
  })

  it('keeps a character on the rotated car1 box at its authored photo point', () => {
    const shape: ColliderPhysicsShape = {
      kind: 'box',
      halfExtents: [2.2627924828030355, 1.0768733406781337, 0.9555385481959093],
      offset: [0.6324771597896355, -0.04434282421974956, -0.02662718358880826],
      rotation: [1.5752033388613635, -0.07221390285276419, -0.010738543285635926],
      applyScale: true,
    }
    const runtimeObject = new THREE.Object3D()
    runtimeObject.position.set(437.4491324308924, 14.613864272044673, -31.834796943682623)
    runtimeObject.quaternion.setFromEuler(new THREE.Euler(
      -Math.PI,
      1.3962634015954654,
      -Math.PI,
      'XYZ',
    ))
    runtimeObject.updateMatrixWorld(true)
    const proxyResult = createColliderCollisionMeshProxyForNode({
      node: createRigidbodyNode(shape),
      runtimeObject,
    })
    expect(proxyResult.status).toBe('created')
    if (proxyResult.status !== 'created') {
      throw new Error('Expected car1 box collision proxy')
    }

    const collisionWorld = createCapsuleCollisionWorld()
    collisionWorld.addMesh(proxyResult.proxy.mesh)
    const object = new THREE.Object3D()
    object.position.set(437.4190697852488, 16.510503831862, -31.902901022050976)
    object.updateMatrixWorld(true)
    const state = createNonPhysicsCharacterState({
      nodeId: 'character',
      object,
      props: clampCharacterControllerComponentProps({
        forwardAxis: '+z',
        walkSpeed: 3,
        runSpeed: 6,
        colliderRadius: 0.35,
        colliderHeight: 1.7,
        stepHeight: 0.3,
      }),
    })
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(429, 19, -32)
    camera.lookAt(437.419, 16.51, -31.903)
    camera.updateMatrixWorld(true)

    for (let frame = 0; frame < 60; frame += 1) {
      updateNonPhysicsCharacter(
        state,
        {
          moveX: 0,
          moveZ: 0,
          turn: 0,
          jump: false,
          gait: 'analog',
          crouch: false,
          interact: false,
          speedScale: 1,
          camera,
        },
        collisionWorld,
        1 / 60,
      )
    }

    expect(state.grounded).toBe(true)
    expect(state.object.position.y).toBeLessThan(17)
    expect(state.object.position.x).toBeCloseTo(437.419, 1)
    expect(state.object.position.z).toBeCloseTo(-31.903, 1)
    expect(state.lastGroundProbeNodeId).toBe('stair-node')
  })

  it('lets the character climb stairs built only from convex-mesh metadata', () => {
    const shape: ColliderPhysicsShape = {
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
    const proxyResult = createColliderCollisionMeshProxyForNode({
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
