import * as THREE from 'three'
import { Easing } from '@tweenjs/tween.js'
import type {
  CameraShotBehaviorParams,
  CameraShotEasing,
  CameraShotKeyframe,
  CameraShotLookAtMode,
  CameraShotOpening,
  CameraShotPathMode,
  CameraShotSegment,
  CameraShotShakeParams,
  CameraShotEndPolicy,
  CubicBezierValue,
  Vector3Like,
} from '../core'

export const CAMERA_SHOT_MIN_KEYFRAMES = 2
export const CAMERA_SHOT_MAX_KEYFRAMES = 64
export const CAMERA_SHOT_MIN_REPEATS = 0
export const CAMERA_SHOT_MAX_REPEATS = 1000
export const CAMERA_SHOT_MIN_PLAYBACK_RATE = 0.1
export const CAMERA_SHOT_MAX_PLAYBACK_RATE = 4
export const CAMERA_SHOT_DEFAULT_SEGMENT_DURATION_SECONDS = 2
export const CAMERA_SHOT_DEFAULT_OPENING_DURATION_SECONDS = 0.5
export const CAMERA_SHOT_MAX_DURATION_SECONDS = 3600

const DEFAULT_CUSTOM_BEZIER: CubicBezierValue = [0.42, 0, 0.58, 1]
const ZERO_OFFSET: Vector3Like = { x: 0, y: 0, z: 0 }

const EASING_FUNCTIONS: Record<Exclude<CameraShotEasing, 'custom'>, (amount: number) => number> = {
  linear: Easing.Linear.None,
  sineInOut: Easing.Sinusoidal.InOut,
  cubicInOut: Easing.Cubic.InOut,
  quintOut: Easing.Quintic.Out,
  expoOut: Easing.Exponential.Out,
  backOut: Easing.Back.Out,
}

function normalizeFiniteNumber(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(numeric) ? numeric : fallback
}

function normalizeClampedNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  return Math.min(max, Math.max(min, normalizeFiniteNumber(value, fallback)))
}

function normalizeNodeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeVector3Like(value: unknown): Vector3Like {
  if (!value || typeof value !== 'object') {
    return { x: 0, y: 0, z: 0 }
  }
  const candidate = value as Partial<Record<keyof Vector3Like, unknown>>
  return {
    x: normalizeFiniteNumber(candidate.x, 0),
    y: normalizeFiniteNumber(candidate.y, 0),
    z: normalizeFiniteNumber(candidate.z, 0),
  }
}

export function normalizeCameraShotEasing(value: unknown): CameraShotEasing {
  switch (value) {
    case 'linear':
    case 'sineInOut':
    case 'cubicInOut':
    case 'quintOut':
    case 'expoOut':
    case 'backOut':
    case 'custom':
      return value
    default:
      return 'cubicInOut'
  }
}

export function normalizeCameraShotPathMode(value: unknown): CameraShotPathMode {
  switch (value) {
    case 'linear':
    case 'autoSmooth':
    case 'bezier':
      return value
    default:
      return 'autoSmooth'
  }
}

export function normalizeCameraShotLookAtMode(value: unknown): CameraShotLookAtMode {
  return value === 'node' ? 'node' : 'viewPoint'
}

export function normalizeCameraShotEndPolicy(value: unknown): CameraShotEndPolicy {
  return value === 'stayAtFinal' ? 'stayAtFinal' : 'restorePrevious'
}

export function normalizeCubicBezier(value: unknown): CubicBezierValue | null {
  if (!Array.isArray(value) || value.length !== 4) {
    return null
  }
  const numeric = value.map((entry) => Number(entry))
  if (!numeric.every(Number.isFinite)) {
    return null
  }
  return [
    normalizeClampedNumber(numeric[0], DEFAULT_CUSTOM_BEZIER[0], 0, 1),
    numeric[1]!,
    normalizeClampedNumber(numeric[2], DEFAULT_CUSTOM_BEZIER[2], 0, 1),
    numeric[3]!,
  ]
}

function normalizeOpening(value: unknown): CameraShotOpening {
  const candidate = value && typeof value === 'object'
    ? value as Partial<CameraShotOpening>
    : undefined
  return {
    mode: candidate?.mode === 'transition' ? 'transition' : 'cut',
    durationSeconds: normalizeClampedNumber(
      candidate?.durationSeconds,
      CAMERA_SHOT_DEFAULT_OPENING_DURATION_SECONDS,
      0,
      CAMERA_SHOT_MAX_DURATION_SECONDS,
    ),
    easing: normalizeCameraShotEasing(candidate?.easing),
  }
}

function normalizeShake(value: unknown): CameraShotShakeParams {
  const candidate = value && typeof value === 'object'
    ? value as Partial<CameraShotShakeParams>
    : undefined
  const preset = candidate?.preset === 'handheld'
    || candidate?.preset === 'impact'
    || candidate?.preset === 'wind'
    ? candidate.preset
    : 'none'
  const presetDefaults = {
    none: { position: 0, rotation: 0, frequency: 1, decay: 0 },
    handheld: { position: 0.025, rotation: 0.12, frequency: 7, decay: 0 },
    impact: { position: 0.08, rotation: 0.35, frequency: 14, decay: 0.45 },
    wind: { position: 0.04, rotation: 0.18, frequency: 2.5, decay: 0 },
  } satisfies Record<CameraShotShakeParams['preset'], {
    position: number
    rotation: number
    frequency: number
    decay: number
  }>
  const defaults = presetDefaults[preset]
  return {
    preset,
    positionAmplitudeMeters: normalizeClampedNumber(
      candidate?.positionAmplitudeMeters,
      defaults.position,
      0,
      10,
    ),
    rotationAmplitudeDegrees: normalizeClampedNumber(
      candidate?.rotationAmplitudeDegrees,
      defaults.rotation,
      0,
      45,
    ),
    frequencyHz: normalizeClampedNumber(candidate?.frequencyHz, defaults.frequency, 0.01, 60),
    decaySeconds: normalizeClampedNumber(candidate?.decaySeconds, defaults.decay, 0, 30),
    seed: Math.trunc(normalizeFiniteNumber(candidate?.seed, 1)),
  }
}

function normalizeKeyframe(value: unknown): CameraShotKeyframe {
  const candidate = value && typeof value === 'object'
    ? value as Partial<CameraShotKeyframe>
    : undefined
  const lookAtMode = normalizeCameraShotLookAtMode(candidate?.lookAtMode)
  return {
    viewPointNodeId: normalizeNodeId(candidate?.viewPointNodeId),
    holdSeconds: normalizeClampedNumber(
      candidate?.holdSeconds,
      0,
      0,
      CAMERA_SHOT_MAX_DURATION_SECONDS,
    ),
    lookAtMode,
    lookAtNodeId: lookAtMode === 'node' ? normalizeNodeId(candidate?.lookAtNodeId) || null : null,
  }
}

function normalizeSegment(value: unknown): CameraShotSegment {
  const candidate = value && typeof value === 'object'
    ? value as Partial<CameraShotSegment>
    : undefined
  const easing = normalizeCameraShotEasing(candidate?.easing)
  return {
    durationSeconds: normalizeClampedNumber(
      candidate?.durationSeconds,
      CAMERA_SHOT_DEFAULT_SEGMENT_DURATION_SECONDS,
      0,
      CAMERA_SHOT_MAX_DURATION_SECONDS,
    ),
    easing,
    customBezier: easing === 'custom'
      ? normalizeCubicBezier(candidate?.customBezier) ?? [...DEFAULT_CUSTOM_BEZIER]
      : null,
    pathMode: normalizeCameraShotPathMode(candidate?.pathMode),
    startControlOffset: normalizeVector3Like(candidate?.startControlOffset ?? ZERO_OFFSET),
    endControlOffset: normalizeVector3Like(candidate?.endControlOffset ?? ZERO_OFFSET),
  }
}

export function createDefaultCameraShotBehaviorParams(): CameraShotBehaviorParams {
  return {
    keyframes: [
      {
        viewPointNodeId: '',
        holdSeconds: 0,
        lookAtMode: 'viewPoint',
        lookAtNodeId: null,
      },
      {
        viewPointNodeId: '',
        holdSeconds: 0,
        lookAtMode: 'viewPoint',
        lookAtNodeId: null,
      },
    ],
    segments: [
      {
        durationSeconds: CAMERA_SHOT_DEFAULT_SEGMENT_DURATION_SECONDS,
        easing: 'cubicInOut',
        customBezier: null,
        pathMode: 'autoSmooth',
        startControlOffset: { x: 0, y: 0, z: 0 },
        endControlOffset: { x: 0, y: 0, z: 0 },
      },
    ],
    opening: {
      mode: 'cut',
      durationSeconds: CAMERA_SHOT_DEFAULT_OPENING_DURATION_SECONDS,
      easing: 'cubicInOut',
    },
    playbackRate: 1,
    repeatCount: 0,
    yoyo: false,
    waitForCompletion: true,
    endPolicy: 'restorePrevious',
    timeWarp: {
      enabled: false,
      cubicBezier: null,
    },
    shake: normalizeShake(null),
  }
}

export function normalizeCameraShotBehaviorParams(
  value: Partial<CameraShotBehaviorParams> | null | undefined,
): CameraShotBehaviorParams {
  const sourceKeyframes = Array.isArray(value?.keyframes)
    ? value.keyframes.slice(0, CAMERA_SHOT_MAX_KEYFRAMES)
    : []
  const keyframes = sourceKeyframes.length
    ? sourceKeyframes.map(normalizeKeyframe)
    : createDefaultCameraShotBehaviorParams().keyframes
  const expectedSegments = Math.max(0, keyframes.length - 1)
  const sourceSegments = Array.isArray(value?.segments) ? value.segments : []
  const segments = Array.from({ length: expectedSegments }, (_, index) => (
    normalizeSegment(sourceSegments[index])
  ))
  const timeWarpCandidate = value?.timeWarp && typeof value.timeWarp === 'object'
    ? value.timeWarp
    : null
  return {
    keyframes,
    segments,
    opening: normalizeOpening(value?.opening),
    playbackRate: normalizeClampedNumber(
      value?.playbackRate,
      1,
      CAMERA_SHOT_MIN_PLAYBACK_RATE,
      CAMERA_SHOT_MAX_PLAYBACK_RATE,
    ),
    repeatCount: Math.trunc(normalizeClampedNumber(
      value?.repeatCount,
      0,
      CAMERA_SHOT_MIN_REPEATS,
      CAMERA_SHOT_MAX_REPEATS,
    )),
    yoyo: value?.yoyo === true,
    waitForCompletion: value?.waitForCompletion !== false,
    endPolicy: normalizeCameraShotEndPolicy(value?.endPolicy),
    timeWarp: {
      enabled: timeWarpCandidate?.enabled === true,
      cubicBezier: normalizeCubicBezier(timeWarpCandidate?.cubicBezier),
    },
    shake: normalizeShake(value?.shake),
  }
}

export function cloneCameraShotBehaviorParams(
  params: CameraShotBehaviorParams,
): CameraShotBehaviorParams {
  return normalizeCameraShotBehaviorParams({
    ...params,
    keyframes: params.keyframes.map((keyframe) => ({ ...keyframe })),
    segments: params.segments.map((segment) => ({
      ...segment,
      customBezier: segment.customBezier ? [...segment.customBezier] : null,
      startControlOffset: { ...segment.startControlOffset },
      endControlOffset: { ...segment.endControlOffset },
    })),
    opening: { ...params.opening },
    timeWarp: {
      ...params.timeWarp,
      cubicBezier: params.timeWarp.cubicBezier ? [...params.timeWarp.cubicBezier] : null,
    },
    shake: { ...params.shake },
  })
}

export function measureCameraShotDurationSeconds(
  value: Partial<CameraShotBehaviorParams> | null | undefined,
): number {
  const params = normalizeCameraShotBehaviorParams(value)
  const openingDuration = params.opening.mode === 'transition'
    ? params.opening.durationSeconds
    : 0
  const cycleDuration = params.keyframes.reduce((total, keyframe) => (
    total + keyframe.holdSeconds
  ), 0) + params.segments.reduce((total, segment) => (
    total + segment.durationSeconds
  ), 0)
  return openingDuration + cycleDuration * (params.repeatCount + 1)
}

export interface CameraShotPose {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  target: THREE.Vector3
  fov: number
  near: number
  far: number
  zoom: number
}

export interface CameraShotSample extends CameraShotPose {
  progress: number
  finished: boolean
}

export interface CameraShotSamplerDependencies {
  resolveViewPoint: (nodeId: string) => CameraShotPose | null
  resolveLookAtNode: (nodeId: string) => THREE.Vector3 | null
  startPose: CameraShotPose
}

export interface CameraShotTimeline {
  readonly totalDurationSeconds: number
  readonly hasValidGeometry: boolean
  sampleAt(elapsedSeconds: number): CameraShotSample
}

const scratchQuaternion = new THREE.Quaternion()
const scratchMatrix = new THREE.Matrix4()
const scratchPosition = new THREE.Vector3()
const scratchTarget = new THREE.Vector3()
const scratchUp = new THREE.Vector3(0, 1, 0)
const scratchBezierSample = new THREE.Vector3()
const scratchPrevious = new THREE.Vector3()
const scratchNext = new THREE.Vector3()
const scratchEuler = new THREE.Euler(0, 0, 0, 'YXZ')
const scratchShakeQuaternion = new THREE.Quaternion()
const scratchLookAt = new THREE.Vector3()

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function solveCubicBezierParameter(
  progress: number,
  x1: number,
  x2: number,
): number {
  const targetX = clamp01(progress)
  let lower = 0
  let upper = 1
  let parameter = targetX
  for (let iteration = 0; iteration < 8; iteration += 1) {
    const inverse = 1 - parameter
    const x = 3 * inverse * inverse * parameter * x1
      + 3 * inverse * parameter * parameter * x2
      + parameter * parameter * parameter
    if (Math.abs(x - targetX) < 1e-5) {
      return parameter
    }
    if (x < targetX) {
      lower = parameter
    } else {
      upper = parameter
    }
    parameter = (lower + upper) * 0.5
  }
  return parameter
}

export function applyCameraShotBezierEase(
  progress: number,
  bezier: CubicBezierValue | null | undefined,
): number {
  if (!bezier) {
    return clamp01(progress)
  }
  const [x1, y1, x2, y2] = bezier
  const parameter = solveCubicBezierParameter(progress, x1, x2)
  const inverse = 1 - parameter
  return 3 * inverse * inverse * parameter * y1
    + 3 * inverse * parameter * parameter * y2
    + parameter * parameter * parameter
}

export function easeCameraShotProgress(
  progress: number,
  easing: CameraShotEasing,
  customBezier: CubicBezierValue | null,
): number {
  const clamped = clamp01(progress)
  if (easing === 'custom') {
    return applyCameraShotBezierEase(clamped, customBezier)
  }
  return EASING_FUNCTIONS[easing](clamped)
}

function resolvePoseQuaternion(
  pose: CameraShotPose,
  lookAtMode: CameraShotLookAtMode,
  lookAtNodeId: string | null,
  deps: CameraShotSamplerDependencies,
  out: THREE.Quaternion,
): THREE.Quaternion {
  if (lookAtMode === 'node' && lookAtNodeId) {
    const target = deps.resolveLookAtNode(lookAtNodeId)
    if (target && target.distanceToSquared(pose.position) > 1e-8) {
      scratchMatrix.lookAt(pose.position, target, scratchUp.set(0, 1, 0))
      return out.setFromRotationMatrix(scratchMatrix).normalize()
    }
  }
  return out.copy(pose.quaternion).normalize()
}

function cubicBezierPosition(
  start: THREE.Vector3,
  startControl: THREE.Vector3,
  endControl: THREE.Vector3,
  end: THREE.Vector3,
  progress: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const inverse = 1 - progress
  out.copy(start).multiplyScalar(inverse * inverse * inverse)
  out.addScaledVector(startControl, 3 * inverse * inverse * progress)
  out.addScaledVector(endControl, 3 * inverse * progress * progress)
  out.addScaledVector(end, progress * progress * progress)
  return out
}

function sampleCubicBezierByArcLength(
  start: THREE.Vector3,
  startControl: THREE.Vector3,
  endControl: THREE.Vector3,
  end: THREE.Vector3,
  progress: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const target = clamp01(progress)
  if (target <= 0) {
    return out.copy(start)
  }
  if (target >= 1) {
    return out.copy(end)
  }
  const samples = 20
  let previous = cubicBezierPosition(start, startControl, endControl, end, 0, scratchBezierSample)
  let totalLength = 0
  const lengths = [0]
  scratchPrevious.copy(previous)
  for (let index = 1; index <= samples; index += 1) {
    previous = cubicBezierPosition(
      start,
      startControl,
      endControl,
      end,
      index / samples,
      scratchBezierSample,
    )
    totalLength += scratchPrevious.distanceTo(previous)
    lengths.push(totalLength)
    scratchPrevious.copy(previous)
  }
  if (totalLength <= 1e-8) {
    return out.copy(start).lerp(end, target)
  }
  const targetLength = totalLength * target
  let upper = 1
  while (upper < lengths.length - 1 && lengths[upper]! < targetLength) {
    upper += 1
  }
  const lower = Math.max(0, upper - 1)
  const lowerLength = lengths[lower]!
  const upperLength = lengths[upper]!
  const span = Math.max(1e-8, upperLength - lowerLength)
  const local = (targetLength - lowerLength) / span
  const parameter = (lower + local) / samples
  return cubicBezierPosition(start, startControl, endControl, end, parameter, out)
}

function catmullRomPosition(
  previous: THREE.Vector3,
  start: THREE.Vector3,
  end: THREE.Vector3,
  next: THREE.Vector3,
  progress: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const t = clamp01(progress)
  const t2 = t * t
  const t3 = t2 * t
  out.set(0, 0, 0)
  out.addScaledVector(previous, -0.5 * t + t2 - 0.5 * t3)
  out.addScaledVector(start, 1 - 2.5 * t2 + 1.5 * t3)
  out.addScaledVector(end, 0.5 * t + 2 * t2 - 1.5 * t3)
  out.addScaledVector(next, -0.5 * t2 + 0.5 * t3)
  return out
}

function resolveCameraShotShake(
  shake: CameraShotShakeParams,
  elapsedSeconds: number,
  cycleElapsedSeconds: number,
  position: THREE.Vector3,
  quaternion: THREE.Quaternion,
): void {
  if (shake.preset === 'none'
    || (shake.positionAmplitudeMeters <= 0 && shake.rotationAmplitudeDegrees <= 0)) {
    return
  }
  const envelope = shake.decaySeconds > 0
    ? Math.exp(-cycleElapsedSeconds / shake.decaySeconds)
    : 1
  const phase = shake.seed * 0.917
  const omega = Math.PI * 2 * shake.frequencyHz
  const t = elapsedSeconds
  position.x += Math.sin(t * omega + phase) * shake.positionAmplitudeMeters * envelope
  position.y += Math.sin(t * omega * 1.173 + phase + 1.7) * shake.positionAmplitudeMeters * envelope
  position.z += Math.sin(t * omega * 0.887 + phase + 3.1) * shake.positionAmplitudeMeters * envelope
  const rotationScale = THREE.MathUtils.degToRad(shake.rotationAmplitudeDegrees) * envelope
  scratchEuler.set(
    Math.sin(t * omega * 1.31 + phase + 0.5) * rotationScale,
    Math.sin(t * omega * 0.73 + phase + 2.4) * rotationScale,
    Math.sin(t * omega * 1.07 + phase + 4.2) * rotationScale,
  )
  scratchShakeQuaternion.setFromEuler(scratchEuler)
  quaternion.multiply(scratchShakeQuaternion).normalize()
}

function createSample(out: CameraShotSample): CameraShotSample {
  out.progress = 0
  out.finished = false
  out.position.set(0, 0, 0)
  out.quaternion.identity()
  out.target.set(0, 0, 0)
  out.fov = 60
  out.near = 0.1
  out.far = 5000
  out.zoom = 1
  return out
}

export function createCameraShotTimeline(
  inputParams: CameraShotBehaviorParams,
  deps: CameraShotSamplerDependencies,
): CameraShotTimeline {
  const params = normalizeCameraShotBehaviorParams(inputParams)
  const resolvedKeyframePoses = params.keyframes.map((keyframe) => (
    keyframe.viewPointNodeId ? deps.resolveViewPoint(keyframe.viewPointNodeId) : null
  ))
  const hasValidGeometry = resolvedKeyframePoses.length >= CAMERA_SHOT_MIN_KEYFRAMES
    && resolvedKeyframePoses.every((pose) => pose !== null)
  const holds = params.keyframes.map((keyframe) => keyframe.holdSeconds)
  const segments = params.segments
  const cycleDuration = holds.reduce((total, hold) => total + hold, 0)
    + segments.reduce((total, segment) => total + segment.durationSeconds, 0)
  const openingDuration = params.opening.mode === 'transition'
    ? params.opening.durationSeconds
    : 0
  const safeCycleDuration = Math.max(cycleDuration, 0)
  const totalDurationSeconds = openingDuration + safeCycleDuration * (params.repeatCount + 1)
  const sampleOut = createSample({
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    target: new THREE.Vector3(),
    fov: 60,
    near: 0.1,
    far: 5000,
    zoom: 1,
    progress: 0,
    finished: false,
  })

  function resolveDynamicPose(index: number): CameraShotPose | null {
    const keyframe = params.keyframes[index]
    if (!keyframe?.viewPointNodeId) {
      return null
    }
    return deps.resolveViewPoint(keyframe.viewPointNodeId)
      ?? resolvedKeyframePoses[index]
      ?? null
  }

  function sampleHold(index: number, out: CameraShotSample): void {
    const pose = resolveDynamicPose(index)
    if (!pose) {
      out.position.copy(deps.startPose.position)
      out.quaternion.copy(deps.startPose.quaternion)
      out.target.copy(deps.startPose.target)
      out.fov = deps.startPose.fov
      out.near = deps.startPose.near
      out.far = deps.startPose.far
      out.zoom = deps.startPose.zoom
      return
    }
    const keyframe = params.keyframes[index]!
    out.position.copy(pose.position)
    out.quaternion.copy(pose.quaternion)
    resolvePoseQuaternion(
      pose,
      keyframe.lookAtMode,
      keyframe.lookAtNodeId,
      deps,
      out.quaternion,
    )
    out.target.copy(pose.target)
    out.fov = pose.fov
    out.near = pose.near
    out.far = pose.far
    out.zoom = pose.zoom
  }

  function sampleSegment(index: number, linearProgress: number, out: CameraShotSample): void {
    const segment = segments[index]!
    const startPose = resolveDynamicPose(index)
    const endPose = resolveDynamicPose(index + 1)
    if (!startPose || !endPose) {
      out.finished = true
      return
    }
    const eased = clamp01(easeCameraShotProgress(
      linearProgress,
      segment.easing,
      segment.customBezier,
    ))
    switch (segment.pathMode) {
      case 'linear':
        out.position.lerpVectors(startPose.position, endPose.position, eased)
        break
      case 'bezier':
        scratchPosition.copy(startPose.position).add(scratchPrevious.set(
          segment.startControlOffset.x,
          segment.startControlOffset.y,
          segment.startControlOffset.z,
        ))
        scratchNext.copy(endPose.position).add(scratchPrevious.set(
          segment.endControlOffset.x,
          segment.endControlOffset.y,
          segment.endControlOffset.z,
        ))
        sampleCubicBezierByArcLength(
          startPose.position,
          scratchPosition,
          scratchNext,
          endPose.position,
          eased,
          out.position,
        )
        break
      case 'autoSmooth': {
        const previousPose = resolveDynamicPose(Math.max(0, index - 1))
        const nextPose = resolveDynamicPose(Math.min(params.keyframes.length - 1, index + 2))
        catmullRomPosition(
          previousPose?.position ?? startPose.position,
          startPose.position,
          endPose.position,
          nextPose?.position ?? endPose.position,
          eased,
          out.position,
        )
        break
      }
    }
    const startKeyframe = params.keyframes[index]!
    const endKeyframe = params.keyframes[index + 1]!
    const startQuaternion = resolvePoseQuaternion(
      startPose,
      startKeyframe.lookAtMode,
      startKeyframe.lookAtNodeId,
      deps,
      scratchQuaternion,
    )
    out.quaternion.copy(startQuaternion)
    const endQuaternion = resolvePoseQuaternion(
      endPose,
      endKeyframe.lookAtMode,
      endKeyframe.lookAtNodeId,
      deps,
      scratchQuaternion,
    )
    out.quaternion.slerp(endQuaternion, eased).normalize()
    out.target.copy(startPose.target).lerp(endPose.target, eased)
    if (startKeyframe.lookAtMode === 'node' || endKeyframe.lookAtMode === 'node') {
      const startTarget = startKeyframe.lookAtNodeId
        ? deps.resolveLookAtNode(startKeyframe.lookAtNodeId)
        : startPose.target
      const endTarget = endKeyframe.lookAtNodeId
        ? deps.resolveLookAtNode(endKeyframe.lookAtNodeId)
        : endPose.target
      if (startTarget && endTarget) {
        scratchLookAt.copy(startTarget).lerp(endTarget, eased)
        scratchMatrix.lookAt(out.position, scratchLookAt, scratchUp.set(0, 1, 0))
        out.quaternion.setFromRotationMatrix(scratchMatrix).normalize()
        out.target.copy(scratchLookAt)
      }
    }
    out.fov = THREE.MathUtils.lerp(startPose.fov, endPose.fov, eased)
    out.near = THREE.MathUtils.lerp(startPose.near, endPose.near, eased)
    out.far = Math.max(
      out.near + 1e-3,
      THREE.MathUtils.lerp(startPose.far, endPose.far, eased),
    )
    out.zoom = THREE.MathUtils.lerp(startPose.zoom, endPose.zoom, eased)
  }

  function sampleCycle(cycleTime: number, out: CameraShotSample): void {
    let cursor = 0
    const holdStart = holds[0] ?? 0
    if (cycleTime <= holdStart) {
      sampleHold(0, out)
      return
    }
    cursor += holdStart
    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index]!
      if (cycleTime <= cursor + segment.durationSeconds) {
        const local = segment.durationSeconds > 0
          ? (cycleTime - cursor) / segment.durationSeconds
          : 1
        sampleSegment(index, local, out)
        return
      }
      cursor += segment.durationSeconds
      const hold = holds[index + 1] ?? 0
      if (cycleTime <= cursor + hold) {
        sampleHold(index + 1, out)
        return
      }
      cursor += hold
    }
    sampleHold(params.keyframes.length - 1, out)
  }

  return {
    totalDurationSeconds,
    hasValidGeometry,
    sampleAt(elapsedSeconds: number): CameraShotSample {
      const playbackTime = Math.max(0, elapsedSeconds) * params.playbackRate
      const clampedTotal = Math.max(totalDurationSeconds, 1e-6)
      const finished = playbackTime >= totalDurationSeconds
      const progress = clamp01(playbackTime / clampedTotal)
      if (!hasValidGeometry) {
        sampleOut.position.copy(deps.startPose.position)
        sampleOut.quaternion.copy(deps.startPose.quaternion)
        sampleOut.target.copy(deps.startPose.target)
        sampleOut.fov = deps.startPose.fov
        sampleOut.near = deps.startPose.near
        sampleOut.far = deps.startPose.far
        sampleOut.zoom = deps.startPose.zoom
        sampleOut.progress = progress
        sampleOut.finished = true
        return sampleOut
      }
      if (openingDuration > 0 && playbackTime < openingDuration) {
        const openingProgress = clamp01(playbackTime / Math.max(openingDuration, 1e-6))
        const eased = clamp01(easeCameraShotProgress(
          openingProgress,
          params.opening.easing,
          null,
        ))
        sampleHold(0, sampleOut)
        scratchPosition.copy(sampleOut.position)
        sampleOut.position.lerpVectors(deps.startPose.position, scratchPosition, eased)
        scratchTarget.copy(sampleOut.target)
        sampleOut.target.lerpVectors(deps.startPose.target, scratchTarget, eased)
        sampleOut.fov = THREE.MathUtils.lerp(deps.startPose.fov, sampleOut.fov, eased)
        sampleOut.near = THREE.MathUtils.lerp(deps.startPose.near, sampleOut.near, eased)
        sampleOut.far = Math.max(
          sampleOut.near + 1e-3,
          THREE.MathUtils.lerp(deps.startPose.far, sampleOut.far, eased),
        )
        sampleOut.zoom = THREE.MathUtils.lerp(deps.startPose.zoom, sampleOut.zoom, eased)
        scratchQuaternion.copy(deps.startPose.quaternion)
        sampleOut.quaternion.slerp(scratchQuaternion, 1 - eased).normalize()
        sampleOut.progress = progress
        sampleOut.finished = false
        return sampleOut
      }
      const coreTime = Math.max(0, playbackTime - openingDuration)
      const cycleDurationSafe = Math.max(safeCycleDuration, 1e-6)
      const cycleIndex = finished
        ? params.repeatCount
        : Math.floor(coreTime / cycleDurationSafe)
      const cycleElapsed = finished
        ? cycleDurationSafe
        : coreTime - cycleIndex * cycleDurationSafe
      const reversed = params.yoyo && cycleIndex % 2 === 1
      let mappedCycleTime = reversed ? cycleDurationSafe - cycleElapsed : cycleElapsed
      if (params.timeWarp.enabled && params.timeWarp.cubicBezier) {
        const cycleProgress = clamp01(mappedCycleTime / cycleDurationSafe)
        mappedCycleTime = applyCameraShotBezierEase(
          cycleProgress,
          params.timeWarp.cubicBezier,
        ) * cycleDurationSafe
      }
      sampleCycle(mappedCycleTime, sampleOut)
      resolveCameraShotShake(
        params.shake,
        playbackTime,
        cycleElapsed,
        sampleOut.position,
        sampleOut.quaternion,
      )
      sampleOut.progress = finished ? 1 : progress
      sampleOut.finished = finished
      return sampleOut
    },
  }
}
