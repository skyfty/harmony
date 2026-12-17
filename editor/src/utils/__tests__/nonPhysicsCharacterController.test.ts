import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  clampCharacterControllerComponentProps,
} from '@schema/components'
import {
  resolveCharacterCameraRelativeInput,
} from '@schema/characterControlRuntime'
import {
  CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY,
  createCapsuleCollisionWorld,
  type CapsuleCollisionWorld,
  type GroundProbe,
} from '@schema/capsuleCollision'
import {
  createNonPhysicsCharacterState,
  hasNonPhysicsCharacterWorldOrientationOverride,
  resetNonPhysicsCharacterState,
  resolveSummerAfternoonSteeringAlpha,
  setNonPhysicsCharacterWorldOrientationOverride,
  updateNonPhysicsCharacter,
} from '@schema/nonPhysicsCharacterController'
import {
  collectKinematicCharacterOwnedNodeIds,
  resolveCharacterMotionAuthority,
} from '@schema/kinematicCharacterAuthority'
import { createWallGroup } from '@schema/wallMesh'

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

function createStepCollisionWorld(): CapsuleCollisionWorld {
  const world = createCapsuleCollisionWorld()
  const addBox = (size: [number, number, number], position: [number, number, number]) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(...size),
      new THREE.MeshBasicMaterial(),
    )
    mesh.position.set(...position)
    mesh.updateMatrixWorld(true)
    world.addMesh(mesh)
  }

  // Descending toward -Z: each 0.18 m rise is below the 0.3 m step limit.
  addBox([4, 0.2, 3], [0, -0.1, 1.5])
  addBox([4, 0.2, 0.3], [0, -0.28, -0.15])
  addBox([4, 0.2, 0.3], [0, -0.48, -0.45])
  addBox([4, 0.2, 0.3], [0, -0.68, -0.75])
  addBox([4, 0.2, 2.5], [0, -0.88, -2.15])
  return world
}

function createGlassStairCollisionWorld(): CapsuleCollisionWorld {
  const world = createCapsuleCollisionWorld()
  const root = new THREE.Object3D()
  root.position.set(411.92796426032567, 12.873558015955197, -22.62720871733084)
  root.rotation.set(2.781398212601041, -0.313635666583381, 3.0094077596305326)
  root.scale.set(1.06, 0.9900000000000001, 0.9900000000000001)

  const ramp = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ side: THREE.FrontSide }),
  )
  ramp.name = 'glass-ramp'
  ramp.position.set(-0.03262929591107877, 2.1189698539089026, -0.0011220328315744155)
  ramp.rotation.set(-Math.PI / 2, -1.0842021724855044e-16, 0.00985619293140978)
  ramp.scale.set(3.853734825326187, 12.456581383063527, 2.3579476910000023)
  root.add(ramp)

  const addSidePanel = (
    name: string,
    position: [number, number, number],
  ) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([
        6.286497, 0.01, 0,
        -4.562881, 0.01, -3.591308,
        -6.286497, 0.01, 0,
      ], 3),
    )
    geometry.setIndex([0, 1, 2])
    geometry.computeVertexNormals()
    const panel = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ side: THREE.FrontSide }),
    )
    panel.name = name
    panel.position.set(...position)
    panel.rotation.set(-Math.PI / 2, 2.220446049250313e-16, -1.5609401338634872)
    root.add(panel)
  }

  addSidePanel('glass-side-left', [1.8934299963780745, 2.1139698539089036, -0.02010625955568912])
  addSidePanel('glass-side-right', [-1.958688588200232, 2.1139698539089036, 0.01786219389252608])
  root.updateMatrixWorld(true)
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) world.addMesh(child)
  })

  const lowerLanding = new THREE.Mesh(
    new THREE.BoxGeometry(8, 0.2, 5),
    new THREE.MeshBasicMaterial(),
  )
  lowerLanding.name = 'glass-lower-landing'
  lowerLanding.position.set(409.7, 12.6, -31)
  lowerLanding.updateMatrixWorld(true)
  world.addMesh(lowerLanding)
  return world
}

function moveAlongGlassStair(
  fixture: ReturnType<typeof createCharacterFixture>,
  start: THREE.Vector3,
  direction: THREE.Vector3,
  frames: number,
): { minimumY: number; maximumVerticalVelocity: number } {
  fixture.collisionWorld = createGlassStairCollisionWorld()
  fixture.object.position.copy(start)
  fixture.object.updateMatrixWorld(true)
  fixture.camera.position.set(
    start.x - direction.x * 6,
    start.y + 4,
    start.z - direction.z * 6,
  )
  fixture.camera.lookAt(
    start.x + direction.x * 6,
    start.y,
    start.z + direction.z * 6,
  )
  fixture.camera.updateMatrixWorld(true)

  let minimumY = start.y
  let maximumVerticalVelocity = 0
  for (let frame = 0; frame < frames; frame += 1) {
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
    minimumY = Math.min(minimumY, fixture.object.position.y)
    maximumVerticalVelocity = Math.max(maximumVerticalVelocity, fixture.state.velocity.y)
  }
  return { minimumY, maximumVerticalVelocity }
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
  it('preserves the complete Move To orientation until movement resumes', () => {
    const fixture = createCharacterFixture()
    const targetQuaternion = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0.35, 1.4, -0.2, 'XYZ'),
    ).normalize()
    setNonPhysicsCharacterWorldOrientationOverride(fixture.state, targetQuaternion)

    for (let frame = 0; frame < 6; frame += 1) {
      updateNonPhysicsCharacter(
        fixture.state,
        {
          moveX: 0,
          moveZ: 0,
          turn: 0,
          jump: false,
          gait: 'analog',
          crouch: false,
          interact: false,
          camera: fixture.camera,
        },
        fixture.collisionWorld,
        1 / 60,
      )
      const worldQuaternion = fixture.object.getWorldQuaternion(new THREE.Quaternion())
      expect(worldQuaternion.angleTo(targetQuaternion)).toBeLessThan(1e-6)
      expect(hasNonPhysicsCharacterWorldOrientationOverride(fixture.state)).toBe(true)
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
      fixture.collisionWorld,
      1 / 60,
    )
    expect(hasNonPhysicsCharacterWorldOrientationOverride(fixture.state)).toBe(false)
    const resumedQuaternion = fixture.object.getWorldQuaternion(new THREE.Quaternion())
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(resumedQuaternion).y).toBeGreaterThan(0.999)
  })

  it('clears a Move To orientation override when the character state resets', () => {
    const fixture = createCharacterFixture()
    setNonPhysicsCharacterWorldOrientationOverride(
      fixture.state,
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1.2, 0.2)),
    )
    expect(hasNonPhysicsCharacterWorldOrientationOverride(fixture.state)).toBe(true)

    resetNonPhysicsCharacterState(fixture.state)

    expect(hasNonPhysicsCharacterWorldOrientationOverride(fixture.state)).toBe(false)
  })

  it('ignores invisible collision meshes and children beneath hidden groups', () => {
    const world = createCapsuleCollisionWorld()
    const hiddenMesh = new THREE.Mesh(
      new THREE.BoxGeometry(4, 1, 4),
      new THREE.MeshBasicMaterial(),
    )
    hiddenMesh.visible = false
    hiddenMesh.updateMatrixWorld(true)
    world.addMesh(hiddenMesh)

    const hiddenParent = new THREE.Group()
    hiddenParent.visible = false
    const nestedMesh = new THREE.Mesh(
      new THREE.BoxGeometry(4, 1, 4),
      new THREE.MeshBasicMaterial(),
    )
    hiddenParent.add(nestedMesh)
    hiddenParent.updateMatrixWorld(true)
    world.addMesh(nestedMesh)

    expect(world.meshCount()).toBe(0)
    expect(world.probeGround(new THREE.Vector3(0, 2, 0), 3)).toBeNull()
  })

  it('excludes visual-only meshes from character collision', () => {
    const world = createCapsuleCollisionWorld()
    const visualMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 4),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    visualMesh.userData.collisionExcluded = true
    visualMesh.updateMatrixWorld(true)
    world.addMesh(visualMesh)

    expect(world.meshCount()).toBe(0)
  })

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

  it('applies a runtime speed scale to the local non-physics controller', () => {
    const fixture = createCharacterFixture()
    for (let index = 0; index < 180; index += 1) {
      updateNonPhysicsCharacter(
        fixture.state,
        {
          moveX: 0,
          moveZ: 1,
          turn: 0,
          jump: false,
          gait: 'walk',
          speedScale: 0.7,
          crouch: false,
          interact: false,
          camera: fixture.camera,
        },
        fixture.collisionWorld,
        1 / 60,
      )
    }

    expect(Math.hypot(
      fixture.state.velocity.x,
      fixture.state.velocity.z,
    )).toBeCloseTo(2.1, 1)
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

  it('uses a raised Floor mesh without evaluating the ground-height sampler', () => {
    const world = createCapsuleCollisionWorld()
    let sampleCalls = 0
    world.setGroundHeightSampler(() => {
      sampleCalls += 1
      return -20
    })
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
    expect(sampleCalls).toBe(0)
  })

  it('keeps a walkable Floor authoritative when the terrain sampler is higher', () => {
    const world = createCapsuleCollisionWorld()
    let sampleCalls = 0
    world.setGroundHeightSampler(() => {
      sampleCalls += 1
      return 20
    })
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(10, 0.1, 10),
      new THREE.MeshBasicMaterial(),
    )
    floor.position.set(0, 2.45, 0)
    floor.updateMatrixWorld(true)
    world.addMesh(floor)

    const probe = world.probeGround(new THREE.Vector3(0, 3.4, 0), 1.2)

    expect(probe?.point.y).toBeCloseTo(2.5, 5)
    expect(probe?.distance).toBeCloseTo(0.9, 5)
    expect(sampleCalls).toBe(0)
  })

  it('uses the height sampler when nearby geometry has no walkable surface', () => {
    const world = createCapsuleCollisionWorld()
    let sampleCalls = 0
    world.setGroundHeightSampler(() => {
      sampleCalls += 1
      return 1
    })
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    wall.position.y = 2
    wall.updateMatrixWorld(true)
    world.addMesh(wall)

    const probe = world.probeGround(new THREE.Vector3(0, 4, 0), 4)

    expect(probe?.point.y).toBeCloseTo(1, 5)
    expect(sampleCalls).toBe(5)
  })

  it('falls back to the height sampler when a floor is beyond the probe range', () => {
    const world = createCapsuleCollisionWorld()
    let sampleCalls = 0
    world.setGroundHeightSampler(() => {
      sampleCalls += 1
      return 2.5
    })
    const outOfRangeFloor = new THREE.Mesh(
      new THREE.BoxGeometry(10, 0.1, 10),
      new THREE.MeshBasicMaterial(),
    )
    outOfRangeFloor.position.set(0, -0.05, 0)
    outOfRangeFloor.updateMatrixWorld(true)
    world.addMesh(outOfRangeFloor)

    const probe = world.probeGround(new THREE.Vector3(0, 3, 0), 1)

    expect(probe?.point.y).toBeCloseTo(2.5, 5)
    expect(probe?.distance).toBeCloseTo(0.5, 5)
    expect(sampleCalls).toBe(5)
  })

  it('finds walkable ground when stair geometry has reversed triangle winding', () => {
    const world = createCapsuleCollisionWorld()
    const stairSurface = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.FrontSide }),
    )
    stairSurface.rotation.x = -Math.PI / 2
    stairSurface.scale.x = -1
    stairSurface.position.y = 2
    stairSurface.updateMatrixWorld(true)
    world.addMesh(stairSurface)

    const probe = world.probeGround(new THREE.Vector3(0, 3, 0), 2)

    expect(probe).not.toBeNull()
    expect(probe?.point.y).toBeCloseTo(2, 5)
    expect(probe?.normal.y).toBeGreaterThan(0.99)
  })

  it('prefers a reversed-winding stair tread over a lower forward-facing floor', () => {
    const world = createCapsuleCollisionWorld()
    const stairSurface = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.FrontSide }),
    )
    stairSurface.rotation.x = -Math.PI / 2
    stairSurface.scale.x = -1
    stairSurface.position.y = 2
    stairSurface.updateMatrixWorld(true)
    world.addMesh(stairSurface)
    const lowerFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.FrontSide }),
    )
    lowerFloor.rotation.x = -Math.PI / 2
    lowerFloor.updateMatrixWorld(true)
    world.addMesh(lowerFloor)

    const minimumGroundNormalY = Math.cos(THREE.MathUtils.degToRad(50))
    const probe = world.probeGround(
      new THREE.Vector3(0, 3, 0),
      4,
      { minNormalY: minimumGroundNormalY },
    )

    expect(probe).not.toBeNull()
    expect(probe?.point.y).toBeCloseTo(2, 5)
    expect(probe?.normal.y).toBeGreaterThan(0.99)
  })

  it('does not treat vertical stair faces as walkable ground', () => {
    const world = createCapsuleCollisionWorld()
    const verticalWall = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    verticalWall.position.y = 2
    verticalWall.updateMatrixWorld(true)
    world.addMesh(verticalWall)

    const wallProbe = world.probeGround(new THREE.Vector3(0, 4, 0), 4)

    expect(wallProbe).toBeNull()
  })

  it('selects lower walkable ground instead of a vertical face above it', () => {
    const world = createCapsuleCollisionWorld()
    const verticalWall = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    verticalWall.position.y = 2.5
    verticalWall.updateMatrixWorld(true)
    world.addMesh(verticalWall)
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.updateMatrixWorld(true)
    world.addMesh(floor)

    const probe = world.probeGround(new THREE.Vector3(0, 4, 0), 5)

    expect(probe).not.toBeNull()
    expect(probe?.point.y).toBeCloseTo(0, 5)
    expect(probe?.normal.y).toBeCloseTo(1, 5)
  })

  it('continues past a tilted riser to find the walkable surface below it', () => {
    const world = createCapsuleCollisionWorld()
    const tiltedRiser = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    tiltedRiser.rotation.x = -0.2
    tiltedRiser.position.y = 2.5
    tiltedRiser.updateMatrixWorld(true)
    world.addMesh(tiltedRiser)
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.updateMatrixWorld(true)
    world.addMesh(floor)

    const minimumGroundNormalY = Math.cos(THREE.MathUtils.degToRad(50))
    const probe = world.probeGround(
      new THREE.Vector3(0, 4, 0),
      5,
      { minNormalY: minimumGroundNormalY },
    )

    expect(probe).not.toBeNull()
    expect(probe?.point.y).toBeCloseTo(0, 5)
    expect(probe?.normal.y).toBeCloseTo(1, 5)
  })

  it('indexes animated skinned stair meshes by their posed bounds', () => {
    const world = createCapsuleCollisionWorld()
    const bone = new THREE.Bone()
    bone.position.y = 0
    const skeleton = new THREE.Skeleton([bone])
    const geometry = new THREE.BoxGeometry(4, 0.2, 4)
    const vertexCount = geometry.getAttribute('position').count
    geometry.setAttribute(
      'skinIndex',
      new THREE.Float32BufferAttribute(new Float32Array(vertexCount * 4), 4),
    )
    const skinWeights = new Float32Array(vertexCount * 4)
    for (let index = 0; index < vertexCount; index += 1) {
      skinWeights[index * 4] = 1
    }
    geometry.setAttribute(
      'skinWeight',
      new THREE.Float32BufferAttribute(skinWeights, 4),
    )
    const skinnedStairs = new THREE.SkinnedMesh(
      geometry,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    skinnedStairs.add(bone)
    skinnedStairs.bind(skeleton)
    skinnedStairs.updateMatrixWorld(true)
    skeleton.update()
    world.addMesh(skinnedStairs)
    bone.position.set(40, 2, 0)
    bone.updateMatrixWorld(true)
    skeleton.update()

    const probe = world.probeGround(new THREE.Vector3(40, 4, 0), 3)

    expect(probe).not.toBeNull()
    expect(probe?.point.x).toBeCloseTo(40, 4)
    expect(probe?.point.y).toBeCloseTo(2.1, 4)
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

  it('uses terrain sampling outside a floor and stops once the floor supports the character', () => {
    const fixture = createCharacterFixture()
    const world = createCapsuleCollisionWorld()
    let sampleCalls = 0
    world.setGroundHeightSampler(() => {
      sampleCalls += 1
      return 2.5
    })
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.1, 8),
      new THREE.MeshBasicMaterial(),
    )
    floor.position.set(0, 2.45, 0)
    floor.updateMatrixWorld(true)
    world.addMesh(floor)
    fixture.collisionWorld = world
    fixture.object.position.set(0, 3.35, 0)
    fixture.object.updateMatrixWorld(true)
    fixture.camera.position.set(-6, 7.35, 0)
    fixture.camera.lookAt(0, 3.35, 0)
    fixture.camera.updateMatrixWorld(true)
    const input = (moveZ: number) => ({
      moveX: 0,
      moveZ,
      turn: 0,
      jump: false,
      gait: 'walk' as const,
      crouch: false,
      interact: false,
      camera: fixture.camera,
    })
    const expectOnFloor = () => {
      expect(fixture.state.grounded).toBe(true)
      expect(fixture.object.position.y).toBeCloseTo(3.35, 5)
    }

    for (let frame = 0; frame < 30; frame += 1) {
      updateNonPhysicsCharacter(fixture.state, input(1), world, 1 / 60)
      expectOnFloor()
    }
    expect(sampleCalls).toBe(0)

    for (let frame = 0; frame < 65; frame += 1) {
      updateNonPhysicsCharacter(fixture.state, input(1), world, 1 / 60)
      expectOnFloor()
    }
    expect(fixture.object.position.x).toBeGreaterThan(2)
    expect(sampleCalls).toBeGreaterThan(0)

    for (let frame = 0; frame < 85; frame += 1) {
      updateNonPhysicsCharacter(fixture.state, input(-1), world, 1 / 60)
      expectOnFloor()
    }
    expect(fixture.object.position.x).toBeLessThan(1.5)
    const samplesAfterReturningInside = sampleCalls
    for (let frame = 0; frame < 20; frame += 1) {
      updateNonPhysicsCharacter(fixture.state, input(0), world, 1 / 60)
      expectOnFloor()
    }
    expect(sampleCalls).toBe(samplesAfterReturningInside)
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

  it('descends contiguous stairs without being pushed back by each riser', () => {
    const fixture = createCharacterFixture()
    fixture.collisionWorld = createStepCollisionWorld()
    fixture.object.position.set(0, 0.85, 1.2)
    fixture.object.updateMatrixWorld(true)

    const input = {
      moveX: 0,
      moveZ: 1,
      turn: 0,
      jump: false,
      gait: 'walk' as const,
      crouch: false,
      interact: false,
      camera: fixture.camera,
    }
    for (let frame = 0; frame < 70; frame += 1) {
      updateNonPhysicsCharacter(
        fixture.state,
        input,
        fixture.collisionWorld,
        1 / 60,
      )
    }

    expect(fixture.object.position.z).toBeLessThan(-1.5)
    expect(fixture.object.position.y).toBeLessThan(0.3)
    expect(fixture.state.grounded).toBe(true)
  })

  it('climbs the same stair profile when moving in the opposite direction', () => {
    const fixture = createCharacterFixture()
    fixture.collisionWorld = createStepCollisionWorld()
    fixture.object.position.set(0, 0.05, -1.6)
    fixture.object.updateMatrixWorld(true)
    fixture.camera.position.set(0, 5, -6)
    fixture.camera.lookAt(0, 0, 0)
    fixture.camera.updateMatrixWorld(true)

    const input = {
      moveX: 0,
      moveZ: 1,
      turn: 0,
      jump: false,
      gait: 'walk' as const,
      crouch: false,
      interact: false,
      camera: fixture.camera,
    }
    for (let frame = 0; frame < 70; frame += 1) {
      updateNonPhysicsCharacter(
        fixture.state,
        input,
        fixture.collisionWorld,
        1 / 60,
      )
    }

    expect(fixture.object.position.z).toBeGreaterThan(1.2)
    expect(fixture.object.position.y).toBeGreaterThan(0.75)
    expect(fixture.state.grounded).toBe(true)
  })

  it('steps onto a descending stair ramp that starts just below the upper landing', () => {
    const fixture = createCharacterFixture()
    const world = createCapsuleCollisionWorld()
    const landing = new THREE.Mesh(
      new THREE.BoxGeometry(8, 0.02, 5),
      new THREE.MeshBasicMaterial(),
    )
    landing.position.set(414.5, 12.944, -15.3)
    landing.updateMatrixWorld(true)
    world.addMesh(landing)

    const ramp = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    ramp.name = 'Stair collision ramp'
    ramp.userData.nodeId = 'stair-collision-ramp'
    ramp.position.set(412.9513023932296, 11.550529363672283, -19.89625057479143)
    ramp.rotation.set(-0.6351586574509588, 0.2722326199083754, 0.18625562156559428)
    ramp.scale.set(3.0696209246803114, 0.14142075666402745, 4.677554541999407)
    ramp.updateMatrixWorld(true)
    world.addMesh(ramp)

    fixture.collisionWorld = world
    fixture.object.position.set(414.7111493083953, 13.804307710564023, -14.98330092839149)
    fixture.object.updateMatrixWorld(true)
    const direction = new THREE.Vector3(-0.548, 0, -0.836).normalize()
    fixture.camera.position.set(
      fixture.object.position.x - direction.x * 6,
      fixture.object.position.y + 4,
      fixture.object.position.z - direction.z * 6,
    )
    fixture.camera.lookAt(
      fixture.object.position.x + direction.x * 6,
      fixture.object.position.y,
      fixture.object.position.z + direction.z * 6,
    )
    fixture.camera.updateMatrixWorld(true)

    for (let frame = 0; frame < 100; frame += 1) {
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
    }

    expect(fixture.object.position.z).toBeLessThan(-18)
    expect(fixture.object.position.y).toBeLessThan(12.8)
    expect(fixture.state.grounded).toBe(true)
  })

  it('descends the glass stair surface without getting stuck at its top edge', () => {
    const fixture = createCharacterFixture()
    const motion = moveAlongGlassStair(
      fixture,
      new THREE.Vector3(413.7, 17.64953494897141, -18.2),
      new THREE.Vector3(-0.388, 0, -0.922).normalize(),
      220,
    )

    expect(fixture.object.position.x).toBeLessThan(409.6)
    expect(fixture.object.position.z).toBeLessThan(-28)
    expect(fixture.object.position.y).toBeLessThan(14.1)
    expect(fixture.state.grounded).toBe(true)
    expect(motion.maximumVerticalVelocity).toBeLessThan(1e-5)
  })

  it('climbs the glass stair surface while keeping walkable contact grounded', () => {
    const fixture = createCharacterFixture()
    const motion = moveAlongGlassStair(
      fixture,
      new THREE.Vector3(409.7, 13.977440637902241, -27.7),
      new THREE.Vector3(0.388, 0, 0.922).normalize(),
      210,
    )

    expect(fixture.object.position.x).toBeGreaterThan(413.7)
    expect(fixture.object.position.z).toBeGreaterThan(-18.2)
    expect(fixture.object.position.y).toBeGreaterThan(17.7)
    expect(fixture.state.grounded).toBe(true)
    expect(motion.minimumY).toBeGreaterThan(13.9)
    expect(motion.maximumVerticalVelocity).toBeLessThan(1e-5)
  })

  it('reacquires stair support after briefly walking off the top edge', () => {
    const fixture = createCharacterFixture()
    fixture.collisionWorld.probeGround = (origin, maxDistance): GroundProbe | null => {
      if (origin.z <= 0.72 && origin.z > 0.62) {
        return null
      }
      const surfaceY = origin.z > 0.72 ? 0 : -0.18
      const distance = Math.max(0, origin.y - surfaceY)
      if (distance > maxDistance) {
        return null
      }
      return {
        point: new THREE.Vector3(origin.x, surfaceY, origin.z),
        normal: new THREE.Vector3(0, 1, 0),
        distance,
        object: new THREE.Object3D(),
      }
    }
    fixture.object.position.set(0, 0.85, 1.2)
    fixture.object.updateMatrixWorld(true)

    const input = {
      moveX: 0,
      moveZ: 1,
      turn: 0,
      jump: false,
      gait: 'walk' as const,
      crouch: false,
      interact: false,
      camera: fixture.camera,
    }
    for (let frame = 0; frame < 70; frame += 1) {
      updateNonPhysicsCharacter(
        fixture.state,
        input,
        fixture.collisionWorld,
        1 / 60,
      )
    }

    expect(fixture.object.position.z).toBeLessThan(-1)
    expect(fixture.object.position.y).toBeCloseTo(0.67, 3)
    expect(fixture.state.grounded).toBe(true)
  })

  it('does not snap down ledges taller than the configured step height', () => {
    const fixture = createCharacterFixture()
    const world = createCapsuleCollisionWorld()
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.2, 2),
      new THREE.MeshBasicMaterial(),
    )
    top.position.set(0, -0.1, 1)
    top.updateMatrixWorld(true)
    world.addMesh(top)
    const lowerFloor = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.2, 4),
      new THREE.MeshBasicMaterial(),
    )
    lowerFloor.position.set(0, -1.3, -2.2)
    lowerFloor.updateMatrixWorld(true)
    world.addMesh(lowerFloor)
    fixture.collisionWorld = world
    fixture.object.position.set(0, 0.85, 0.2)
    fixture.object.updateMatrixWorld(true)

    const input = {
      moveX: 0,
      moveZ: 1,
      turn: 0,
      jump: false,
      gait: 'walk' as const,
      crouch: false,
      interact: false,
      camera: fixture.camera,
    }
    for (let frame = 0; frame < 12; frame += 1) {
      updateNonPhysicsCharacter(
        fixture.state,
        input,
        fixture.collisionWorld,
        1 / 60,
      )
    }

    expect(fixture.object.position.z).toBeLessThan(0)
    expect(fixture.object.position.y).toBeGreaterThan(0.6)
    expect(fixture.state.grounded).toBe(false)
  })

  it('keeps the upper support when a lower surface is nearby but nothing blocks movement', () => {
    const fixture = createCharacterFixture()
    fixture.collisionWorld.probeGround = (origin, maxDistance): GroundProbe | null => {
      const surfaceY = origin.y > 0.8 ? 0 : -0.2
      const distance = Math.max(0, origin.y - surfaceY)
      if (distance > maxDistance) {
        return null
      }
      return {
        point: new THREE.Vector3(origin.x, surfaceY, origin.z),
        normal: new THREE.Vector3(0, 1, 0),
        distance,
        object: new THREE.Object3D(),
      }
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
      fixture.collisionWorld,
      1 / 60,
    )

    expect(fixture.object.position.y).toBeCloseTo(0.85, 5)
    expect(fixture.state.grounded).toBe(true)
  })

  it('keeps stair support when the capsule edge overlaps the tread', () => {
    const fixture = createCharacterFixture()
    fixture.collisionWorld.probeGround = (origin, maxDistance): GroundProbe | null => {
      if (origin.x > -0.2) {
        return null
      }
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
    }

    updateNonPhysicsCharacter(
      fixture.state,
      {
        moveX: 0,
        moveZ: 0,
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

    expect(fixture.object.position.y).toBeCloseTo(0.85, 5)
    expect(fixture.state.grounded).toBe(true)
    expect(fixture.state.lastGroundProbePointY).toBeCloseTo(0, 5)
  })

  it('applies capsule contact correction and removes inward velocity', () => {
    const fixture = createCharacterFixture()
    const blockingMesh = new THREE.Mesh()
    blockingMesh.name = 'Blocking rail'
    blockingMesh.userData.nodeId = 'blocking-rail-node'
    fixture.collisionWorld.resolveCapsule = () => [{
      normal: new THREE.Vector3(0, 0, 1),
      depth: 0.05,
      mesh: blockingMesh,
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
    expect(fixture.state.lastCollisionHits[0]).toMatchObject({
      nodeId: 'blocking-rail-node',
      meshName: 'Blocking rail',
      depth: 0.05,
    })
    expect(fixture.state.lastCollisionHits[0]?.normal.toArray()).toEqual([0, 0, 1])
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

  it('keeps blocking a thin rail after the contact normal turns outward', () => {
    const fixture = createCharacterFixture()
    fixture.camera.position.set(0, 5, -5)
    fixture.camera.lookAt(0, 0.85, 3)
    fixture.camera.updateMatrixWorld(true)

    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(4, 3, 0.08),
      new THREE.MeshBasicMaterial(),
    )
    rail.name = 'Thin rail'
    rail.userData.thinCollisionSurface = true
    rail.updateMatrixWorld(true)
    let collisionCall = 0
    fixture.collisionWorld.resolveCapsule = () => {
      collisionCall += 1
      return [{
        normal: new THREE.Vector3(0, 0, 1),
        depth: collisionCall === 1 ? 0.15 : 0.005,
        mesh: rail,
      }]
    }

    for (let frame = 0; frame < 2; frame += 1) {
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
    }

    expect(fixture.object.position.z).toBeCloseTo(0, 5)
    expect(Math.abs(fixture.state.velocity.z)).toBeLessThan(0.5)
  })

  it.each([
    { wallWidth: 0.2, label: 'from the positive side', startX: 414.4, cameraX: 420.4, lookAtX: 408.4, expectedSign: 'negative' },
    { wallWidth: 0.2, label: 'from the negative side', startX: 411.9, cameraX: 405.9, lookAtX: 417.9, expectedSign: 'positive' },
    { wallWidth: 1, label: 'from the positive side', startX: 414.4, cameraX: 420.4, lookAtX: 408.4, expectedSign: 'negative' },
    { wallWidth: 1, label: 'from the negative side', startX: 411.8, cameraX: 405.8, lookAtX: 417.8, expectedSign: 'positive' },
  ])('does not tunnel through a $wallWidth m multi-segment wall $label', ({
    wallWidth,
    startX,
    cameraX,
    lookAtX,
    expectedSign,
  }) => {
    const fixture = createCharacterFixture()
    const world = createCapsuleCollisionWorld()
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.1, 20),
      new THREE.MeshBasicMaterial(),
    )
    floor.position.set(412, 7.24, -32)
    floor.updateMatrixWorld(true)
    world.addMesh(floor)

    const wallPoints = [
      { x: -3.6869018888332334, y: -2.743032710073919, z: -10.714424391483497 },
      { x: -2.377237770370016, y: -2.744193925061599, z: -6.974793610785724 },
      { x: -1.188618885185008, y: -2.7453551400492797, z: -3.487396805392862 },
      { x: 0, y: -2.7465163550369596, z: 0 },
      { x: 1.1886188851850648, y: -2.7476775700246394, z: 3.487396805392862 },
      { x: 2.3772377703701295, y: -2.74883878501232, z: 6.974793610785724 },
      { x: 5.147075807747967, y: -2.75, z: 14.647773361191714 },
    ]
    const wallGroupPosition = new THREE.Vector3(
      412.5593453254239,
      10.04,
      -34.399706675301466,
    )
    const wallGroup = createWallGroup({
      type: 'Wall',
      chains: [{
        closed: false,
        points: wallPoints,
      }],
      openings: [],
      dimensions: { height: 5.5, width: wallWidth, thickness: 0.2 },
    })
    wallGroup.position.copy(wallGroupPosition)
    wallGroup.updateMatrixWorld(true)
    const wallMesh = wallGroup.children.find((child): child is THREE.Mesh => (
      child instanceof THREE.Mesh && child.name === 'WallMesh'
    ))
    expect(wallMesh).toBeDefined()
    world.addMesh(wallMesh!)

    fixture.collisionWorld = world
    fixture.state.props = clampCharacterControllerComponentProps({
      ...fixture.state.props,
      walkSpeed: 5.4,
      runSpeed: 8.2,
    })
    fixture.object.position.set(startX, 8.14, -32.5655)
    fixture.object.updateMatrixWorld(true)
    fixture.camera.position.set(cameraX, 10.14, -32.6)
    fixture.camera.lookAt(lookAtX, 8.14, -32.5655)
    fixture.camera.updateMatrixWorld(true)

    for (let frame = 0; frame < 180; frame += 1) {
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
    }

    const worldWallPoints = wallPoints.map((point) => (
      new THREE.Vector3(point.x, point.y, point.z).add(wallGroupPosition)
    ))
    const characterPoint = new THREE.Vector3(
      fixture.object.position.x,
      0,
      fixture.object.position.z,
    )
    let signedDistance = Number.POSITIVE_INFINITY
    for (let index = 0; index < worldWallPoints.length - 1; index += 1) {
      const start = worldWallPoints[index]!
      const end = worldWallPoints[index + 1]!
      const segmentX = end.x - start.x
      const segmentZ = end.z - start.z
      const length = Math.hypot(segmentX, segmentZ)
      const cross = segmentX * (characterPoint.z - start.z)
        - segmentZ * (characterPoint.x - start.x)
      if (Math.abs(cross / length) < Math.abs(signedDistance)) {
        signedDistance = cross / length
      }
    }

    if (expectedSign === 'negative') {
      expect(signedDistance).toBeLessThan(0)
    } else {
      expect(signedDistance).toBeGreaterThan(0)
    }
  })

  it('slides to a stop against adjacent convex obstacles without gaining velocity', () => {
    const fixture = createCharacterFixture()
    const world = createCapsuleCollisionWorld()
    const groundY = 12.954307710564024
    const addClosedMesh = (
      geometry: THREE.BufferGeometry,
      position: THREE.Vector3,
      rotationY = 0,
    ) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
      mesh.userData[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = true
      mesh.position.copy(position)
      mesh.rotation.y = rotationY
      mesh.updateMatrixWorld(true)
      world.addMesh(mesh)
      return mesh
    }

    const heart = addClosedMesh(
      new THREE.BoxGeometry(1.6338194932, 3.3663135001, 6.0368941344),
      new THREE.Vector3(430.7249593417, 14.6698553501 - groundY, -23.7413964198),
    )
    heart.userData['convexCapsuleCollisionProxy'] = {
      halfExtents: [0.8169097466, 1.6831567500, 3.0184470672],
    }
    const wallNormal = new THREE.Vector3(-0.3568030080, 0, -0.9341796473)
    const contactCenter = new THREE.Vector3(429.9688289882, 0.85, -20.3090825752)
    const wallSurface = contactCenter.clone().addScaledVector(wallNormal, -0.35)
    const wall = addClosedMesh(
      new THREE.BoxGeometry(12, 3, 0.1),
      wallSurface.clone().addScaledVector(wallNormal, 0.05),
      Math.atan2(wallNormal.x, wallNormal.z),
    )
    wall.userData.boundaryWallCollisionProxy = true
    wall.userData['convexCapsuleCollisionProxy'] = {
      halfExtents: [6, 1.5, 0.05],
    }
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(30, 0.1, 30),
      new THREE.MeshBasicMaterial(),
    )
    ground.position.set(430, -0.05, -23)
    ground.updateMatrixWorld(true)
    world.addMesh(ground)
    fixture.collisionWorld = world

    const start = new THREE.Vector3(429.4109227748, 0.85, -22.4960815915)
    const direction = new THREE.Vector3(0.9800127011, 0, 0.1989349284).normalize()
    fixture.object.position.copy(start)
    fixture.object.updateMatrixWorld(true)
    fixture.camera.position.copy(start)
      .addScaledVector(direction, -6)
      .add(new THREE.Vector3(0, 4, 0))
    fixture.camera.lookAt(
      start.x + direction.x * 6,
      start.y,
      start.z + direction.z * 6,
    )
    fixture.camera.updateMatrixWorld(true)

    let maximumHorizontalSpeed = 0
    const finalPositions: THREE.Vector3[] = []
    for (let frame = 0; frame < 720; frame += 1) {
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
        world,
        1 / 60,
      )
      maximumHorizontalSpeed = Math.max(
        maximumHorizontalSpeed,
        Math.hypot(fixture.state.velocity.x, fixture.state.velocity.z),
      )
      if (frame >= 690) finalPositions.push(fixture.object.position.clone())
    }

    expect(maximumHorizontalSpeed).toBeLessThanOrEqual(createProps().walkSpeed + 0.05)
    expect(fixture.state.lastCollisionHits.length).toBeGreaterThan(0)
    for (let index = 1; index < finalPositions.length; index += 1) {
      const delta = finalPositions[index]!.clone().sub(finalPositions[index - 1]!)
      expect(delta.length()).toBeLessThan(0.003)
    }
  })

  it('holds the mouth of a gap when a curved convex contact opposes a wall', () => {
    const fixture = createCharacterFixture()
    const convexMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    )
    convexMesh.userData[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = true
    const wallMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    )
    wallMesh.userData['convexCapsuleCollisionProxy'] = {
      halfExtents: [1, 1, 0.1],
    }
    const originalResolve = fixture.collisionWorld.resolveCapsule.bind(fixture.collisionWorld)
    let contactPass = 0
    fixture.collisionWorld.resolveCapsule = (object, capsule) => {
      if (object.position.x <= 0.05) return originalResolve(object, capsule)
      contactPass += 1
      // The two obstacles do not have to be reported by the same BVH query.
      // Alternate them as successive correction passes would in the scene.
      if (contactPass % 2 === 1) {
        return [{
          normal: new THREE.Vector3(0.8, 0, 0.6),
          depth: 0.02,
          mesh: convexMesh,
        }]
      }
      return [{
        normal: new THREE.Vector3(-0.357, 0, -0.934).normalize(),
        depth: 0.01,
        mesh: wallMesh,
      }]
    }
    fixture.object.position.set(0, 0.85, 0)
    fixture.object.updateMatrixWorld(true)
    fixture.camera.position.set(-5, 0.85, 0)
    fixture.camera.lookAt(5, 0.85, 0)
    fixture.camera.updateMatrixWorld(true)

    const settledPositions: THREE.Vector3[] = []
    for (let frame = 0; frame < 20; frame += 1) {
      const passesBeforeUpdate = contactPass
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
      if (contactPass > passesBeforeUpdate) {
        expect(contactPass - passesBeforeUpdate).toBeLessThanOrEqual(2)
      }
      if (frame >= 4) settledPositions.push(fixture.object.position.clone())
    }

    expect(fixture.object.position.x).toBeLessThan(0.08)
    for (const position of settledPositions) {
      expect(position.distanceTo(settledPositions[0]!)).toBeLessThan(1e-6)
    }
    expect(Math.hypot(fixture.state.velocity.x, fixture.state.velocity.z)).toBeLessThan(1e-6)
  })

  it('stops querying a single wall when repeated corrections make no progress', () => {
    const fixture = createCharacterFixture()
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    )
    wall.userData[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = true
    let collisionQueries = 0
    fixture.collisionWorld.resolveCapsule = () => {
      collisionQueries += 1
      return [{
        normal: new THREE.Vector3(-1, 0, 0),
        depth: 0.001,
        mesh: wall,
      }]
    }
    fixture.camera.position.set(-5, 0.85, 0)
    fixture.camera.lookAt(5, 0.85, 0)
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

    expect(collisionQueries).toBe(2)
  })

  it('keeps refining converging contacts up to the per-frame budget', () => {
    const fixture = createCharacterFixture()
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    )
    wall.userData[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = true
    const depths = [0.01, 0.008, 0.006, 0.004, 0.002, 0]
    let collisionQueries = 0
    fixture.collisionWorld.resolveCapsule = () => {
      const depth = depths[Math.min(collisionQueries, depths.length - 1)]!
      collisionQueries += 1
      return depth > 0
        ? [{
            normal: new THREE.Vector3(-1, 0, 0),
            depth,
            mesh: wall,
          }]
        : []
    }
    fixture.camera.position.set(-5, 0.85, 0)
    fixture.camera.lookAt(5, 0.85, 0)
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

    expect(collisionQueries).toBe(2)
  })

  it('stops querying when the only contact is the selected walkable support', () => {
    const fixture = createCharacterFixture()
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    )
    fixture.collisionWorld.probeGround = (origin): GroundProbe => ({
      point: new THREE.Vector3(origin.x, 0, origin.z),
      normal: new THREE.Vector3(0, 1, 0),
      distance: origin.y,
      object: ground,
    })
    let collisionQueries = 0
    fixture.collisionWorld.resolveCapsule = () => {
      collisionQueries += 1
      return [{
        normal: new THREE.Vector3(0, 1, 0),
        depth: 0.02,
        mesh: ground,
      }]
    }
    fixture.camera.position.set(-5, 0.85, 0)
    fixture.camera.lookAt(5, 0.85, 0)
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

    expect(collisionQueries).toBe(1)
  })

  it('does not re-query after a numerically zero wall penetration', () => {
    const fixture = createCharacterFixture()
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    )
    wall.userData[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = true
    let collisionQueries = 0
    fixture.collisionWorld.resolveCapsule = () => {
      collisionQueries += 1
      return [{
        normal: new THREE.Vector3(-1, 0, 0),
        depth: 1e-8,
        mesh: wall,
      }]
    }
    fixture.camera.position.set(-5, 0.85, 0)
    fixture.camera.lookAt(5, 0.85, 0)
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

    expect(collisionQueries).toBe(1)
    expect(Math.abs(fixture.state.velocity.x)).toBeLessThan(1e-8)
  })
})
