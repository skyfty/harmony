import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import {
  BOUNDARY_WALL_COMPONENT_TYPE,
  clampCharacterControllerComponentProps,
  createBoundaryWallComponentState,
} from '@schema/components'
import { createBoundaryWallCollisionMeshProxyForNode } from '@schema/boundaryWallCollisionMesh'
import {
  CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY,
  createCapsuleCollisionWorld,
} from '@schema/capsuleCollision'
import {
  createNonPhysicsCharacterState,
  updateNonPhysicsCharacter,
} from '@schema/nonPhysicsCharacterController'

function createBoundaryWallNode(options: {
  enabled?: boolean
  props?: Parameters<typeof createBoundaryWallComponentState>[1]
} = {}): SceneNode {
  const node = {
    id: 'air-wall-node',
    name: 'Air Wall',
    nodeType: 'Group',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    components: {},
    children: [],
  } as SceneNode
  node.components![BOUNDARY_WALL_COMPONENT_TYPE] = createBoundaryWallComponentState(
    node,
    {
      mode: 'custom',
      height: 2,
      thickness: 0.4,
      offset: 0,
      customLoops: [{
        closed: true,
        points: [
          { x: 0, z: 0 },
          { x: 4, z: 0 },
          { x: 4, z: 3 },
          { x: 0, z: 3 },
        ],
      }],
      ...options.props,
    },
    { enabled: options.enabled ?? true },
  )
  return node
}

describe('Boundary Wall character collision mesh proxy', () => {
  it('creates detached collision boxes without adding render geometry', () => {
    const node = createBoundaryWallNode()
    const runtimeObject = new THREE.Group()
    runtimeObject.position.set(10, 4, -7)
    runtimeObject.rotation.y = Math.PI / 2
    runtimeObject.scale.set(2, 1, 1)
    runtimeObject.updateMatrixWorld(true)

    const result = createBoundaryWallCollisionMeshProxyForNode({ node, runtimeObject })

    expect(result.status).toBe('created')
    if (result.status !== 'created') return
    expect(result.proxy.meshes).toHaveLength(4)
    expect(result.proxy.root.parent).toBeNull()
    expect(runtimeObject.children).toHaveLength(0)
    expect(result.proxy.root.userData.nodeId).toBe(node.id)
    expect(result.proxy.root.matrix).toEqual(runtimeObject.matrixWorld)
    result.proxy.meshes.forEach((mesh, index) => {
      expect(mesh.name).toBe(`BoundaryWallCollisionMesh/${index}`)
      expect(mesh.parent).toBe(result.proxy.root)
      expect(mesh.geometry.boundingBox?.isEmpty()).toBe(false)
      expect(mesh.visible).toBe(true)
      expect(mesh.userData[CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY].halfExtents)
        .toHaveLength(3)
    })
    result.proxy.geometries.forEach((geometry) => geometry.dispose())
  })

  it('registers a solid box that the kinematic character collision world can hit', () => {
    const runtimeObject = new THREE.Group()
    runtimeObject.position.set(10, 0, -7)
    runtimeObject.rotation.y = -1.207
    runtimeObject.updateMatrixWorld(true)
    const result = createBoundaryWallCollisionMeshProxyForNode({
      node: createBoundaryWallNode(),
      runtimeObject,
    })
    expect(result.status).toBe('created')
    if (result.status !== 'created') return

    const localToWorld = (x: number, y: number, z: number) => (
      new THREE.Vector3(x, y, z).applyMatrix4(runtimeObject.matrixWorld)
    )
    const worldToLocal = runtimeObject.matrixWorld.clone().invert()
    const world = createCapsuleCollisionWorld()
    result.proxy.meshes.forEach((mesh) => world.addMesh(mesh))
    const hit = world.resolveCapsule(new THREE.Object3D(), {
      segment: new THREE.Line3(
        localToWorld(4.3, 0.4, 1.5),
        localToWorld(4.3, 1.6, 1.5),
      ),
      radius: 0.25,
    }).find((entry) => entry.mesh.userData.boundaryWallCollisionProxy === true)

    expect(hit).toBeDefined()
    const localNormal = hit?.normal.clone().transformDirection(worldToLocal)
    expect(localNormal?.x).toBeGreaterThan(0.99)
    expect(world.resolveCapsule(new THREE.Object3D(), {
      segment: new THREE.Line3(
        localToWorld(2, 0.4, 1.5),
        localToWorld(2, 1.6, 1.5),
      ),
      radius: 0.25,
    })).toEqual([])
    result.proxy.geometries.forEach((geometry) => geometry.dispose())
  })

  it('stops repeated running and jumping outside the air wall', () => {
    const runtimeObject = new THREE.Group()
    runtimeObject.position.set(10, 0, -7)
    runtimeObject.rotation.y = -1.207
    runtimeObject.updateMatrixWorld(true)
    const result = createBoundaryWallCollisionMeshProxyForNode({
      node: createBoundaryWallNode({ props: { height: 8 } }),
      runtimeObject,
    })
    expect(result.status).toBe('created')
    if (result.status !== 'created') return

    const world = createCapsuleCollisionWorld()
    result.proxy.meshes.forEach((mesh) => world.addMesh(mesh))
    const localToWorld = (x: number, y: number, z: number) => (
      new THREE.Vector3(x, y, z).applyMatrix4(runtimeObject.matrixWorld)
    )
    const object = new THREE.Object3D()
    object.position.copy(localToWorld(5.5, 0.85, 1.5))
    const approachDirection = localToWorld(1, 0, 0).sub(localToWorld(0, 0, 0)).normalize()
    object.updateMatrixWorld(true)
    const capsule = {
      segment: new THREE.Line3(
        new THREE.Vector3(0, -0.5, 0),
        new THREE.Vector3(0, 0.5, 0),
      ),
      radius: 0.35,
    }
    const standingWorldY = object.position.y
    const worldToLocal = runtimeObject.matrixWorld.clone().invert()

    let minimumLocalCenterX = Number.POSITIVE_INFINITY
    for (let frame = 0; frame < 180; frame += 1) {
      object.position.addScaledVector(approachDirection, -8.2 / 60)
      object.position.y = frame < 72
        ? standingWorldY + 1.2 * Math.sin((frame / 72) * Math.PI)
        : standingWorldY
      object.updateMatrixWorld(true)
      for (let pass = 0; pass < 2; pass += 1) {
        for (const hit of world.resolveCapsule(object, capsule)) {
          object.position.addScaledVector(hit.normal, hit.depth)
          object.updateMatrixWorld(true)
        }
      }
      const localCenterX = object.position.clone().applyMatrix4(worldToLocal).x
      minimumLocalCenterX = Math.min(minimumLocalCenterX, localCenterX)
    }

    // The east wall's outer surface is at x=4.2. Its capsule contact plane
    // is x=4.55; allowing a small solver tolerance still rejects penetration.
    expect(minimumLocalCenterX).toBeGreaterThan(4.53)
    result.proxy.geometries.forEach((geometry) => geometry.dispose())
  })

  it('does not use stair look-ahead to teleport through a Boundary Wall', () => {
    const result = createBoundaryWallCollisionMeshProxyForNode({
      node: createBoundaryWallNode({ props: { height: 8 } }),
      runtimeObject: new THREE.Group(),
    })
    expect(result.status).toBe('created')
    if (result.status !== 'created') return

    const world = createCapsuleCollisionWorld()
    result.proxy.meshes.forEach((mesh) => world.addMesh(mesh))
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.1, 12),
      new THREE.MeshBasicMaterial(),
    )
    ground.position.set(0, -0.05, 1.5)
    ground.updateMatrixWorld(true)
    world.addMesh(ground)

    const object = new THREE.Object3D()
    object.position.set(5.5, 0.85, 1.5)
    object.rotation.y = Math.PI / 2
    object.updateMatrixWorld(true)
    const state = createNonPhysicsCharacterState({
      nodeId: 'character',
      object,
      props: clampCharacterControllerComponentProps({
        forwardAxis: '-z',
        runSpeed: 8.2,
        colliderRadius: 0.35,
        colliderHeight: 1.7,
        stepHeight: 0.3,
      }),
    })
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(11.5, 5, 1.5)
    camera.lookAt(5.5, 1.5, 1.5)
    camera.updateMatrixWorld(true)

    let minimumCenterX = Number.POSITIVE_INFINITY
    for (let frame = 0; frame < 240; frame += 1) {
      updateNonPhysicsCharacter(state, {
        moveX: 0,
        moveZ: 1,
        turn: 0,
        jump: frame === 0,
        gait: 'run',
        crouch: false,
        interact: false,
        camera,
      }, world, 1 / 60)
      minimumCenterX = Math.min(minimumCenterX, object.position.x)
    }

    // Continued pressure on level ground must not advance into or through
    // the east wall. Its capsule contact plane is x=4.55.
    expect(minimumCenterX).toBeGreaterThan(4.53)
    result.proxy.geometries.forEach((geometry) => geometry.dispose())
  })

  it('settles without rebounding at a shared Boundary Wall corner', () => {
    const result = createBoundaryWallCollisionMeshProxyForNode({
      node: createBoundaryWallNode({ props: { height: 8 } }),
      runtimeObject: new THREE.Group(),
    })
    expect(result.status).toBe('created')
    if (result.status !== 'created') return

    const world = createCapsuleCollisionWorld()
    result.proxy.meshes.forEach((mesh) => world.addMesh(mesh))
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.1, 12),
      new THREE.MeshBasicMaterial(),
    )
    ground.position.set(0, -0.05, 1.5)
    ground.updateMatrixWorld(true)
    world.addMesh(ground)

    const object = new THREE.Object3D()
    object.position.set(2.5, 0.85, 2.5)
    object.updateMatrixWorld(true)
    const state = createNonPhysicsCharacterState({
      nodeId: 'character',
      object,
      props: clampCharacterControllerComponentProps({
        forwardAxis: '-z',
        runSpeed: 8.2,
        colliderRadius: 0.35,
        colliderHeight: 1.7,
        stepHeight: 0.3,
      }),
    })
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(-1.1, 5, 7.3)
    camera.lookAt(2.5, 0.85, 2.5)
    camera.updateMatrixWorld(true)

    const settledX: number[] = []
    const settledZ: number[] = []
    let maximumSettledSpeed = 0
    for (let frame = 0; frame < 360; frame += 1) {
      updateNonPhysicsCharacter(state, {
        moveX: 0,
        moveZ: 1,
        turn: 0,
        jump: false,
        gait: 'run',
        crouch: false,
        interact: false,
        camera,
      }, world, 1 / 60)
      if (frame >= 300) {
        settledX.push(object.position.x)
        settledZ.push(object.position.z)
        maximumSettledSpeed = Math.max(
          maximumSettledSpeed,
          Math.hypot(state.velocity.x, state.velocity.z),
        )
      }
    }

    expect(Math.max(...settledX) - Math.min(...settledX)).toBeLessThan(0.001)
    expect(Math.max(...settledZ) - Math.min(...settledZ)).toBeLessThan(0.001)
    expect(maximumSettledSpeed).toBeLessThan(0.05)
    result.proxy.geometries.forEach((geometry) => geometry.dispose())
  })

  it('does not create collision when the component is disabled or has no contour', () => {
    const runtimeObject = new THREE.Group()
    expect(createBoundaryWallCollisionMeshProxyForNode({
      node: createBoundaryWallNode({ enabled: false }),
      runtimeObject,
    })).toEqual({ status: 'not-enabled' })

    const emptyNode = createBoundaryWallNode({ props: { customLoops: [] } })
    expect(createBoundaryWallCollisionMeshProxyForNode({
      node: emptyNode,
      runtimeObject,
    })).toEqual({ status: 'no-collision-segments' })
    expect(runtimeObject.children).toHaveLength(0)
  })

  it('keeps collision inside the original contour instead of extending wall ends', () => {
    const result = createBoundaryWallCollisionMeshProxyForNode({
      node: createBoundaryWallNode(),
      runtimeObject: new THREE.Group(),
    })
    expect(result.status).toBe('created')
    if (result.status !== 'created') return

    const world = createCapsuleCollisionWorld()
    result.proxy.meshes.forEach((mesh) => world.addMesh(mesh))
    // This point lies beyond the north-west corner along the former extended
    // wall direction. The finite contour ends at z=3 and must not reach it.
    expect(world.resolveCapsule(new THREE.Object3D(), {
      segment: new THREE.Line3(
        new THREE.Vector3(-0.5, 0.4, 4.5),
        new THREE.Vector3(-0.5, 1.6, 4.5),
      ),
      radius: 0.35,
    })).toEqual([])
    result.proxy.geometries.forEach((geometry) => geometry.dispose())
  })
})
