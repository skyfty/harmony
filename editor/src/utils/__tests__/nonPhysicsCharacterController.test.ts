import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  clampCharacterControllerComponentProps,
} from '@schema/components'
import {
  resolveCharacterCameraRelativeInput,
} from '@schema/characterControlRuntime'
import {
  createCapsuleCollisionWorld,
  type CapsuleCollisionWorld,
  type GroundProbe,
} from '@schema/capsuleCollision'
import {
  createNonPhysicsCharacterState,
  resolveSummerAfternoonSteeringAlpha,
  updateNonPhysicsCharacter,
} from '@schema/nonPhysicsCharacterController'
import {
  collectKinematicCharacterOwnedNodeIds,
  resolveCharacterMotionAuthority,
} from '@schema/kinematicCharacterAuthority'

function createProps() {
  return clampCharacterControllerComponentProps({
    forwardAxis: '-z',
    walkSpeed: 3,
    runSpeed: 6,
    jumpImpulse: 6.5,
    colliderRadius: 0.35,
    colliderHeight: 1.7,
    stepHeight: 0.3,
  })
}

function createGroundCollisionWorld(): CapsuleCollisionWorld {
  return {
    addMesh() {},
    removeMesh() {},
    refreshMeshBounds() {},
    clear() {},
    meshCount() {
      return 0
    },
    getStats() {
      return {
        totalMeshes: 0,
        candidateMeshes: 0,
        bvhCount: 0,
        lastResolveMs: 0,
        lastProbeGroundMs: 0,
        groundSamples: 0,
        groundCacheHits: 0,
      }
    },
    setGroundHeightSampler() {},
    ensureBVH() {},
    resolveCapsule() {
      return []
    },
    probeGround(origin, maxDistance): GroundProbe | null {
      const distance = Math.max(0, origin.y)
      if (distance > maxDistance) {
        return null
      }
      return {
        point: new THREE.Vector3(origin.x, 0, origin.z),
        normal: new THREE.Vector3(0, 1, 0),
        distance,
        object: new THREE.Object3D(),
      }
    },
  }
}

function createCharacterFixture() {
  const object = new THREE.Object3D()
  object.position.set(0, 0.85, 0)
  object.updateMatrixWorld(true)
  const state = createNonPhysicsCharacterState({
    nodeId: 'character',
    object,
    props: createProps(),
  })
  const collisionWorld = createGroundCollisionWorld()
  const camera = new THREE.PerspectiveCamera()
  camera.position.set(0, 5, 5)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)
  return { object, state, collisionWorld, camera }
}

describe('non-physics player controller', () => {
  it.each([
    ['W', 0, 1, 0, 1, 0, -1],
    ['S', 0, -1, 0, -1, 0, 1],
    ['A', -1, 0, -1, 0, -1, 0],
    ['D', 1, 0, 1, 0, 1, 0],
  ] as const)(
    'preserves camera-relative axes for %s',
    (_label, inputX, inputY, moveX, moveZ, worldX, worldZ) => {
      const result = resolveCharacterCameraRelativeInput(inputX, inputY, {
        forwardX: 0,
        forwardZ: -1,
        rightX: 1,
        rightZ: 0,
      })

      expect(result.moveX).toBeCloseTo(moveX, 6)
      expect(result.moveZ).toBeCloseTo(moveZ, 6)
      expect(result.worldX).toBeCloseTo(worldX, 6)
      expect(result.worldZ).toBeCloseTo(worldZ, 6)
      expect(result.magnitude).toBeCloseTo(1, 6)
    },
  )

  it('normalizes diagonal keyboard movement without collapsing either axis', () => {
    const result = resolveCharacterCameraRelativeInput(1, 1, {
      forwardX: 0,
      forwardZ: -1,
      rightX: 1,
      rightZ: 0,
    })

    expect(result.moveX).toBeCloseTo(Math.SQRT1_2, 6)
    expect(result.moveZ).toBeCloseTo(Math.SQRT1_2, 6)
    expect(result.magnitude).toBeCloseTo(1, 6)
  })

  it('converts the Summer Afternoon per-frame steering lerp to a stable frame-rate alpha', () => {
    const at60 = resolveSummerAfternoonSteeringAlpha(1 / 60)
    const twoStepsAt120 = 1 - Math.pow(
      1 - resolveSummerAfternoonSteeringAlpha(1 / 120),
      2,
    )

    expect(at60).toBeCloseTo(0.075, 10)
    expect(twoStepsAt120).toBeCloseTo(at60, 10)
  })

  it('uses the Summer Afternoon yaw interpolation profile for the local player', () => {
    const fixture = createCharacterFixture()
    fixture.state.yaw = 0
    fixture.camera.position.set(-5, 2, 0)
    fixture.camera.lookAt(0, 0, 0)
    fixture.camera.updateMatrixWorld(true)

    updateNonPhysicsCharacter(
      fixture.state,
      {
        moveX: 0,
        moveZ: 1,
        turn: 0,
        jump: false,
        gait: 'walk',
        crouch: false,
        interact: false,
        camera: fixture.camera,
        steeringProfile: 'summer-afternoon',
      },
      fixture.collisionWorld,
      1 / 60,
    )

    expect(fixture.state.steeringProfile).toBe('summer-afternoon')
    expect(fixture.state.lastYawErrorRad).toBeCloseTo(Math.PI / 2, 5)
    expect(fixture.state.lastYawAlpha).toBeCloseTo(0.075, 8)
    expect(fixture.state.yaw).toBeCloseTo(Math.PI / 2 * 0.075, 5)
  })

  it('centers the capsule around the controller root instead of extending it upward', () => {
    const fixture = createCharacterFixture()

    expect(fixture.state.capsule.segment.start.y).toBeCloseTo(-0.5, 6)
    expect(fixture.state.capsule.segment.end.y).toBeCloseTo(0.5, 6)
    expect(fixture.object.position.y).toBeCloseTo(0.85, 6)
  })

  it('gives the active player kinematic authority even when it has a rigidbody', () => {
    expect(resolveCharacterMotionAuthority({
      nodeId: 'player',
      controlledNodeId: 'player',
      hasCharacterController: true,
      hasRigidbody: true,
    })).toBe('kinematic-player')
    expect(resolveCharacterMotionAuthority({
      nodeId: 'player',
      controlledNodeId: 'player',
      hasCharacterController: true,
      hasRigidbody: false,
    })).toBe('kinematic-player')
    expect(resolveCharacterMotionAuthority({
      nodeId: 'npc',
      controlledNodeId: 'player',
      hasCharacterController: true,
      hasRigidbody: true,
    })).toBe('physics')
    expect(resolveCharacterMotionAuthority({
      nodeId: 'npc',
      controlledNodeId: 'player',
      hasCharacterController: true,
      hasRigidbody: false,
    })).toBe('kinematic-player')
  })

  it('excludes the controller root, target mesh and target descendants from collision geometry', () => {
    const owned = collectKinematicCharacterOwnedNodeIds([
      {
        id: 'player-root',
        components: {
          characterController: {
            props: { targetNodeId: 'character-render' },
          },
        },
        children: [{
          id: 'character-render',
          children: [{ id: 'character-skinned-mesh' }],
        }],
      },
      { id: 'ground' },
    ])

    expect([...owned]).toEqual([
      'player-root',
      'character-render',
      'character-skinned-mesh',
    ])
    expect(owned.has('ground')).toBe(false)
  })

  it('moves relative to the camera without walking backward', () => {
    const forwardFixture = createCharacterFixture()
    forwardFixture.camera.position.set(0, 5, 5)
    forwardFixture.camera.lookAt(0, 0, 0)
    forwardFixture.camera.updateMatrixWorld(true)

    updateNonPhysicsCharacter(
      forwardFixture.state,
      {
        moveX: 0,
        moveZ: 1,
        turn: 0,
        jump: false,
        gait: 'walk',
        crouch: false,
        interact: false,
        camera: forwardFixture.camera,
      },
      forwardFixture.collisionWorld,
      1 / 60,
    )

    expect(forwardFixture.object.position.z).toBeLessThan(0)
    expect(Math.abs(forwardFixture.object.position.x)).toBeLessThan(1e-5)

    const rightFixture = createCharacterFixture()
    updateNonPhysicsCharacter(
      rightFixture.state,
      {
        moveX: 1,
        moveZ: 0,
        turn: 0,
        jump: false,
        gait: 'walk',
        crouch: false,
        interact: false,
        camera: rightFixture.camera,
      },
      rightFixture.collisionWorld,
      1 / 60,
    )

    expect(rightFixture.object.position.x).toBeGreaterThan(0)
  })

  it('uses a semantic ground-height sampler when visual ground meshes are not vertically raycastable', () => {
    const world = createCapsuleCollisionWorld()
    world.setGroundHeightSampler(() => 4)

    const probe = world.probeGround(new THREE.Vector3(2, 5, 3), 2)

    expect(probe).not.toBeNull()
    expect(probe?.point).toEqual(new THREE.Vector3(2, 4, 3))
    expect(probe?.normal.x).toBeCloseTo(0, 8)
    expect(probe?.normal.y).toBeCloseTo(1, 8)
    expect(probe?.normal.z).toBeCloseTo(0, 8)
    expect(probe?.distance).toBeCloseTo(1, 8)
  })

  it('prefers a raised Floor mesh over the lower sampled ground', () => {
    const world = createCapsuleCollisionWorld()
    world.setGroundHeightSampler(() => 0)
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(10, 0.1, 10),
      new THREE.MeshBasicMaterial(),
    )
    floor.position.set(0, 2.45, 0)
    floor.updateMatrixWorld(true)
    world.addMesh(floor)

    const probe = world.probeGround(new THREE.Vector3(0, 3.4, 0), 1.2)

    expect(probe).not.toBeNull()
    expect(probe?.point.y).toBeCloseTo(2.5, 5)
    expect(probe?.distance).toBeCloseTo(0.9, 5)
  })

  it('queries only nearby spatial cells and builds a BVH lazily', () => {
    const world = createCapsuleCollisionWorld()
    for (let index = 0; index < 64; index += 1) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(1, 2, 0.2),
        new THREE.MeshBasicMaterial(),
      )
      wall.position.set(index * 32, 1, -1)
      wall.updateMatrixWorld(true)
      world.addMesh(wall)
    }
    expect(world.getStats().bvhCount).toBe(0)

    const object = new THREE.Object3D()
    object.position.set(0, 0.85, 0)
    object.updateMatrixWorld(true)
    world.resolveCapsule(object, {
      radius: 0.35,
      segment: new THREE.Line3(
        new THREE.Vector3(0, -0.5, 0),
        new THREE.Vector3(0, 0.5, 0),
      ),
    })

    const stats = world.getStats()
    expect(stats.totalMeshes).toBe(64)
    expect(stats.candidateMeshes).toBeLessThan(8)
    expect(stats.bvhCount).toBeLessThan(8)
  })

  it('caches ground height samples within the same frame window', () => {
    const world = createCapsuleCollisionWorld()
    let sampleCalls = 0
    world.setGroundHeightSampler(() => {
      sampleCalls += 1
      return 1
    })
    const origin = new THREE.Vector3(2, 3, 4)

    world.probeGround(origin, 3)
    const firstStats = world.getStats()
    world.probeGround(origin, 3)
    const secondStats = world.getStats()

    expect(firstStats.groundSamples).toBe(5)
    expect(secondStats.groundSamples).toBe(0)
    expect(secondStats.groundCacheHits).toBe(1)
    expect(sampleCalls).toBe(5)
  })

  it('consumes a grounded jump once and reports the transition', () => {
    const fixture = createCharacterFixture()
    const input = {
      moveX: 0,
      moveZ: 0,
      turn: 0,
      jump: true,
      gait: 'analog' as const,
      crouch: false,
      interact: false,
      camera: fixture.camera,
    }

    const first = updateNonPhysicsCharacter(
      fixture.state,
      input,
      fixture.collisionWorld,
      1 / 60,
    )
    const second = updateNonPhysicsCharacter(
      fixture.state,
      input,
      fixture.collisionWorld,
      1 / 60,
    )

    expect(first.justJumped).toBe(true)
    expect(fixture.state.velocity.y).toBeGreaterThan(0)
    expect(second.justJumped).toBe(false)
  })

  it('applies capsule contact correction and removes inward velocity', () => {
    const fixture = createCharacterFixture()
    fixture.collisionWorld.resolveCapsule = () => [{
      normal: new THREE.Vector3(0, 0, 1),
      depth: 0.05,
      mesh: new THREE.Mesh(),
    }]
    fixture.camera.position.set(0, 5, 5)
    fixture.camera.lookAt(0, 0, 0)
    fixture.camera.updateMatrixWorld(true)

    updateNonPhysicsCharacter(
      fixture.state,
      {
        moveX: 0,
        moveZ: 1,
        turn: 0,
        jump: false,
        gait: 'walk',
        crouch: false,
        interact: false,
        camera: fixture.camera,
      },
      fixture.collisionWorld,
      1 / 60,
    )

    expect(fixture.object.position.z).toBeGreaterThan(-0.1)
    expect(Math.max(0, -fixture.state.velocity.z)).toBeLessThan(0.5)
  })

  it('does not tunnel through a thin static wall during repeated updates', () => {
    const fixture = createCharacterFixture()
    fixture.object.position.set(0, 0.85, -0.7)
    fixture.object.updateMatrixWorld(true)
    fixture.camera.position.set(0, 5, 5)
    fixture.camera.lookAt(0, 0, 0)
    fixture.camera.updateMatrixWorld(true)

    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(4, 3, 0.1),
      new THREE.MeshBasicMaterial(),
    )
    wall.position.set(0, 1.5, -1)
    wall.updateMatrixWorld(true)
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(10, 0.1, 10),
      new THREE.MeshBasicMaterial(),
    )
    ground.position.set(0, -0.05, 0)
    ground.updateMatrixWorld(true)
    const collisionWorld = createCapsuleCollisionWorld()
    collisionWorld.addMesh(ground)
    collisionWorld.addMesh(wall)
    expect(collisionWorld.resolveCapsule(fixture.object, fixture.state.capsule).length).toBeGreaterThan(0)
    let resolvedHitCount = 0
    const resolveCapsule = collisionWorld.resolveCapsule
    collisionWorld.resolveCapsule = (object, capsule) => {
      const hits = resolveCapsule(object, capsule)
      resolvedHitCount += hits.length
      return hits
    }

    updateNonPhysicsCharacter(
      fixture.state,
      {
        moveX: 0,
        moveZ: 1,
        turn: 0,
        jump: false,
        gait: 'walk',
        crouch: false,
        interact: false,
        camera: fixture.camera,
      },
      collisionWorld,
      1 / 60,
    )
    expect(fixture.object.position.z).toBeGreaterThan(-0.65)

    for (let frame = 0; frame < 120; frame += 1) {
      updateNonPhysicsCharacter(
        fixture.state,
        {
          moveX: 0,
          moveZ: 1,
          turn: 0,
          jump: false,
          gait: 'walk',
          crouch: false,
          interact: false,
          camera: fixture.camera,
        },
        collisionWorld,
        1 / 60,
      )
    }

    expect(resolvedHitCount).toBeGreaterThan(0)
    expect(fixture.object.position.z).toBeGreaterThan(-0.65)
    expect(Math.hypot(fixture.state.velocity.x, fixture.state.velocity.z)).toBeLessThan(0.5)
  })
})
