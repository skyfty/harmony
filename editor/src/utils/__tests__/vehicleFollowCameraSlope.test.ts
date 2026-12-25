import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  applyCameraPoseTransition,
  beginCameraPoseTransition,
  createBackFollowCameraTuning,
  createCameraFollowState,
  createCameraPoseTransitionState,
  computeFollowPlacement,
  DEFAULT_VEHICLE_FOLLOW_COMFORT_FREQUENCY_HZ,
  FollowCameraController,
  getApproxDimensions,
  resolveGroundAlignedFollowForward,
  VehicleFollowCameraRig,
} from '@schema/followCameraController'
import {
  VehicleDriveController,
  type VehicleDriveControllerBindings,
  type VehicleDriveControllerDeps,
} from '@schema/VehicleDriveController'
import { resolveVehicleAxisVector } from '@schema/vehicleAxes'

const CAMERA_FOLLOW_DISTANCE = 6
const CAMERA_FOLLOW_HEIGHT = 4
const MAX_FOLLOW_PITCH = THREE.MathUtils.degToRad(45)
const MANUAL_CAMERA_MAX_PITCH = THREE.MathUtils.degToRad(15)

type VehicleCameraFixture = {
  controller: VehicleDriveController
  bindings: VehicleDriveControllerBindings
  camera: THREE.PerspectiveCamera
  cameraFollowState: ReturnType<typeof createCameraFollowState>
  vehicleObject: THREE.Group
  axisForward: THREE.Vector3
}

function createVehicleCameraFixture(): VehicleCameraFixture {
  const vehicleObject = new THREE.Group()
  vehicleObject.position.set(12, 20, -8)
  const model = new THREE.Group()
  model.rotation.y = Math.PI / 2
  model.add(new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 1.4, 4.2),
    new THREE.MeshBasicMaterial(),
  ))
  vehicleObject.add(model)
  vehicleObject.updateMatrixWorld(true)

  const cameraFollowState = createCameraFollowState()
  const camera = new THREE.PerspectiveCamera()
  const nodeObjectMap = new Map<string, THREE.Object3D>([['vehicle', vehicleObject]])
  const axisForward = new THREE.Vector3(1, 0, 0)
  const vehicleInstances = new Map([
    ['vehicle', {
      nodeId: 'vehicle',
      vehicle: { chassisBody: null },
      wheelCount: 4,
      steerableWheelIndices: [0, 1],
      axisRight: new THREE.Vector3(0, 0, 1),
      axisUp: new THREE.Vector3(0, 1, 0),
      axisForward,
      axisRightIndex: 2 as const,
      axisUpIndex: 1 as const,
      axisForwardIndex: 0 as const,
    }],
  ])
  const vehicleNode = {
    id: 'vehicle',
    components: {
      vehicle: {
        props: {
          cameraFollowDistance: CAMERA_FOLLOW_DISTANCE,
          cameraFollowHeight: CAMERA_FOLLOW_HEIGHT,
        },
      },
    },
  }

  const deps = {
    vehicleInstances,
    rigidbodyInstances: new Map(),
    nodeObjectMap,
    resolveNodeById: (nodeId: string) => nodeId === 'vehicle' ? vehicleNode : null,
    resolveRigidbodyComponent: () => null,
    resolveVehicleComponent: (node: typeof vehicleNode | null) => node?.components?.vehicle ?? null,
    isPhysicsEnabled: () => false,
    ensureVehicleBindingForNode: () => undefined,
    normalizeNodeId: (nodeId: string | null | undefined) => nodeId ?? null,
    followCameraDistanceScale: () => 1,
    followCameraTuning: () => createBackFollowCameraTuning(),
  } as unknown as VehicleDriveControllerDeps

  const bindings = {
    state: {
      active: true,
      nodeId: 'vehicle',
      token: null,
      vehicle: null,
      steerableWheelIndices: [0, 1],
      wheelCount: 4,
      seatNodeId: null,
      sourceEvent: null,
    },
    inputFlags: {
      forward: false,
      backward: false,
      left: false,
      right: false,
      brake: false,
    },
    input: {
      throttle: 0,
      steering: 0,
      brake: 0,
    },
    uiOverride: { value: 'auto' },
    promptBusy: { value: false },
    exitBusy: { value: false },
    cameraRestoreState: {
      hasSnapshot: false,
      position: new THREE.Vector3(),
      target: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      up: new THREE.Vector3(0, 1, 0),
      isCameraCaged: false,
    },
    cameraFollowState,
    steeringKeyboardValue: { value: 0 },
  } as unknown as VehicleDriveControllerBindings

  return {
    controller: new VehicleDriveController(deps, bindings),
    bindings,
    camera,
    cameraFollowState,
    vehicleObject,
    axisForward,
  }
}

function setVehicleRotation(
  fixture: VehicleCameraFixture,
  pitchDegrees: number,
  yawDegrees = 0,
  rollDegrees = 0,
): void {
  fixture.vehicleObject.rotation.set(
    THREE.MathUtils.degToRad(rollDegrees),
    THREE.MathUtils.degToRad(yawDegrees),
    THREE.MathUtils.degToRad(pitchDegrees),
    'YXZ',
  )
  fixture.vehicleObject.updateMatrixWorld(true)
}

function resolveExpectedCameraBasis(
  vehicleObject: THREE.Object3D,
  axisForward: THREE.Vector3,
): {
  forward: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
} {
  const forward = axisForward.clone()
    .applyQuaternion(vehicleObject.getWorldQuaternion(new THREE.Quaternion()))
    .normalize()
  const horizontalLength = Math.hypot(forward.x, forward.z)
  const pitch = THREE.MathUtils.clamp(
    Math.atan2(forward.y, Math.max(1e-12, horizontalLength)),
    -MANUAL_CAMERA_MAX_PITCH,
    MANUAL_CAMERA_MAX_PITCH,
  )
  if (horizontalLength >= 1e-5) {
    forward.x *= Math.cos(pitch) / horizontalLength
    forward.z *= Math.cos(pitch) / horizontalLength
    forward.y = Math.sin(pitch)
    forward.normalize()
  }
  const right = new THREE.Vector3(0, 1, 0).cross(forward).normalize()
  const up = forward.clone().cross(right).normalize()
  return { forward, right, up }
}

function updateCamera(fixture: VehicleCameraFixture): void {
  fixture.cameraFollowState.initialized = false
  expect(fixture.controller.updateCamera(
    0,
    { camera: fixture.camera },
    { immediate: true },
  )).toBe(true)
}

function expectStableVehicleCameraComposition(
  fixture: VehicleCameraFixture,
  pitchDegrees: number,
  yawDegrees = 0,
  rollDegrees = 0,
): void {
  setVehicleRotation(fixture, pitchDegrees, yawDegrees, rollDegrees)
  updateCamera(fixture)

  const { forward, right, up } = resolveExpectedCameraBasis(
    fixture.vehicleObject,
    fixture.axisForward,
  )
  const anchor = fixture.vehicleObject.getWorldPosition(new THREE.Vector3())
  const offset = fixture.camera.position.clone().sub(anchor)
  const cameraRight = new THREE.Vector3().setFromMatrixColumn(fixture.camera.matrixWorld, 0)

  expect(offset.dot(forward)).toBeCloseTo(-CAMERA_FOLLOW_DISTANCE, 4)
  expect(offset.dot(up)).toBeCloseTo(CAMERA_FOLLOW_HEIGHT, 4)
  expect(offset.dot(right)).toBeCloseTo(0, 4)
  expect(fixture.camera.up.distanceTo(up)).toBeLessThan(1e-5)
  expect(Math.abs(cameraRight.y)).toBeLessThan(1e-5)
}

describe('vehicle follow camera slope alignment', () => {
  it('enters manual drive without a rigidbody or physics vehicle binding', () => {
    const vehicleObject = new THREE.Object3D()
    vehicleObject.position.set(42, 12, -8)
    const chassisBody = {
      position: new THREE.Vector3(42, 12, -8),
      quaternion: new THREE.Quaternion(),
    }
    const existingInstance = {
      nodeId: 'vehicle',
      vehicle: { chassisBody },
      wheelCount: 4,
      steerableWheelIndices: [0, 1],
      axisRight: new THREE.Vector3(0, 0, 1),
      axisUp: new THREE.Vector3(0, 1, 0),
      axisForward: new THREE.Vector3(1, 0, 0),
      axisRightIndex: 2 as const,
      axisUpIndex: 1 as const,
      axisForwardIndex: 0 as const,
    }
    const vehicleInstances = new Map<string, typeof existingInstance>([
      ['vehicle', existingInstance],
    ])
    const rigidbodyInstances = new Map<string, {
      body: typeof chassisBody
      object: THREE.Object3D
    }>([
      ['vehicle', { body: chassisBody, object: vehicleObject }],
    ])
    let ensureCalls = 0
    const deps = {
      vehicleInstances,
      rigidbodyInstances,
      nodeObjectMap: new Map<string, THREE.Object3D>([['vehicle', vehicleObject]]),
      resolveNodeById: (nodeId: string) => nodeId === 'vehicle'
        ? { id: 'vehicle' }
        : null,
      resolveVehicleComponent: () => ({ props: {} }),
      resolveRigidbodyComponent: () => ({ props: {} }),
      isPhysicsEnabled: () => true,
      ensureVehicleBindingForNode: () => {
        ensureCalls += 1
      },
      normalizeNodeId: (nodeId: string | null | undefined) => nodeId ?? null,
    } as unknown as VehicleDriveControllerDeps
    const bindings = {
      state: {},
      inputFlags: {},
      input: {},
      uiOverride: { value: 'auto' },
      promptBusy: { value: false },
      exitBusy: { value: false },
      cameraRestoreState: {},
      cameraFollowState: createCameraFollowState(),
      steeringKeyboardValue: { value: 0 },
    } as unknown as VehicleDriveControllerBindings
    const controller = new VehicleDriveController(deps, bindings)

    const readiness = controller.prepareTarget('vehicle')
    expect(readiness.success).toBe(true)
    expect(ensureCalls).toBe(0)
    expect(vehicleInstances.get('vehicle')).toBe(existingInstance)

    vehicleInstances.delete('vehicle')
    rigidbodyInstances.clear()
    expect('mode' in controller.prepareTarget('vehicle')).toBe(true)
    expect(ensureCalls).toBe(0)
  })

  it('parks an active manual vehicle without leaving manual drive mode', () => {
    const fixture = createVehicleCameraFixture()
    fixture.bindings.input.throttle = 0.8
    fixture.bindings.input.steering = -0.4
    fixture.bindings.input.brake = 0
    fixture.bindings.inputFlags.forward = true

    expect(fixture.controller.parkAtCurrentPose()).toBe(true)
    expect(fixture.bindings.state.active).toBe(true)
    expect(fixture.bindings.state.nodeId).toBe('vehicle')
    expect(fixture.bindings.input.throttle).toBe(0)
    expect(fixture.bindings.input.steering).toBe(0)
    expect(fixture.bindings.input.brake).toBe(0)
    expect(fixture.bindings.inputFlags.forward).toBe(false)
    const parkedPosition = fixture.vehicleObject.position.clone()
    fixture.controller.applyForces(1)
    expect(fixture.vehicleObject.position.distanceTo(parkedPosition)).toBe(0)

    fixture.bindings.input.throttle = 0.5
    fixture.bindings.inputFlags.forward = true
    fixture.controller.applyForces(1)
    expect(fixture.vehicleObject.position.distanceTo(parkedPosition)).toBeGreaterThan(0)

    expect(fixture.controller.parkAtCurrentPose()).toBe(true)
    const reverseStart = fixture.vehicleObject.position.clone()
    fixture.bindings.input.steering = 0.35
    fixture.controller.applyForces(1)
    expect(fixture.vehicleObject.position.distanceTo(reverseStart)).toBe(0)

    fixture.bindings.input.throttle = -0.5
    fixture.bindings.inputFlags.backward = true
    fixture.controller.applyForces(1)
    expect(fixture.vehicleObject.position.distanceTo(reverseStart)).toBeGreaterThan(0)
  })

  it('keeps a scene-entry vehicle parked until input is requested', () => {
    const fixture = createVehicleCameraFixture()
    fixture.bindings.input.throttle = 0
    fixture.bindings.input.steering = 0
    fixture.bindings.input.brake = 0

    expect(fixture.controller.parkAtCurrentPose()).toBe(true)
    const parkedPosition = fixture.vehicleObject.position.clone()

    for (let frame = 0; frame < 180; frame += 1) {
      fixture.controller.applyForces(1 / 60)
    }
    expect(fixture.vehicleObject.position.distanceTo(parkedPosition)).toBe(0)

    fixture.bindings.input.throttle = 0.25
    fixture.bindings.inputFlags.forward = true
    fixture.controller.applyForces(1 / 60)
    expect(fixture.vehicleObject.position.distanceTo(parkedPosition)).toBeGreaterThan(0)
  })

  it('keeps vehicle cardinal axes isolated after a world-space transform', () => {
    const worldForward = resolveVehicleAxisVector(0)
      .applyQuaternion(new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        THREE.MathUtils.degToRad(50),
      ))

    expect(worldForward.distanceTo(new THREE.Vector3(
      Math.cos(THREE.MathUtils.degToRad(50)),
      0,
      -Math.sin(THREE.MathUtils.degToRad(50)),
    ))).toBeLessThan(1e-6)
    expect(resolveVehicleAxisVector(0).toArray()).toEqual([1, 0, 0])
    expect(resolveVehicleAxisVector(1).toArray()).toEqual([0, 1, 0])
    expect(resolveVehicleAxisVector(2).toArray()).toEqual([0, 0, 1])
  })

  it('keeps the Car00 model axis aligned with the vehicle forward axis', () => {
    const fixture = createVehicleCameraFixture()
    const model = fixture.vehicleObject.children[0]!
    const vehicleQuaternion = fixture.vehicleObject.getWorldQuaternion(new THREE.Quaternion())
    const modelQuaternion = model.getWorldQuaternion(new THREE.Quaternion())
    const vehicleForward = fixture.axisForward.clone().applyQuaternion(vehicleQuaternion)
    const modelForward = new THREE.Vector3(0, 0, 1).applyQuaternion(modelQuaternion)

    expect(vehicleForward.dot(modelForward)).toBeCloseTo(1, 5)
  })

  it('keeps the same vehicle-relative composition on flat, uphill, and downhill roads', () => {
    const fixture = createVehicleCameraFixture()

    expectStableVehicleCameraComposition(fixture, 0)
    expectStableVehicleCameraComposition(fixture, 15)
    expectStableVehicleCameraComposition(fixture, -15)
  })

  it('follows pitch without transferring vehicle roll into the horizon', () => {
    const fixture = createVehicleCameraFixture()

    expectStableVehicleCameraComposition(fixture, 12, 37, 20)
  })

  it('smoothly returns the camera basis to level after leaving a slope', () => {
    const fixture = createVehicleCameraFixture()
    setVehicleRotation(fixture, 15)
    updateCamera(fixture)
    setVehicleRotation(fixture, 0)

    for (let frame = 0; frame < 120; frame += 1) {
      expect(fixture.controller.updateCamera(
        1 / 60,
        { camera: fixture.camera },
      )).toBe(true)
    }

    expect(fixture.camera.up.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(5e-3)
  })

  it('clamps extreme pitch and keeps finite camera values near vertical', () => {
    const fixture = createVehicleCameraFixture()

    expectStableVehicleCameraComposition(fixture, 89)
    expect(Number.isFinite(fixture.camera.position.x)).toBe(true)
    expect(Number.isFinite(fixture.camera.position.y)).toBe(true)
    expect(Number.isFinite(fixture.camera.position.z)).toBe(true)
    expect(Number.isFinite(fixture.camera.up.x)).toBe(true)
    expect(Number.isFinite(fixture.camera.up.y)).toBe(true)
    expect(Number.isFinite(fixture.camera.up.z)).toBe(true)
    expect(fixture.cameraFollowState.heading.y).toBeCloseTo(Math.sin(MANUAL_CAMERA_MAX_PITCH), 4)
  })

  it('filters high frequency vehicle height jitter out of the camera anchor', () => {
    const fixture = createVehicleCameraFixture()
    updateCamera(fixture)
    const cameraHeightSamples: number[] = []
    for (let frame = 0; frame < 90; frame += 1) {
      fixture.vehicleObject.position.y = 20 + (frame % 2 === 0 ? -0.06 : 0.06)
      fixture.vehicleObject.updateMatrixWorld(true)
      fixture.controller.updateCamera(1 / 60, { camera: fixture.camera })
      if (frame >= 30) {
        cameraHeightSamples.push(fixture.camera.position.y)
      }
    }
    const cameraRange = Math.max(...cameraHeightSamples) - Math.min(...cameraHeightSamples)
    expect(cameraRange).toBeLessThan(0.12 * 0.35)
  })
})

describe('follow camera forward pitch option', () => {
  function runFollowCamera(followForwardPitch: boolean): {
    camera: THREE.PerspectiveCamera
    heading: THREE.Vector3
  } {
    const controller = new FollowCameraController()
    const follow = createCameraFollowState()
    const camera = new THREE.PerspectiveCamera()
    const anchor = new THREE.Vector3(3, 5, 7)

    expect(controller.update({
      follow,
      placement: {
        distance: 6,
        heightOffset: 4,
        targetLift: 0.5,
        targetForward: 3,
      },
      anchorWorld: anchor,
      desiredForwardWorld: new THREE.Vector3(0, Math.sin(MAX_FOLLOW_PITCH), -Math.cos(MAX_FOLLOW_PITCH)),
      deltaSeconds: 0,
      ctx: { camera },
      immediate: true,
      followForwardPitch,
    })).toBe(true)

    return {
      camera,
      heading: follow.heading.clone(),
    }
  }

  it('preserves the existing level-heading behavior by default', () => {
    const result = runFollowCamera(false)

    expect(result.heading.y).toBe(0)
    expect(result.camera.up.y).toBeCloseTo(1, 5)
  })

  it('uses the pitched basis when explicitly enabled', () => {
    const result = runFollowCamera(true)

    expect(result.heading.y).toBeCloseTo(Math.sin(MAX_FOLLOW_PITCH), 5)
    expect(result.camera.up.y).toBeCloseTo(Math.cos(MAX_FOLLOW_PITCH), 5)
    expect(result.camera.up.z).toBeGreaterThan(0)
  })

  it('uses the manual pitched basis for the shared vehicle follow rig', () => {
    const rig = new VehicleFollowCameraRig()
    const camera = new THREE.PerspectiveCamera()
    const anchor = new THREE.Vector3(2, 5, -3)
    const pitch = THREE.MathUtils.degToRad(15)
    const forward = new THREE.Vector3(0, Math.sin(pitch), -Math.cos(pitch))

    expect(rig.update({
      placement: {
        distance: 6,
        heightOffset: 4,
        targetLift: 0.5,
        targetForward: 3,
      },
      anchorWorld: anchor,
      vehicleForwardWorld: forward,
      steeringInput: 0,
      deltaSeconds: 0,
      ctx: { camera },
      tuning: createBackFollowCameraTuning(),
      immediate: true,
    })).toBe(true)

    expect(rig.follow.heading.y).toBeCloseTo(Math.sin(pitch), 5)
    expect(camera.up.y).toBeCloseTo(Math.cos(pitch), 5)
    expect(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).y).toBeCloseTo(0, 5)
    const initialCameraY = camera.position.y

    expect(rig.update({
      placement: {
        distance: 6,
        heightOffset: 4,
        targetLift: 0.5,
        targetForward: 3,
      },
      anchorWorld: anchor.clone().setY(8),
      vehicleForwardWorld: forward,
      steeringInput: 0,
      deltaSeconds: 1 / 60,
      ctx: { camera },
      tuning: createBackFollowCameraTuning(),
    })).toBe(true)
    expect(camera.position.y).toBeCloseTo(initialCameraY + 3, 5)
  })
})

describe('shared vehicle follow camera trajectory', () => {
  it('keeps auto-tour on its legacy trajectory while manual driving uses the comfort filter', () => {
    const fixture = createVehicleCameraFixture()
    const autoCamera = new THREE.PerspectiveCamera()
    const autoRig = new VehicleFollowCameraRig()
    const tuning = createBackFollowCameraTuning()
    const localOffset = new THREE.Vector3(0, CAMERA_FOLLOW_HEIGHT, -CAMERA_FOLLOW_DISTANCE)
    fixture.bindings.input.steering = 0.35
    fixture.vehicleObject.position.set(12, 20, -8)
    setVehicleRotation(fixture, 9, 20, 12)
    const placement = computeFollowPlacement(getApproxDimensions(fixture.vehicleObject))
    let distanceTravelled = 0

    for (let frame = 0; frame < 36; frame += 1) {
      if (frame > 0) {
        const step = frame < 12
          ? 0.025 + frame * 0.006
          : frame < 24
            ? 0.11
            : Math.max(0.012, 0.11 - (frame - 24) * 0.014)
        distanceTravelled += step
        fixture.vehicleObject.position.set(
          12 + distanceTravelled,
          20,
          -8 + distanceTravelled * 0.25,
        )
        setVehicleRotation(fixture, 9, 20 + frame * 0.8, 12)
      }
      const anchor = new THREE.Box3()
        .setFromObject(fixture.vehicleObject)
        .getCenter(new THREE.Vector3())
      const forward = fixture.axisForward.clone().applyQuaternion(
        fixture.vehicleObject.getWorldQuaternion(new THREE.Quaternion()),
      ).normalize()
      const immediate = frame === 0

      expect(fixture.controller.updateCamera(
        1 / 60,
        { camera: fixture.camera },
        { immediate },
      )).toBe(true)
      expect(autoRig.update({
        placement,
        anchorWorld: anchor,
        vehicleForwardWorld: forward,
        steeringInput: fixture.bindings.input.steering,
        deltaSeconds: 1 / 60,
        ctx: { camera: autoCamera },
        immediate,
        localOffsetOverride: localOffset,
        distanceScale: 1,
        tuning,
      })).toBe(true)

      expect(Number.isFinite(fixture.camera.position.x)).toBe(true)
      expect(Number.isFinite(autoCamera.position.x)).toBe(true)
    }
    expect(autoCamera.position.distanceTo(fixture.camera.position)).toBeGreaterThan(0.01)
    expect(autoRig.follow.currentTarget.distanceTo(
      fixture.cameraFollowState.currentTarget,
    )).toBeGreaterThan(0.01)
  })

  it('damps camera position and look target when auto tours lock controls', () => {
    const rig = new VehicleFollowCameraRig()
    const camera = new THREE.PerspectiveCamera()
    const anchor = new THREE.Vector3(0, 0, 0)
    const placement = {
      distance: CAMERA_FOLLOW_DISTANCE,
      heightOffset: CAMERA_FOLLOW_HEIGHT,
      targetLift: 0.5,
      targetForward: 3,
    }
    const localOffset = new THREE.Vector3(0, CAMERA_FOLLOW_HEIGHT, -CAMERA_FOLLOW_DISTANCE)
    const tuning = createBackFollowCameraTuning({
      positionLerpSpeed: 12,
      targetLerpSpeed: 4.8,
    })

    expect(rig.update({
      placement,
      anchorWorld: anchor,
      vehicleForwardWorld: new THREE.Vector3(0, 0, -1),
      steeringInput: 0,
      deltaSeconds: 0,
      ctx: { camera },
      localOffsetOverride: localOffset,
      tuning,
      smoothTargetForProgrammaticFollow: true,
      immediate: true,
    })).toBe(true)
    const initialPosition = camera.position.clone()
    const initialTarget = rig.follow.currentTarget.clone()

    expect(rig.update({
      placement,
      anchorWorld: anchor.clone().setY(2),
      vehicleForwardWorld: new THREE.Vector3(0, 0, -1),
      steeringInput: 0,
      deltaSeconds: 1 / 60,
      ctx: { camera },
      localOffsetOverride: localOffset,
      tuning,
      smoothTargetForProgrammaticFollow: true,
    })).toBe(true)

    expect(camera.position.y - initialPosition.y).toBeGreaterThan(0)
    expect(camera.position.y - initialPosition.y).toBeLessThan(2)
    expect(rig.follow.currentTarget.y - initialTarget.y).toBeGreaterThan(0)
    expect(rig.follow.currentTarget.y - initialTarget.y).toBeLessThan(2.5)
  })

  it('suppresses input-driven steering look without changing the camera rig algorithm', () => {
    const run = (steeringLookScale: number): THREE.PerspectiveCamera => {
      const rig = new VehicleFollowCameraRig()
      const camera = new THREE.PerspectiveCamera()
      const anchor = new THREE.Vector3(0, 10, 0)
      for (let frame = 0; frame < 24; frame += 1) {
        rig.update({
          placement: computeFollowPlacement({ width: 2.4, height: 1.4, length: 4.2 }),
          anchorWorld: anchor,
          vehicleForwardWorld: new THREE.Vector3(0, 0, 1),
          steeringInput: 1,
          velocityWorld: new THREE.Vector3(0, 0, 8),
          deltaSeconds: 1 / 60,
          ctx: { camera },
          immediate: frame === 0,
          tuning: createBackFollowCameraTuning(),
          steeringLookScale,
        })
      }
      return camera
    }
    const full = run(1)
    const comfortable = run(0.35)
    expect(Math.abs(comfortable.position.x)).toBeLessThan(Math.abs(full.position.x) * 0.6)
  })

  it('eases a camera-owner handoff from the captured pose to the new follow pose', () => {
    const transition = createCameraPoseTransitionState(0.28)
    const camera = new THREE.PerspectiveCamera()
    const startPosition = new THREE.Vector3(3, 8, 12)
    const startTarget = new THREE.Vector3(3, 2, 2)
    const endPosition = new THREE.Vector3(5, 7, 10)
    const endTarget = new THREE.Vector3(5, 2, 0)
    const controls = { target: new THREE.Vector3() }

    camera.position.copy(startPosition)
    camera.lookAt(startTarget)
    beginCameraPoseTransition(transition, startPosition, startTarget)

    camera.position.copy(endPosition)
    camera.lookAt(endTarget)
    expect(applyCameraPoseTransition(
      transition,
      camera,
      endTarget,
      1 / 60,
      controls,
    )).toBe(true)
    expect(camera.position.distanceTo(startPosition)).toBeLessThan(0.25)

    for (let frame = 1; frame < 17; frame += 1) {
      camera.position.copy(endPosition)
      camera.lookAt(endTarget)
      applyCameraPoseTransition(transition, camera, endTarget, 1 / 60, controls)
    }

    expect(transition.active).toBe(false)
    expect(camera.position.distanceTo(endPosition)).toBeLessThan(1e-6)
    expect(controls.target.distanceTo(endTarget)).toBeLessThan(1e-6)
  })
})

describe('vehicle follow camera grade trend comfort', () => {
  const placement = computeFollowPlacement({ width: 2.4, height: 1.4, length: 4.2 })
  const localOffset = new THREE.Vector3(0, CAMERA_FOLLOW_HEIGHT, -CAMERA_FOLLOW_DISTANCE)
  const comfortPolicy = {
    enabled: true,
    naturalFrequencyHz: DEFAULT_VEHICLE_FOLLOW_COMFORT_FREQUENCY_HZ,
  }

  function updateRig(
    rig: VehicleFollowCameraRig,
    camera: THREE.PerspectiveCamera,
    anchorWorld: THREE.Vector3,
    vehicleForwardWorld: THREE.Vector3,
    deltaSeconds: number,
    immediate = false,
    comfort = false,
  ): void {
    expect(rig.update({
      placement,
      anchorWorld,
      vehicleForwardWorld,
      steeringInput: 0,
      deltaSeconds,
      ctx: { camera },
      immediate,
      localOffsetOverride: localOffset,
      distanceScale: 1,
      tuning: createBackFollowCameraTuning(),
      ...(comfort ? { comfortPolicy } : {}),
    })).toBe(true)
  }

  it('keeps the pitch linked to the vehicle while tracking a sustained grade without steady lag', () => {
    const rig = new VehicleFollowCameraRig()
    const camera = new THREE.PerspectiveCamera()
    const speed = 5
    const grade = 0.1
    const slope = Math.atan(grade)
    const forward = new THREE.Vector3(Math.cos(slope), Math.sin(slope), 0)
    updateRig(
      rig,
      camera,
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(1, 0, 0),
      0,
      true,
      true,
    )
    const initialCameraPitch = Math.asin(camera.getWorldDirection(new THREE.Vector3()).y)

    let time = 0
    for (let frame = 0; frame < 600; frame += 1) {
      time += 1 / 60
      updateRig(
        rig,
        camera,
        new THREE.Vector3(speed * time, speed * time * grade, 0),
        forward,
        1 / 60,
        false,
        true,
      )
    }

    const rawAltitude = speed * time * grade
    expect(rig.comfortState.enabled).toBe(true)
    expect(rig.comfortState.initialized).toBe(true)
    expect(Math.abs(rig.comfortState.anchorWorld.y - rawAltitude)).toBeLessThan(0.04)
    expect(rig.comfortState.verticalRateMps).toBeCloseTo(speed * grade, 2)
    expect(rig.comfortState.pitchRadians).toBeCloseTo(slope, 3)
    const cameraForward = camera.getWorldDirection(new THREE.Vector3())
    expect(THREE.MathUtils.radToDeg(Math.abs(Math.asin(cameraForward.y)))).toBeGreaterThan(1)
    const cameraOffset = camera.position.clone().sub(rig.comfortState.anchorWorld)
    const pitchedUp = new THREE.Vector3(-Math.sin(slope), Math.cos(slope), 0)
    expect(cameraOffset.dot(forward)).toBeCloseTo(-CAMERA_FOLLOW_DISTANCE, 1)
    expect(cameraOffset.dot(pitchedUp)).toBeCloseTo(CAMERA_FOLLOW_HEIGHT, 1)
    expect(Math.asin(cameraForward.y)).toBeGreaterThan(initialCameraPitch + THREE.MathUtils.degToRad(1))
    expect(rig.comfortState.altitudeSnapCount).toBe(1)
    expect(rig.comfortState.pitchSnapCount).toBe(1)
  })

  it('absorbs continuous road undulation without changing vertical bob into camera motion', () => {
    const run = (comfort: boolean): {
      heightRange: number
      pitchRange: number
      altitudeSnapCount: number
      pitchSnapCount: number
    } => {
      const rig = new VehicleFollowCameraRig()
      const camera = new THREE.PerspectiveCamera()
      const delta = 1 / 120
      updateRig(
        rig,
        camera,
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(1, 0, 0),
        0,
        true,
        comfort,
      )
      const heights: number[] = []
      const pitches: number[] = []
      for (let frame = 1; frame <= 1800; frame += 1) {
        const time = frame * delta
        const phase = Math.PI * 2 * time
        const vertical = 0.5 * Math.sin(phase)
        const pitch = THREE.MathUtils.degToRad(5) * Math.sin(phase)
        updateRig(
          rig,
          camera,
          new THREE.Vector3(time * 5, vertical, 0),
          new THREE.Vector3(Math.cos(pitch), Math.sin(pitch), 0),
          delta,
          false,
          comfort,
        )
        if (time >= 5) {
          heights.push(camera.position.y)
          pitches.push(Math.asin(camera.getWorldDirection(new THREE.Vector3()).y))
        }
      }
      return {
        heightRange: Math.max(...heights) - Math.min(...heights),
        pitchRange: Math.max(...pitches) - Math.min(...pitches),
        altitudeSnapCount: rig.comfortState.altitudeSnapCount,
        pitchSnapCount: rig.comfortState.pitchSnapCount,
      }
    }

    const legacy = run(false)
    const comfortable = run(true)
    expect(comfortable.heightRange).toBeLessThan(legacy.heightRange * 0.3)
    expect(comfortable.pitchRange).toBeLessThan(legacy.pitchRange * 0.3)
    expect(comfortable.altitudeSnapCount).toBe(1)
    expect(comfortable.pitchSnapCount).toBe(1)
  })

  it('snaps the comfortable pose on teleport instead of interpolating across the world', () => {
    const rig = new VehicleFollowCameraRig()
    const camera = new THREE.PerspectiveCamera()
    updateRig(
      rig,
      camera,
      new THREE.Vector3(4, 10, 8),
      new THREE.Vector3(1, 0, 0),
      0,
      true,
      true,
    )
    const altitudeSnaps = rig.comfortState.altitudeSnapCount
    updateRig(
      rig,
      camera,
      new THREE.Vector3(104, 110, 8),
      new THREE.Vector3(Math.cos(0.3), Math.sin(0.3), 0),
      1 / 60,
      false,
      true,
    )

    expect(rig.comfortState.anchorWorld.y).toBeCloseTo(110, 6)
    expect(rig.comfortState.pitchRadians).toBeCloseTo(0.3, 6)
    expect(rig.comfortState.altitudeSnapCount).toBe(altitudeSnaps + 1)
  })
})

describe('ground-aligned character follow forward', () => {
  it('projects the character heading onto an uphill or downhill surface', () => {
    const slopeRadians = THREE.MathUtils.degToRad(15)
    const groundNormal = new THREE.Vector3(0, Math.cos(slopeRadians), Math.sin(slopeRadians))
    const previousHeading = new THREE.Vector3(0, 0, -1)

    const uphill = resolveGroundAlignedFollowForward(
      new THREE.Vector3(0, 0, -1),
      groundNormal,
      previousHeading,
      new THREE.Vector3(),
    )
    const downhill = resolveGroundAlignedFollowForward(
      new THREE.Vector3(0, 0, 1),
      groundNormal,
      previousHeading,
      new THREE.Vector3(),
    )

    expect(uphill.y).toBeCloseTo(Math.sin(slopeRadians), 5)
    expect(uphill.z).toBeCloseTo(-Math.cos(slopeRadians), 5)
    expect(downhill.y).toBeCloseTo(-Math.sin(slopeRadians), 5)
    expect(downhill.z).toBeCloseTo(Math.cos(slopeRadians), 5)
  })

  it('keeps flat movement level and ignores cross-slope roll', () => {
    const level = resolveGroundAlignedFollowForward(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(),
    )
    const crossSlope = resolveGroundAlignedFollowForward(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(Math.sin(THREE.MathUtils.degToRad(20)), Math.cos(THREE.MathUtils.degToRad(20)), 0),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(),
    )

    expect(level.distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-5)
    expect(crossSlope.y).toBeCloseTo(0, 5)
    expect(crossSlope.z).toBeCloseTo(-1, 5)
  })

  it('clamps steep ground pitch and rejects invalid normals', () => {
    const steepSlopeRadians = THREE.MathUtils.degToRad(60)
    const steep = resolveGroundAlignedFollowForward(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, Math.cos(steepSlopeRadians), Math.sin(steepSlopeRadians)),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(),
    )
    const invalid = resolveGroundAlignedFollowForward(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(Number.NaN, 1, 0),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(),
    )

    expect(steep.y).toBeCloseTo(Math.sin(MAX_FOLLOW_PITCH), 5)
    expect(invalid.distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-5)
  })
})
