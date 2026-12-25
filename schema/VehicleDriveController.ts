import * as THREE from 'three'
import {
  VehicleFollowCameraRig,
  computeFollowPlacement,
  type CameraFollowContext,
  type CameraFollowPoseConstraint,
  type CameraFollowPlacement,
  type CameraFollowState,
  type CameraFollowTuning,
  type VehicleFollowCameraComfortPolicy,
  resolveBackFollowCameraLocalOffset,
} from './followCameraController'
// Local structural types to avoid tight coupling with component module exports
type SceneNode = any
type SceneNodeComponentState<T> = { props: T } | null | undefined
import type { VehicleComponentProps } from './components'
import {
  clampVehicleComponentProps,
  VEHICLE_MANUAL_DRIVE_SPEED_MULTIPLIER,
} from './components'
import type { BehaviorEventResolution } from './behaviors/runtime'
import type { VehicleSurfaceSample } from './vehicleSurfaceSampler'
import {
  stepKinematicVehicleMotion,
  type KinematicVehicleCollisionRequest,
  type KinematicVehicleCollisionResult,
  type StepKinematicVehicleMotionResult,
  resolveKinematicVehicleFrontWheelSteeringAngle,
  resolveKinematicVehicleSurfaceStepAllowance,
} from './kinematicVehicleMotion'

export type RefLike<T> = { value: T }

export type VehicleDriveControlFlags = {
  forward: boolean
  backward: boolean
  left: boolean
  right: boolean
  brake: boolean
}

export type VehicleDriveInputState = {
  throttle: number
  steering: number
  brake: number
  analogThrottle?: number
  analogSteering?: number
  analogBrake?: number
}

export type VehicleDriveRuntimeState = {
  active: boolean
  nodeId: string | null
  token: string | null
  vehicle: VehicleDriveVehicle | null
  steerableWheelIndices: number[]
  wheelCount: number
  seatNodeId: string | null
  sourceEvent: unknown | null
}

type VehicleDriveTargetReadiness =
  | { success: true; mode: 'transform'; vehicleObject: THREE.Object3D }
  | { success: false; message: string }

export type VehicleDriveVehicle = {
  chassisBody: VehicleDriveChassisBody
  wheelInfos: unknown[]
  applyEngineForce: (force: number, wheelIndex: number) => void
  setSteeringValue: (value: number, wheelIndex: number) => void
  setBrake: (brake: number, wheelIndex: number) => void
}

export type VehicleDriveChassisBody = {
  position: VehicleDriveVec3
  velocity: VehicleDriveVec3
  angularVelocity: VehicleDriveVec3
  quaternion: VehicleDriveQuaternion
  allowSleep?: boolean
  sleepSpeedLimit?: number
  sleepTimeLimit?: number
  sleep?: () => void
  wakeUp?: () => void
  addEventListener?: (type: string, listener: EventListener) => void
  removeEventListener?: (type: string, listener: EventListener) => void
}

export type VehicleDriveVec3 = {
  x: number
  y: number
  z: number
  set: (x: number, y: number, z: number) => VehicleDriveVec3
  lengthSquared: () => number
}

export type VehicleDriveQuaternion = {
  x: number
  y: number
  z: number
  w: number
  set: (x: number, y: number, z: number, w: number) => VehicleDriveQuaternion
}

export type VehicleDriveCameraRestoreState = {
  hasSnapshot: boolean
  position: THREE.Vector3
  target: THREE.Vector3
  quaternion: THREE.Quaternion
  up: THREE.Vector3
  isCameraCaged: boolean
  viewMode?: string | null
  viewTargetId?: string | null
  purposeMode?: string | null
}

export type VehicleDriveCameraFollowState = CameraFollowState

export type VehicleFollowPlacement = CameraFollowPlacement

export type VehicleAxisBasis = { right: THREE.Vector3; up: THREE.Vector3; forward: THREE.Vector3 }

export type VehicleWheelSupportPoint = {
  point: THREE.Vector3
  direction: THREE.Vector3
  axle: THREE.Vector3
  radius: number
  suspensionRestLength: number
  isFrontWheel: boolean
}

export type VehicleInstance = {
  nodeId: string
  vehicle: VehicleDriveVehicle
  wheelCount: number
  steerableWheelIndices: number[]
  wheelBindings?: unknown[]
  wheelSupportPoints?: VehicleWheelSupportPoint[]
  forwardAxis?: THREE.Vector3
  axisRight: THREE.Vector3
  axisUp: THREE.Vector3
  axisForward: THREE.Vector3
  axisRightIndex: 0 | 1 | 2
  axisUpIndex: 0 | 1 | 2
  axisForwardIndex: 0 | 1 | 2
  lastChassisPosition?: THREE.Vector3
  hasChassisPositionSample?: boolean
  initialChassisQuaternion?: THREE.Quaternion
}

export type VehicleDriveCameraOptions = {
  immediate?: boolean
  applyOrbitTween?: boolean
  followControlsDirty?: boolean
  poseConstraint?: CameraFollowPoseConstraint
}

export type VehicleDriveResetPose = {
  position: { x: number; y: number; z: number }
  yawRad: number
}

export type VehicleDriveControllerDeps = {
  vehicleInstances: Map<string, VehicleInstance>
  nodeObjectMap: Map<string, THREE.Object3D>
  resolveNodeById: (id: string) => SceneNode | null | undefined
  resolveVehicleComponent: (node: SceneNode | null | undefined) => SceneNodeComponentState<VehicleComponentProps> | null | undefined
  isPhysicsEnabled?: () => boolean
  ensureVehicleBindingForNode: (nodeId: string) => void
  normalizeNodeId: (id: string | null | undefined) => string | null
  setCameraViewState?: (mode: string, targetId?: string | null) => void
  setCameraCaging?: (enabled: boolean, options?: { force?: boolean }) => void
  withControlsVerticalFreedom?: <T>(controls: any, callback: () => T) => T
  lockControlsPitchToCurrent?: (controls: any, camera: THREE.PerspectiveCamera) => void
  updateOrbitLookTween?: (delta: number) => void
  onToast?: (message: string) => void
  onResolveBehaviorToken?: (token: string, resolution: BehaviorEventResolution) => void
  followCameraDistanceScale?: number | (() => number)

  // Allow host to provide interpolated chassis data (e.g., fixed-step physics interpolation on WeChat).
  resolveChassisWorldPosition?: (nodeId: string, chassisBody: VehicleDriveChassisBody, target: THREE.Vector3) => boolean
  resolveChassisWorldVelocity?: (nodeId: string, chassisBody: VehicleDriveChassisBody, target: THREE.Vector3) => boolean

  // Follow camera fine tuning (optional, typically platform-specific).
  followCameraVelocityLerpSpeed?: number | (() => number)
  followCameraSteeringLookScale?: number | (() => number)
  followCameraTuning?: Partial<CameraFollowTuning> | (() => Partial<CameraFollowTuning>)
  followCameraComfortPolicy?: VehicleFollowCameraComfortPolicy | (() => VehicleFollowCameraComfortPolicy)
  resolveCurrentSpeedMps?: (nodeId: string, chassisBody: VehicleDriveChassisBody | null) => number | null

  resolveSurfaceSample?: (x: number, z: number, preferredHeight?: number | null, facingYaw?: number) => VehicleSurfaceSample | null
  resolveKinematicVehicleCollision?: (
    nodeId: string,
    request: KinematicVehicleCollisionRequest,
  ) => KinematicVehicleCollisionResult
  onVehicleObjectTransformUpdated?: (nodeId: string, object: THREE.Object3D) => void
}

export type VehicleDriveControllerBindings = {
  state: VehicleDriveRuntimeState
  inputFlags: VehicleDriveControlFlags
  input: VehicleDriveInputState
  uiOverride: RefLike<'auto' | 'show' | 'hide'>
  promptBusy: RefLike<boolean>
  exitBusy: RefLike<boolean>
  cameraRestoreState: VehicleDriveCameraRestoreState
  cameraFollowState: VehicleDriveCameraFollowState
  steeringKeyboardValue?: RefLike<number>
}

export type VehicleDriveCameraContext = CameraFollowContext

// Default soft/hard speed caps used when no component-level max is present.
const DEFAULT_VEHICLE_SPEED_SOFT_CAP = 8.5
const DEFAULT_VEHICLE_SPEED_HARD_CAP = 12.5
const VEHICLE_SPEED_GOVERNOR_SOFT_RATIO = 0.96
// 松开油门时的惯性阻尼
const VEHICLE_COASTING_DAMPING = 0.04
// 平滑停车默认阻尼
const VEHICLE_SMOOTH_STOP_DEFAULT_DAMPING = 0.18
// 平滑停车最大阻尼
const VEHICLE_SMOOTH_STOP_MAX_DAMPING = 0.45
// 平滑停车速度阈值
const VEHICLE_SMOOTH_STOP_SPEED_THRESHOLD = 0.14
const VEHICLE_SMOOTH_STOP_SPEED_THRESHOLD_SQ = VEHICLE_SMOOTH_STOP_SPEED_THRESHOLD * VEHICLE_SMOOTH_STOP_SPEED_THRESHOLD
// 平滑停车最终速度
const VEHICLE_SMOOTH_STOP_FINAL_SPEED = 0.05
// 相机世界上方向
const VEHICLE_CAMERA_WORLD_UP = new THREE.Vector3(0, 1, 0)
// 相机高度兜底值
const VEHICLE_CAMERA_FALLBACK_HEIGHT = 1.35
// 相机高度兜底比例
const VEHICLE_CAMERA_FALLBACK_HEIGHT_RATIO = 0.45
// 下车时横向偏移比例
const VEHICLE_EXIT_LATERAL_RATIO = 0.6
// 下车时前向偏移比例
const VEHICLE_EXIT_FORWARD_RATIO = 0.35
// 下车时竖直偏移比例
const VEHICLE_EXIT_VERTICAL_RATIO = 0.25
// 下车时横向最小偏移
const VEHICLE_EXIT_LATERAL_MIN = 1.25
// 下车时前向最小偏移
const VEHICLE_EXIT_FORWARD_MIN = 1.25
// 下车时竖直最小偏移
const VEHICLE_EXIT_VERTICAL_MIN = 0.6
// 车辆尺寸兜底值
const VEHICLE_SIZE_FALLBACK = { width: 2.4, height: 1.4, length: 4.2 }
// 转向输入响应指数，越大越不敏感
const VEHICLE_STEERING_RESPONSE_EXPONENT = 1.5
const TRANSFORM_DRIVE_MAX_REVERSE_SPEED = 3.0
const TRANSFORM_DRIVE_MAX_REVERSE_SPEED_RATIO = 0.28

function clampAxisScalar(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(-1, Math.min(1, value))
}

function applySteeringResponseCurve(value: number): number {
  const clamped = clampAxisScalar(value)
  const magnitude = Math.abs(clamped)
  if (magnitude <= 1e-6) {
    return 0
  }
  const response = Math.pow(magnitude, VEHICLE_STEERING_RESPONSE_EXPONENT)
  return Math.sign(clamped) * response
}

function getVehicleApproxDimensions(object: THREE.Object3D | null): { width: number; height: number; length: number } {
  if (!object) {
    return { ...VEHICLE_SIZE_FALLBACK }
  }
  const box = new THREE.Box3().setFromObject(object)
  if (!Number.isFinite(box.min.x) || box.isEmpty()) {
    return { ...VEHICLE_SIZE_FALLBACK }
  }
  const size = box.getSize(new THREE.Vector3())
  return {
    width: Math.max(size.x, VEHICLE_SIZE_FALLBACK.width),
    height: Math.max(size.y, VEHICLE_SIZE_FALLBACK.height),
    length: Math.max(size.z, VEHICLE_SIZE_FALLBACK.length),
  }
}

const vehicleCollisionDimensionsCache = new WeakMap<THREE.Object3D, {
  axisKey: string
  dimensions: { width: number; height: number; length: number }
}>()

/**
 * Measure the visible vehicle in its own axes. A world-axis Box3 changes size
 * with yaw and can make a long, narrow vehicle look square at a diagonal.
 */
export function getVehicleCollisionDimensions(
  object: THREE.Object3D,
  props: VehicleComponentProps,
): { width: number; height: number; length: number } {
  const axisKey = `${props.indexRightAxis}:${props.indexUpAxis}:${props.indexForwardAxis}`
  const cached = vehicleCollisionDimensionsCache.get(object)
  if (cached?.axisKey === axisKey) {
    return cached.dimensions
  }
  object.updateMatrixWorld(true)
  const inverseRoot = new THREE.Matrix4().copy(object.matrixWorld).invert()
  const meshToRoot = new THREE.Matrix4()
  const localBounds = new THREE.Box3()
  const corner = new THREE.Vector3()
  const meshBounds = new THREE.Box3()
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh || !mesh.visible || !mesh.geometry) {
      return
    }
    if (!mesh.geometry.boundingBox) {
      mesh.geometry.computeBoundingBox()
    }
    if (!mesh.geometry.boundingBox || mesh.geometry.boundingBox.isEmpty()) {
      return
    }
    meshToRoot.multiplyMatrices(inverseRoot, mesh.matrixWorld)
    meshBounds.copy(mesh.geometry.boundingBox)
    for (let index = 0; index < 8; index += 1) {
      corner.set(
        index & 1 ? meshBounds.max.x : meshBounds.min.x,
        index & 2 ? meshBounds.max.y : meshBounds.min.y,
        index & 4 ? meshBounds.max.z : meshBounds.min.z,
      ).applyMatrix4(meshToRoot)
      if (Number.isFinite(corner.x) && Number.isFinite(corner.y) && Number.isFinite(corner.z)) {
        localBounds.expandByPoint(corner)
      }
    }
  })
  let dimensions = { ...VEHICLE_SIZE_FALLBACK }
  if (!localBounds.isEmpty()) {
    const size = localBounds.getSize(new THREE.Vector3())
    const worldScale = object.getWorldScale(new THREE.Vector3())
    const sizes = [
      Math.abs(size.x * worldScale.x),
      Math.abs(size.y * worldScale.y),
      Math.abs(size.z * worldScale.z),
    ] as const
    dimensions = {
      width: Math.max(sizes[props.indexRightAxis], 0.35),
      height: Math.max(sizes[props.indexUpAxis], 0.35),
      length: Math.max(sizes[props.indexForwardAxis], 0.7),
    }
    vehicleCollisionDimensionsCache.set(object, { axisKey, dimensions })
  }
  return dimensions
}

export class VehicleDriveController {
  private readonly deps: VehicleDriveControllerDeps
  private readonly bindings: VehicleDriveControllerBindings
  private readonly followCameraRig: VehicleFollowCameraRig
  private lastKinematicMotionBlock: StepKinematicVehicleMotionResult | null = null
  private lastFrontWheelSteeringAngle = 0
  private readonly followCameraPlacementCache = {
    nodeId: null as string | null,
    objectUuid: null as string | null,
    placement: null as VehicleFollowPlacement | null,
  }

  private readonly followCameraVelocitySample = new THREE.Vector3()

  private readonly temp = {
    box: new THREE.Box3(),
    size: new THREE.Vector3(),
    seatPosition: new THREE.Vector3(),
    seatUp: new THREE.Vector3(),
    seatForward: new THREE.Vector3(),
    seatRight: new THREE.Vector3(),
    cameraLook: new THREE.Vector3(),
    cameraForward: new THREE.Vector3(),
    cameraRight: new THREE.Vector3(),
    cameraUp: new THREE.Vector3(),
    followAnchor: new THREE.Vector3(),
    followOffset: new THREE.Vector3(),
    followTarget: new THREE.Vector3(),
    followWorldOffset: new THREE.Vector3(),
    followPredicted: new THREE.Vector3(),
    predictionOffset: new THREE.Vector3(),
    vehicleFollowLocalOffset: new THREE.Vector3(),
    planarVelocity: new THREE.Vector3(),
    cameraQuaternionInverse: new THREE.Quaternion(),
    resetQuaternion: new THREE.Quaternion(),
    euler: new THREE.Euler(0, 0, 0, 'YXZ'),
    vehicleDimensions: new THREE.Vector3(),
    tempQuaternion: new THREE.Quaternion(),
    tempVector: new THREE.Vector3(),
    vehicleObjectWorldPosition: new THREE.Vector3(),
    vehicleObjectWorldQuaternion: new THREE.Quaternion(),
    vehicleVisualObjectWorldPosition: new THREE.Vector3(),
    vehicleVisualObjectWorldQuaternion: new THREE.Quaternion(),
    chassisWorldPosition: new THREE.Vector3(),
    chassisWorldQuaternion: new THREE.Quaternion(),
  }
  private readonly transformDriveState = {
    speed: 0,
    yaw: 0,
    steering: 0,
    velocityWorld: new THREE.Vector3(),
    worldPosition: new THREE.Vector3(),
    worldQuaternion: new THREE.Quaternion(),
    localPosition: new THREE.Vector3(),
    parentWorldQuaternion: new THREE.Quaternion(),
    grounded: false,
    rideHeight: null as number | null,
  }
  private readonly cameraStableAnchor = new THREE.Vector3()
  private readonly cameraStableForward = new THREE.Vector3(0, 0, 1)
  private readonly cameraStableHeading = new THREE.Vector3(0, 0, 1)
  private readonly cameraLocalVisualCenter = new THREE.Vector3()
  private cameraLocalVisualCenterObject: THREE.Object3D | null = null
  private cameraAnchorInitialized = false
  private cameraHeadingInitialized = false
  private cameraSmoothedPitch = 0
  private cameraSmoothedSteering = 0
  private readonly smoothStopState = {
    active: false,
    damping: VEHICLE_SMOOTH_STOP_DEFAULT_DAMPING,
    stopSpeedSq: VEHICLE_SMOOTH_STOP_SPEED_THRESHOLD_SQ,
    initialSpeedSq: VEHICLE_SMOOTH_STOP_SPEED_THRESHOLD_SQ,
  }
  private parked = false

  constructor(deps: VehicleDriveControllerDeps, bindings: VehicleDriveControllerBindings) {
    this.deps = deps
    this.bindings = bindings
    this.followCameraRig = new VehicleFollowCameraRig(bindings.cameraFollowState)
  }

  get state(): VehicleDriveRuntimeState {
    return this.bindings.state
  }

  get input(): VehicleDriveInputState {
    return this.bindings.input
  }

  get inputFlags(): VehicleDriveControlFlags {
    return this.bindings.inputFlags
  }

  resetFollowCameraOffset(): void {
    this.resetVehicleFollowLocalOffset()
  }

  getFollowCameraComfortState() {
    return this.followCameraRig.comfortState
  }

  getLastKinematicMotionBlock() {
    return this.lastKinematicMotionBlock
  }

  getCurrentFrontWheelSteeringAngle(): number {
    return this.state.active ? this.lastFrontWheelSteeringAngle : 0
  }

  private getFollowDistanceScale(): number {
    const raw = this.deps.followCameraDistanceScale
    const resolved = typeof raw === 'function' ? raw() : raw
    if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
      return 1
    }
    // Clamp to a safe range to avoid extreme jumps
    return Math.max(0.5, Math.min(3, resolved))
  }

  private getFollowCameraVelocityLerpSpeed(): number {
    const raw = this.deps.followCameraVelocityLerpSpeed
    const resolved = typeof raw === 'function' ? raw() : raw
    if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
      return 8
    }
    return Math.max(0, Math.min(30, resolved))
  }

  private getFollowCameraSteeringLookScale(): number {
    const raw = this.deps.followCameraSteeringLookScale
    const resolved = typeof raw === 'function' ? raw() : raw
    if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
      return 1
    }
    return THREE.MathUtils.clamp(resolved, 0, 1)
  }

  private getFollowCameraTuning(): Partial<CameraFollowTuning> | undefined {
    const raw = this.deps.followCameraTuning
    const resolved = typeof raw === 'function' ? raw() : raw
    if (!resolved || typeof resolved !== 'object') {
      return undefined
    }
    return resolved
  }

  private getFollowCameraComfortPolicy(): VehicleFollowCameraComfortPolicy | undefined {
    const raw = this.deps.followCameraComfortPolicy
    const resolved = typeof raw === 'function' ? raw() : raw
    if (!resolved || typeof resolved !== 'object') {
      return undefined
    }
    return resolved
  }

  private resolveVehicleFollowLocalOffset(instance: VehicleInstance | null): THREE.Vector3 | null {
    const nodeId = this.deps.normalizeNodeId(instance?.nodeId ?? null) ?? this.state.nodeId ?? null
    if (!nodeId) {
      return null
    }
    const node = this.deps.resolveNodeById(nodeId) ?? null
    const component = this.deps.resolveVehicleComponent(node)
    if (!component) {
      return null
    }
    const props = clampVehicleComponentProps(component.props ?? null)
    return resolveBackFollowCameraLocalOffset(
      this.temp.vehicleFollowLocalOffset,
      props.cameraFollowDistance,
      props.cameraFollowHeight,
    )
  }

  private resolveFollowCameraPlacement(vehicleObject: THREE.Object3D | null, instance: VehicleInstance | null): VehicleFollowPlacement {
    const nodeId = this.deps.normalizeNodeId(instance?.nodeId ?? null) ?? this.state.nodeId ?? null
    const objectUuid = vehicleObject?.uuid ?? null
    const cache = this.followCameraPlacementCache
    if (cache.placement && cache.nodeId === nodeId && cache.objectUuid === objectUuid) {
      return {
        distance: cache.placement.distance,
        heightOffset: cache.placement.heightOffset,
        targetLift: cache.placement.targetLift,
        targetForward: cache.placement.targetForward,
      }
    }

    const placement = computeFollowPlacement(getVehicleApproxDimensions(vehicleObject))
    cache.nodeId = nodeId
    cache.objectUuid = objectUuid
    cache.placement = {
      distance: placement.distance,
      heightOffset: placement.heightOffset,
      targetLift: placement.targetLift,
      targetForward: placement.targetForward,
    }
    return {
      distance: placement.distance,
      heightOffset: placement.heightOffset,
      targetLift: placement.targetLift,
      targetForward: placement.targetForward,
    }
  }

  private clearFollowCameraPlacementCache(): void {
    this.followCameraPlacementCache.nodeId = null
    this.followCameraPlacementCache.objectUuid = null
    this.followCameraPlacementCache.placement = null
  }

  setUiOverride(mode: 'auto' | 'show' | 'hide') {
    this.bindings.uiOverride.value = mode
  }

  requestSmoothStop(options: { damping?: number; stopSpeed?: number; initialSpeed?: number } = {}): void {
    if (!this.state.active) {
      return
    }
    const damping = typeof options.damping === 'number' ? options.damping : VEHICLE_SMOOTH_STOP_DEFAULT_DAMPING
    const stopSpeed = typeof options.stopSpeed === 'number' ? options.stopSpeed : VEHICLE_SMOOTH_STOP_SPEED_THRESHOLD
    const initialSpeed = typeof options.initialSpeed === 'number' && Number.isFinite(options.initialSpeed)
      ? Math.max(options.initialSpeed, stopSpeed)
      : Math.sqrt(this.smoothStopState.stopSpeedSq)
    this.smoothStopState.active = true
    this.smoothStopState.damping = Math.max(
      VEHICLE_COASTING_DAMPING,
      Math.min(VEHICLE_SMOOTH_STOP_MAX_DAMPING, damping),
    )
    this.smoothStopState.stopSpeedSq = Math.max(1e-4, stopSpeed * stopSpeed)
    this.smoothStopState.initialSpeedSq = Math.max(this.smoothStopState.stopSpeedSq, initialSpeed * initialSpeed, 1e-4)
  }

  clearSmoothStop(): void {
    this.smoothStopState.active = false
    this.smoothStopState.initialSpeedSq = VEHICLE_SMOOTH_STOP_SPEED_THRESHOLD_SQ
  }

  resetInputs(): void {
    const flags = this.inputFlags
    flags.forward = false
    flags.backward = false
    flags.left = false
    flags.right = false
    flags.brake = false
    if (this.bindings.steeringKeyboardValue) {
      this.bindings.steeringKeyboardValue.value = 0
    }
    const input = this.input
    input.throttle = 0
    input.brake = 0
    input.steering = 0
    this.clearSmoothStop()
    this.recomputeInputs()
  }

  setControlFlag(action: keyof VehicleDriveControlFlags, active: boolean): void {
    if (!this.state.active) {
      return
    }
    const flags = this.inputFlags
    if (flags[action] === active) {
      return
    }
    flags[action] = active
    if (action === 'forward' && active) {
      flags.backward = false
    }
    if (action === 'backward' && active) {
      flags.forward = false
    }
    this.recomputeInputs()
  }

  recomputeInputs(): void {
    const { input, inputFlags, bindings } = this
    // Start with any analog inputs (e.g., joystick) then override with digital flags/keyboard when present.
    let throttle = clampAxisScalar(input.throttle)
    let steering = clampAxisScalar(input.steering)
    let brake = clampAxisScalar(input.brake)

    if (inputFlags.forward && !inputFlags.backward) {
      throttle = 1
    } else if (inputFlags.backward && !inputFlags.forward) {
      throttle = -1
    }

    if (bindings.steeringKeyboardValue && bindings.steeringKeyboardValue.value !== 0) {
      steering = clampAxisScalar(bindings.steeringKeyboardValue.value)
    }
    if (inputFlags.left !== inputFlags.right) {
      steering = inputFlags.left ? 1 : -1
    }

    if (inputFlags.brake) {
      brake = 1
    }

    input.throttle = throttle
    input.steering = applySteeringResponseCurve(steering)
    input.brake = clampAxisScalar(brake)
  }

  getCurrentSpeed(): number {
    const state = this.state
    if (!state.active) {
      return 0
    }
    return Math.abs(this.transformDriveState.speed)
  }

  private setObjectWorldPose(object: THREE.Object3D, worldPosition: THREE.Vector3, worldQuaternion: THREE.Quaternion): void {
    if (object.parent) {
      object.parent.updateMatrixWorld(true)
      this.transformDriveState.localPosition.copy(worldPosition)
      object.parent.worldToLocal(this.transformDriveState.localPosition)
      object.position.copy(this.transformDriveState.localPosition)
      object.parent.getWorldQuaternion(this.transformDriveState.parentWorldQuaternion)
      this.transformDriveState.parentWorldQuaternion.invert()
      object.quaternion.copy(this.transformDriveState.parentWorldQuaternion.multiply(worldQuaternion))
    } else {
      object.position.copy(worldPosition)
      object.quaternion.copy(worldQuaternion)
    }
    object.updateMatrixWorld(true)
  }

  private notifyVehicleObjectTransformUpdated(nodeId: string, object: THREE.Object3D): void {
    this.deps.onVehicleObjectTransformUpdated?.(nodeId, object)
  }

  private getTransformVehicleObject(nodeId: string | null | undefined): THREE.Object3D | null {
    const normalized = this.deps.normalizeNodeId(nodeId)
    if (!normalized) {
      return null
    }
    return this.deps.nodeObjectMap.get(normalized) ?? null
  }

  private extractWorldYawRadians(object: THREE.Object3D): number {
    object.updateMatrixWorld(true)
    object.getWorldQuaternion(this.temp.tempQuaternion)
    this.temp.euler.setFromQuaternion(this.temp.tempQuaternion)
    return Number.isFinite(this.temp.euler.y) ? this.temp.euler.y : 0
  }

  private initializeTransformDrive(object: THREE.Object3D): void {
    this.transformDriveState.speed = 0
    this.transformDriveState.steering = 0
    this.transformDriveState.velocityWorld.set(0, 0, 0)
    object.updateMatrixWorld(true)
    object.getWorldPosition(this.transformDriveState.worldPosition)
    object.getWorldQuaternion(this.transformDriveState.worldQuaternion)
    this.transformDriveState.yaw = this.extractWorldYawRadians(object)
    this.transformDriveState.grounded = false
    this.transformDriveState.rideHeight = this.resolveVehicleGroundClearance(object)
  }

  private resolveVehicleGroundClearance(object: THREE.Object3D): number {
    object.updateMatrixWorld(true)
    const originWorld = object.getWorldPosition(new THREE.Vector3())
    const bounds = new THREE.Box3()
    const meshBounds = new THREE.Box3()
    let hasVisibleGeometry = false
    object.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry) {
        return
      }
      if (!mesh.geometry.boundingBox) {
        mesh.geometry.computeBoundingBox()
      }
      if (!mesh.geometry.boundingBox) {
        return
      }
      meshBounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld)
      bounds.union(meshBounds)
      hasVisibleGeometry = true
    })
    if (!hasVisibleGeometry || bounds.isEmpty()) {
      return 0
    }
    return THREE.MathUtils.clamp(originWorld.y - bounds.min.y, 0, 3)
  }

  private resolveManualDriveSpeedCaps(nodeId: string): { softCap: number; hardCap: number; reverseCap: number } {
    let hardCap = Number.POSITIVE_INFINITY
    try {
      const node = this.deps.resolveNodeById(nodeId) ?? null
      if (node) {
        const vehicleComponent = this.deps.resolveVehicleComponent(node)
        if (vehicleComponent) {
          const vehicleProps = clampVehicleComponentProps(vehicleComponent.props ?? null)
          const vehicleCap = vehicleProps.maxSpeedKmh > 0
            ? (vehicleProps.maxSpeedKmh / 3.6) * VEHICLE_MANUAL_DRIVE_SPEED_MULTIPLIER
            : Number.POSITIVE_INFINITY
          if (Number.isFinite(vehicleCap) && vehicleCap > 0) {
            hardCap = Math.min(hardCap, vehicleCap)
          }
        }
      }
    } catch {
      hardCap = Number.POSITIVE_INFINITY
    }

    if (Number.isFinite(hardCap) && hardCap > 0) {
      const normalizedHardCap = Math.max(0.1, hardCap)
      const reverseCap = Math.max(1.5, Math.min(TRANSFORM_DRIVE_MAX_REVERSE_SPEED, normalizedHardCap * TRANSFORM_DRIVE_MAX_REVERSE_SPEED_RATIO))
      return {
        hardCap: normalizedHardCap,
        softCap: Math.max(0.1, normalizedHardCap * VEHICLE_SPEED_GOVERNOR_SOFT_RATIO),
        reverseCap,
      }
    }
    return {
      softCap: DEFAULT_VEHICLE_SPEED_SOFT_CAP,
      hardCap: DEFAULT_VEHICLE_SPEED_HARD_CAP,
      reverseCap: Math.max(1.5, Math.min(TRANSFORM_DRIVE_MAX_REVERSE_SPEED, DEFAULT_VEHICLE_SPEED_HARD_CAP * TRANSFORM_DRIVE_MAX_REVERSE_SPEED_RATIO)),
    }
  }

  prepareTarget(nodeId: string | null | undefined): VehicleDriveTargetReadiness {
    const normalized = this.deps.normalizeNodeId(nodeId)
    if (!normalized) {
      return { success: false, message: '缺少车辆节点' }
    }
    const nodeState = this.deps.resolveNodeById(normalized)
    if (!nodeState) {
      return { success: false, message: '车辆节点不存在。' }
    }
    const vehicleComponent = this.deps.resolveVehicleComponent(nodeState)
    if (!vehicleComponent) {
      return { success: false, message: '车辆需要启用 Vehicle 组件。' }
    }
    const vehicleObject = this.deps.nodeObjectMap.get(normalized) ?? null
    if (!vehicleObject) {
      return { success: false, message: '车辆尚未准备就绪，请稍后再试。' }
    }
    return { success: true, mode: 'transform', vehicleObject }
  }

  snapshotCamera(ctx: VehicleDriveCameraContext): void {
    const restore = this.bindings.cameraRestoreState
    if (!ctx.camera) {
      restore.hasSnapshot = false
      return
    }
    restore.position.copy(ctx.camera.position)
    restore.quaternion.copy(ctx.camera.quaternion)
    restore.up.copy(ctx.camera.up)
    if (ctx.mapControls) {
      restore.target.copy(ctx.mapControls.target)
    }
    restore.hasSnapshot = true
  }

  restoreCamera(ctx: VehicleDriveCameraContext): void {
    const restore = this.bindings.cameraRestoreState
    if (!ctx.camera || !restore.hasSnapshot) {
      if (this.deps.setCameraCaging) {
        this.deps.setCameraCaging(false)
      }
      restore.hasSnapshot = false
      return
    }
    ctx.camera!.position.copy(restore.position)
    ctx.camera!.up.copy(restore.up)
    ctx.camera!.quaternion.copy(restore.quaternion)
    ctx.camera!.updateMatrixWorld(true)
    if (ctx.mapControls) {
      ctx.mapControls.target.copy(restore.target)
      ctx.mapControls.update?.()
    } else {
      ctx.camera!.lookAt(restore.target)
    }

    if (this.deps.lockControlsPitchToCurrent && ctx.mapControls && ctx.camera) {
      this.deps.lockControlsPitchToCurrent(ctx.mapControls, ctx.camera)
    }
    if (this.deps.setCameraCaging) {
      this.deps.setCameraCaging(restore.isCameraCaged)
    }
    if (this.deps.setCameraViewState) {
      this.deps.setCameraViewState(restore.viewMode ?? 'level', restore.viewTargetId ?? null)
    }
    restore.hasSnapshot = false
  }

  startDrive(event: { token?: string | null; nodeId?: string | null; targetNodeId?: string | null; seatNodeId?: string | null }, ctx: VehicleDriveCameraContext): { success: true } | { success: false; message: string } {
    const targetNodeId = this.deps.normalizeNodeId(event.targetNodeId ?? event.nodeId)
    if (!targetNodeId) {
      return { success: false, message: '缺少驾驶目标' }
    }
    const readiness = this.prepareTarget(targetNodeId)
    if (!readiness.success) {
      return readiness
    }
    this.parked = false
    this.snapshotCamera(ctx)
    const seatNodeId = this.deps.normalizeNodeId(event.seatNodeId)
    const state = this.state
    state.active = true
    state.nodeId = targetNodeId
    state.seatNodeId = seatNodeId
    state.token = event.token ?? null
    state.vehicle = null
    state.wheelCount = 0
    state.steerableWheelIndices = []
    this.initializeTransformDrive(readiness.vehicleObject)
    state.sourceEvent = event as unknown
    this.bindings.exitBusy.value = false
    this.bindings.cameraFollowState.initialized = false
    this.followCameraRig.resetMotion()
    this.resetFollowCameraOffset()
    this.clearFollowCameraPlacementCache()
    this.resetInputs()
    // Resolve the authored height immediately. Waiting for the first movement
    // input leaves vehicles suspended wherever the scene placed them, because
    // there is no gravity fallback in the kinematic runtime.
    this.applyTransformDrive(targetNodeId, 1 / 60)
    this.resetStableCameraInputs(readiness.vehicleObject)
    if (this.deps.setCameraViewState) {
      this.deps.setCameraViewState('watching', targetNodeId)
    }
    if (this.deps.setCameraCaging) {
      this.deps.setCameraCaging(true)
    }
    this.setUiOverride('show')
    return { success: true }
  }

  parkAtCurrentPose(): boolean {
    if (!this.state.active) {
      return false
    }
    this.hardStopVehicleMotion()
    this.parked = true
    this.transformDriveState.speed = 0
    this.transformDriveState.steering = 0
    this.transformDriveState.velocityWorld.set(0, 0, 0)
    this.clearSmoothStop()
    this.followCameraRig.resetMotion()
    this.resetStableCameraInputs(this.getTransformVehicleObject(this.state.nodeId))
    this.followCameraVelocitySample.set(0, 0, 0)
    return true
  }

  releaseParkingHold(): void {
    this.parked = false
  }

  stopDrive(options: { resolution?: BehaviorEventResolution; preserveCamera?: boolean } = {}, ctx?: VehicleDriveCameraContext): void {
    const state = this.state
    if (!state.active) {
      return
    }

    const token = state.token
    this.hardStopVehicleMotion()
    this.parked = false
    state.active = false
    state.nodeId = null
    state.seatNodeId = null
    state.token = null
    state.vehicle = null
    state.steerableWheelIndices = []
    state.wheelCount = 0
    state.sourceEvent = null
    this.transformDriveState.speed = 0
    this.transformDriveState.yaw = 0
    this.transformDriveState.steering = 0
    this.transformDriveState.velocityWorld.set(0, 0, 0)
    this.bindings.cameraFollowState.initialized = false
    this.resetFollowCameraOffset()
    this.clearFollowCameraPlacementCache()
    this.clearSmoothStop()
    this.followCameraRig.resetMotion()
    this.resetStableCameraInputs(null)
    this.followCameraVelocitySample.set(0, 0, 0)
    this.bindings.exitBusy.value = false
    if (this.deps.setCameraCaging) {
      this.deps.setCameraCaging(false, { force: true })
    }
    if (!options.preserveCamera && ctx) {
      this.restoreCamera(ctx)
    }
    this.setUiOverride('hide')
    if (token && this.deps.onResolveBehaviorToken) {
      this.deps.onResolveBehaviorToken(token, options.resolution ?? { type: 'continue' })
    }
  }

  private hardStopVehicleMotion(): void {
    this.resetInputs()
    this.transformDriveState.speed = 0
    this.transformDriveState.steering = 0
    this.transformDriveState.velocityWorld.set(0, 0, 0)
    this.lastFrontWheelSteeringAngle = 0
  }

  applyForces(deltaSeconds: number): void {
    const state = this.state
    if (!state.active || !state.nodeId) {
      return
    }
    const nodeId = state.nodeId
    const throttleInput = THREE.MathUtils.clamp(this.input.throttle, -1, 1)
    if (this.parked) {
      if (Math.abs(throttleInput) > 0.05) {
        this.parked = false
      } else {
        this.transformDriveState.speed = 0
        this.transformDriveState.velocityWorld.set(0, 0, 0)
        if (!this.transformDriveState.grounded) {
          // Procedural terrain and Ground Collision Source data may become
          // available after the initial drive setup. Keep resolving the
          // authored position while parked instead of freezing an elevated
          // vehicle forever.
          this.applyTransformDrive(nodeId, 1 / 60)
        }
        return
      }
    }
    // Manual driving always writes the scene transform directly.
    this.applyTransformDrive(nodeId, deltaSeconds)
  }

  private applyTransformDrive(nodeId: string, deltaSeconds?: number): void {
    const object = this.getTransformVehicleObject(nodeId)
    if (!object) {
      return
    }
    // The object is the source of truth between drive sessions. This also
    // consumes poses written by auto-tour or editor gizmo edits before the
    // kinematic integrator takes ownership for the next step.
    object.updateMatrixWorld(true)
    object.getWorldPosition(this.transformDriveState.worldPosition)
    object.getWorldQuaternion(this.transformDriveState.worldQuaternion)
    const speedCaps = this.resolveManualDriveSpeedCaps(nodeId)
    const vehicleNode = this.deps.resolveNodeById(nodeId)
    const vehicleProps = clampVehicleComponentProps(
      this.deps.resolveVehicleComponent(vehicleNode)?.props ?? null,
    )
    const collisionDimensions = getVehicleCollisionDimensions(
      object,
      vehicleProps,
    )
    const surfaceStepAllowanceMeters = resolveKinematicVehicleSurfaceStepAllowance(
      vehicleProps.wheels.map((wheel) => wheel.radius),
    )
    const motionState = {
      position: this.transformDriveState.worldPosition,
      quaternion: this.transformDriveState.worldQuaternion,
      velocityWorld: this.transformDriveState.velocityWorld,
      yaw: this.transformDriveState.yaw,
      speed: this.transformDriveState.speed,
      steering: this.transformDriveState.steering,
      grounded: this.transformDriveState.grounded,
      rideHeight: this.transformDriveState.rideHeight,
    }
    const result = stepKinematicVehicleMotion({
      state: motionState,
      deltaSeconds: deltaSeconds ?? 1 / 60,
      throttle: this.input.throttle,
      steering: this.input.steering,
      brake: this.input.brake,
      forwardSoftCap: speedCaps.softCap,
      forwardHardCap: speedCaps.hardCap,
      reverseCap: speedCaps.reverseCap,
      dimensions: getVehicleApproxDimensions(object),
      surfaceStepAllowanceMeters,
      collisionDimensions,
      maxSteerDegrees: vehicleProps.maxSteerDegrees,
      sampleSurface: this.deps.resolveSurfaceSample,
      resolveCollision: this.deps.resolveKinematicVehicleCollision
        ? (request) => this.deps.resolveKinematicVehicleCollision!(nodeId, request)
        : undefined,
    })
    this.lastKinematicMotionBlock = result.blocked
      ? {
          ...result,
          blockDetails: result.blockDetails ? { ...result.blockDetails } : undefined,
        }
      : null
    this.transformDriveState.yaw = motionState.yaw
    this.transformDriveState.speed = motionState.speed
    this.transformDriveState.steering = motionState.steering
    this.lastFrontWheelSteeringAngle = resolveKinematicVehicleFrontWheelSteeringAngle({
      steering: motionState.steering,
      speed: motionState.speed,
      forwardHardCap: speedCaps.hardCap,
      maxSteerDegrees: vehicleProps.maxSteerDegrees,
    })
    this.transformDriveState.grounded = motionState.grounded
    this.transformDriveState.rideHeight = motionState.rideHeight

    this.setObjectWorldPose(object, this.transformDriveState.worldPosition, this.transformDriveState.worldQuaternion)
    this.notifyVehicleObjectTransformUpdated(nodeId, object)
    if (this.smoothStopState.active && (result.blocked || Math.abs(this.transformDriveState.speed) <= VEHICLE_SMOOTH_STOP_FINAL_SPEED)) {
      this.clearSmoothStop()
    }
  }

  resetPose(targetPose: VehicleDriveResetPose | null = null): boolean {
    const state = this.state
    if (!state.nodeId) {
      return false
    }
    if (!state.vehicle) {
      const object = this.getTransformVehicleObject(state.nodeId)
      if (!object) {
        return false
      }
      object.updateMatrixWorld(true)
      if (targetPose) {
        this.transformDriveState.worldPosition.set(
          targetPose.position.x,
          targetPose.position.y,
          targetPose.position.z,
        )
        this.transformDriveState.yaw = targetPose.yawRad
      } else {
        object.getWorldPosition(this.transformDriveState.worldPosition)
        this.transformDriveState.yaw = this.extractWorldYawRadians(object)
      }
      this.transformDriveState.worldQuaternion.setFromAxisAngle(VEHICLE_CAMERA_WORLD_UP, this.transformDriveState.yaw)
      this.transformDriveState.speed = 0
      this.transformDriveState.steering = 0
      this.transformDriveState.velocityWorld.set(0, 0, 0)
      this.transformDriveState.grounded = false
      this.setObjectWorldPose(object, this.transformDriveState.worldPosition, this.transformDriveState.worldQuaternion)
      this.transformDriveState.rideHeight = this.resolveVehicleGroundClearance(object)
      this.notifyVehicleObjectTransformUpdated(state.nodeId, object)
      this.applyTransformDrive(state.nodeId, 1 / 60)
      this.resetStableCameraInputs(object)
      this.bindings.cameraFollowState.initialized = false
      return true
    }
    return false
  }

  private computeVehicleBasis(seatObject: THREE.Object3D | null, vehicleObject: THREE.Object3D | null, instance: VehicleInstance | null): boolean {
    const temp = this.temp
    const reference = seatObject ?? vehicleObject
    if (!reference) {
      return false
    }
    if (seatObject) {
      seatObject.updateMatrixWorld(true)
      seatObject.getWorldPosition(temp.seatPosition)
    } else if (vehicleObject) {
      this.computeFallbackSeat(vehicleObject, temp.seatPosition)
    } else {
      reference.updateMatrixWorld(true)
      reference.getWorldPosition(temp.seatPosition)
    }
    if (vehicleObject && instance) {
      vehicleObject.updateMatrixWorld(true)
      vehicleObject.getWorldQuaternion(temp.tempQuaternion)
      temp.seatForward.copy(instance.axisForward).applyQuaternion(temp.tempQuaternion)
      temp.seatUp.copy(instance.axisUp).applyQuaternion(temp.tempQuaternion)
    } else {
      reference.updateMatrixWorld(true)
      reference.getWorldQuaternion(temp.tempQuaternion)
      temp.seatForward.set(1, 0, 0).applyQuaternion(temp.tempQuaternion)
      temp.seatUp.set(0, 1, 0).applyQuaternion(temp.tempQuaternion)
    }
    if (temp.seatForward.lengthSq() < 1e-8) {
      temp.seatForward.set(0, 0, -1)
    } else {
      temp.seatForward.normalize()
    }
    if (temp.seatUp.lengthSq() < 1e-8) {
      temp.seatUp.copy(VEHICLE_CAMERA_WORLD_UP)
    } else {
      temp.seatUp.normalize()
    }
    temp.seatRight.copy(temp.seatForward).cross(temp.seatUp)
    if (temp.seatRight.lengthSq() < 1e-8) {
      temp.seatRight.copy(VEHICLE_CAMERA_WORLD_UP).cross(temp.seatForward)
    }
    if (temp.seatRight.lengthSq() < 1e-8) {
      temp.seatRight.set(1, 0, 0)
    } else {
      temp.seatRight.normalize()
    }
    temp.seatUp.crossVectors(temp.seatRight, temp.seatForward)
    if (temp.seatUp.lengthSq() < 1e-8) {
      temp.seatUp.copy(VEHICLE_CAMERA_WORLD_UP)
    } else {
      temp.seatUp.normalize()
    }
    return true
  }

  private computeFallbackSeat(object: THREE.Object3D, target: THREE.Vector3): void {
    const temp = this.temp
    temp.box.makeEmpty()
    temp.box.setFromObject(object)
    if (temp.box.isEmpty()) {
      object.getWorldPosition(target)
      target.addScaledVector(VEHICLE_CAMERA_WORLD_UP, VEHICLE_CAMERA_FALLBACK_HEIGHT)
      return
    }
    temp.box.getCenter(target)
    temp.box.getSize(temp.size)
    const upOffset = Math.max(temp.size.y * VEHICLE_CAMERA_FALLBACK_HEIGHT_RATIO, VEHICLE_CAMERA_FALLBACK_HEIGHT)
    target.addScaledVector(VEHICLE_CAMERA_WORLD_UP, upOffset)
  }

  private resetVehicleFollowLocalOffset(): void {
    const follow = this.bindings.cameraFollowState
    follow.localOffset.set(0, 0, 0)
    follow.hasLocalOffset = false
  }

  updateCamera(delta: number, ctx: VehicleDriveCameraContext, options: VehicleDriveCameraOptions = {}): boolean {
    const state = this.state
    if (!state.active || !ctx.camera) {
      return false
    }
    const vehicleNodeId = this.deps.normalizeNodeId(state.nodeId)
    if (!vehicleNodeId) {
      return false
    }
    const seatNodeId = state.seatNodeId
    const seatObject = seatNodeId ? this.deps.nodeObjectMap.get(seatNodeId) ?? null : null
    const vehicleObject = this.deps.nodeObjectMap.get(vehicleNodeId) ?? null
    const instance = this.deps.vehicleInstances.get(vehicleNodeId) ?? null
    if (!this.computeVehicleBasis(seatObject, vehicleObject, instance)) {
      return false
    }
    return this.updateFollowCamera(vehicleObject, instance, delta, ctx, options)
  }

  private updateFollowCamera(
    vehicleObject: THREE.Object3D | null,
    instance: VehicleInstance | null,
    deltaSeconds: number,
    ctx: VehicleDriveCameraContext,
    options: VehicleDriveCameraOptions,
  ): boolean {
    const temp = this.temp
    const placement = this.resolveFollowCameraPlacement(vehicleObject, instance)
    this.computeVehicleFollowAnchor(vehicleObject, instance, temp.seatPosition, temp.followTarget)
    const immediateCameraInput = Boolean(options.immediate) || !this.bindings.cameraFollowState.initialized
    const comfortPolicy = this.getFollowCameraComfortPolicy()
    const comfortEnabled = Boolean(comfortPolicy?.enabled)
    this.filterStableCameraAnchor(
      temp.followTarget,
      deltaSeconds,
      immediateCameraInput,
      temp.followAnchor,
      comfortEnabled,
    )
    this.filterStableCameraForward(
      temp.seatForward,
      deltaSeconds,
      immediateCameraInput,
      temp.cameraForward,
      comfortEnabled,
    )
    const stableSteeringInput = this.filterStableCameraSteering(deltaSeconds, immediateCameraInput)

    let velocityWorld: THREE.Vector3 | null = null
    if (!options.immediate && deltaSeconds > 0 && this.transformDriveState.velocityWorld.lengthSq() > 1e-8) {
      velocityWorld = this.transformDriveState.velocityWorld
    }

    const tuning = this.getFollowCameraTuning()
    const localOffsetOverride = this.resolveVehicleFollowLocalOffset(instance)
    if (!localOffsetOverride) {
      this.resetVehicleFollowLocalOffset()
    }

    return this.followCameraRig.update({
      placement,
      anchorWorld: temp.followAnchor,
      vehicleForwardWorld: temp.cameraForward,
      steeringInput: stableSteeringInput,
      velocityWorld,
      deltaSeconds,
      ctx,
      distanceScale: this.getFollowDistanceScale(),
      worldUp: VEHICLE_CAMERA_WORLD_UP,
      tuning: tuning ?? undefined,
      localOffsetOverride: localOffsetOverride ?? undefined,
      applyOrbitTween: options.applyOrbitTween ?? false,
      followControlsDirty: options.followControlsDirty ?? false,
      immediate: options.immediate ?? false,
      velocityLerpSpeed: this.getFollowCameraVelocityLerpSpeed(),
      steeringLookScale: this.getFollowCameraSteeringLookScale(),
      poseConstraint: options.poseConstraint,
      comfortPolicy: comfortEnabled ? comfortPolicy : undefined,
    })
  }

  private computeVehicleFollowAnchor(
    vehicleObject: THREE.Object3D | null,
    _instance: VehicleInstance | null,
    fallbackPosition: THREE.Vector3,
    target: THREE.Vector3,
  ): void {
    if (!vehicleObject) {
      target.copy(fallbackPosition)
      return
    }
    vehicleObject.updateMatrixWorld(true)
    if (this.cameraLocalVisualCenterObject !== vehicleObject) {
      const bounds = this.temp.box.makeEmpty().setFromObject(vehicleObject)
      if (bounds.isEmpty()) {
        target.copy(fallbackPosition)
        return
      }
      bounds.getCenter(target)
      this.cameraLocalVisualCenter.copy(vehicleObject.worldToLocal(target.clone()))
      this.cameraLocalVisualCenterObject = vehicleObject
    }
    const horizontalForward = this.temp.tempVector.copy(this.temp.seatForward)
    horizontalForward.y = 0
    if (horizontalForward.lengthSq() <= 1e-8) {
      horizontalForward.set(
        Math.cos(this.transformDriveState.yaw),
        0,
        -Math.sin(this.transformDriveState.yaw),
      )
    } else {
      horizontalForward.normalize()
    }
    const yaw = Math.atan2(-horizontalForward.z, horizontalForward.x)
    const yawQuaternion = this.temp.tempQuaternion.setFromAxisAngle(
      VEHICLE_CAMERA_WORLD_UP,
      yaw,
    )
    const worldPosition = vehicleObject.getWorldPosition(new THREE.Vector3())
    target.copy(this.cameraLocalVisualCenter)
      .applyQuaternion(yawQuaternion)
      .add(worldPosition)
  }

  private resetStableCameraInputs(vehicleObject: THREE.Object3D | null): void {
    this.cameraAnchorInitialized = false
    this.cameraHeadingInitialized = false
    this.cameraSmoothedPitch = 0
    this.cameraSmoothedSteering = 0
    this.cameraStableAnchor.set(0, 0, 0)
    this.cameraStableHeading.set(0, 0, 1)
    this.cameraStableForward.set(0, 0, 1)
    if (vehicleObject) {
      this.cameraLocalVisualCenterObject = null
    }
  }

  private filterStableCameraAnchor(
    rawAnchor: THREE.Vector3,
    deltaSeconds: number,
    immediate: boolean,
    target: THREE.Vector3,
    deferVerticalSmoothing = false,
  ): void {
    if (immediate || !this.cameraAnchorInitialized || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
      this.cameraStableAnchor.copy(rawAnchor)
      this.cameraAnchorInitialized = true
      target.copy(this.cameraStableAnchor)
      return
    }
    const horizontalAlpha = 1 - Math.exp(-18 * Math.min(0.25, deltaSeconds))
    const verticalAlpha = 1 - Math.exp(-3.6 * Math.min(0.25, deltaSeconds))
    this.cameraStableAnchor.x = THREE.MathUtils.lerp(this.cameraStableAnchor.x, rawAnchor.x, horizontalAlpha)
    this.cameraStableAnchor.z = THREE.MathUtils.lerp(this.cameraStableAnchor.z, rawAnchor.z, horizontalAlpha)
    this.cameraStableAnchor.y = deferVerticalSmoothing
      ? rawAnchor.y
      : THREE.MathUtils.lerp(this.cameraStableAnchor.y, rawAnchor.y, verticalAlpha)
    target.copy(this.cameraStableAnchor)
  }

  private filterStableCameraForward(
    sourceForward: THREE.Vector3,
    deltaSeconds: number,
    immediate: boolean,
    target: THREE.Vector3,
    deferPitchSmoothing = false,
  ): void {
    const source = this.temp.tempVector.copy(sourceForward)
    if (!Number.isFinite(source.x) || !Number.isFinite(source.y) || !Number.isFinite(source.z)) {
      target.copy(this.cameraStableForward)
      return
    }
    const sourceHorizontalLength = Math.hypot(source.x, source.z)
    if (sourceHorizontalLength > 1e-5) {
      this.cameraStableHeading.set(source.x / sourceHorizontalLength, 0, source.z / sourceHorizontalLength)
    }
    const rawPitch = sourceHorizontalLength > 1e-5
      ? THREE.MathUtils.clamp(
          Math.atan2(sourceForward.y, sourceHorizontalLength),
          -THREE.MathUtils.degToRad(15),
          THREE.MathUtils.degToRad(15),
        )
      : this.cameraSmoothedPitch
    if (immediate || !this.cameraHeadingInitialized || deltaSeconds <= 0) {
      this.cameraSmoothedPitch = rawPitch
    } else if (deferPitchSmoothing) {
      this.cameraSmoothedPitch = rawPitch
    } else {
      const pitchAlpha = 1 - Math.exp(-3.6 * Math.min(0.25, deltaSeconds))
      this.cameraSmoothedPitch = THREE.MathUtils.lerp(this.cameraSmoothedPitch, rawPitch, pitchAlpha)
    }
    this.cameraHeadingInitialized = true
    const cosPitch = Math.cos(this.cameraSmoothedPitch)
    target.copy(this.cameraStableHeading).multiplyScalar(cosPitch)
    target.y = Math.sin(this.cameraSmoothedPitch)
    if (target.lengthSq() <= 1e-8) {
      target.copy(this.cameraStableHeading)
    } else {
      target.normalize()
    }
    this.cameraStableForward.copy(target)
  }

  private filterStableCameraSteering(deltaSeconds: number, immediate: boolean): number {
    const target = THREE.MathUtils.clamp(this.input.steering, -1, 1)
    if (immediate || deltaSeconds <= 0) {
      this.cameraSmoothedSteering = target
    } else {
      const response = Math.abs(target) > 0.001 ? 5.5 : 3.1
      this.cameraSmoothedSteering = THREE.MathUtils.damp(
        this.cameraSmoothedSteering,
        target,
        response,
        Math.min(0.25, deltaSeconds),
      )
      if (Math.abs(this.cameraSmoothedSteering) < 1e-3) {
        this.cameraSmoothedSteering = 0
      }
    }
    return this.cameraSmoothedSteering
  }

  alignExitCamera(ctx: VehicleDriveCameraContext): boolean {
    if (!ctx.camera) {
      return false
    }
    const state = this.state
    const vehicleNodeId = this.deps.normalizeNodeId(state.nodeId)
    if (!vehicleNodeId) {
      return false
    }
    const seatNodeId = state.seatNodeId
    const seatObject = seatNodeId ? this.deps.nodeObjectMap.get(seatNodeId) ?? null : null
    const vehicleObject = this.deps.nodeObjectMap.get(vehicleNodeId) ?? null
    const instance = this.deps.vehicleInstances.get(vehicleNodeId) ?? null
    if (!this.computeVehicleBasis(seatObject, vehicleObject, instance)) {
      return false
    }
    const dimensions = getVehicleApproxDimensions(vehicleObject)
    const lateralOffset = Math.max(dimensions.width * VEHICLE_EXIT_LATERAL_RATIO, VEHICLE_EXIT_LATERAL_MIN)
    const verticalOffset = Math.max(dimensions.height * VEHICLE_EXIT_VERTICAL_RATIO, VEHICLE_EXIT_VERTICAL_MIN)
    const forwardOffset = Math.max(dimensions.length * VEHICLE_EXIT_FORWARD_RATIO, VEHICLE_EXIT_FORWARD_MIN)
    this.temp.seatPosition.addScaledVector(this.temp.seatRight, -lateralOffset)
    this.temp.seatPosition.addScaledVector(this.temp.seatUp, verticalOffset)
    this.temp.cameraLook.copy(this.temp.seatPosition).addScaledVector(this.temp.seatForward, forwardOffset)
    ctx.camera!.position.copy(this.temp.seatPosition)
    ctx.camera!.up.copy(this.temp.seatUp)
    ctx.camera!.lookAt(this.temp.cameraLook)
    if (ctx.mapControls) {
      ctx.mapControls.target.copy(this.temp.cameraLook)
      ctx.mapControls.update?.()
    }
    if (this.deps.lockControlsPitchToCurrent && ctx.mapControls && ctx.camera) {
      this.deps.lockControlsPitchToCurrent(ctx.mapControls, ctx.camera)
    }
    return true
  }

}
