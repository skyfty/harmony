import * as THREE from 'three'
import type { MoveToSubjectType } from './moveToRuntime'
import type {
  CameraFollowState,
  FollowCameraMotionState,
} from '../followCameraController'

/**
 * Runtime snapshots of a controllable subject pose, captured before a Move To
 * mutates that subject. Watch can consume these snapshots when the viewer
 * leaves the watch (photo) state to put the character back where it stood.
 *
 * The store is intentionally provider agnostic: any future Watch restore
 * source (fixed pose, referenced node, named property, ...) can either record
 * into the same store or resolve a pose on its own.
 */
export type WatchRestorePoseSnapshot = {
  subjectType: MoveToSubjectType
  subjectNodeId: string | null
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  /**
   * Camera view captured before Move To. When Watch leaves with
   * `moveToPreviousPose`, this is the final view the camera should reach,
   * avoiding a second snap after the restored subject is synchronized.
   */
  camera?: WatchRestoreCameraPoseSnapshot
  /**
   * Follow-camera runtime that was active before Move To. Restoring only the
   * camera pose is insufficient: a cold follow update can immediately replace
   * it with a closer obstacle-avoidance pose.
   */
  followCamera?: WatchRestoreFollowCameraContinuitySnapshot
  /** Temporary offset that may be cleared while the camera is owned by a shot. */
  cameraOffset?: WatchRestoreCameraOffsetSnapshot
}

export type WatchRestoreCameraProjection = {
  fov: number
  near: number
  far: number
  zoom: number
}

export type WatchRestoreCameraPoseSnapshot = {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  up: THREE.Vector3
  target: THREE.Vector3
  projection: WatchRestoreCameraProjection
}

export type WatchRestoreFollowCameraStateSnapshot = {
  desiredPosition: THREE.Vector3
  desiredTarget: THREE.Vector3
  currentPosition: THREE.Vector3
  currentTarget: THREE.Vector3
  desiredAnchor: THREE.Vector3
  currentAnchor: THREE.Vector3
  anchorHoldSeconds: number
  lastVelocityDirection: THREE.Vector3
  heading: THREE.Vector3
  initialized: boolean
  localOffset: THREE.Vector3
  hasLocalOffset: boolean
  shouldHoldAnchorForReverse: boolean
  motionDistanceBlend: number
  lookaheadOffset: THREE.Vector3
}

export type WatchRestoreCameraObstacleStateSnapshot = {
  currentDistance: number
  initialized: boolean
  resumeSmoothing: boolean
}

export type WatchRestoreFollowCameraContinuitySnapshot = {
  follow: WatchRestoreFollowCameraStateSnapshot
  obstacle: WatchRestoreCameraObstacleStateSnapshot
}

export type WatchRestoreCameraOffsetSnapshot = {
  distance: number
  height: number
  targetDistance: number
  targetHeight: number
  frontBlend: number
  targetFrontBlend: number
  kind: 'offset' | 'restore'
}

export type WatchRestorePoseStore = {
  snapshots: Map<string, WatchRestorePoseSnapshot>
}

export type WatchSubjectControlLockState = {
  viewMode: 'level' | 'watching'
  hasRestoreSnapshot: boolean
}

/** Key used for camera snapshots, which have no owning node id. */
export const WATCH_RESTORE_CAMERA_SUBJECT_KEY = '__camera__'

/**
 * User control stays disabled for the whole Watch session, including the
 * leave transition, and resumes only after the restore snapshot is cleared.
 */
export function shouldLockWatchSubjectControls(
  state: WatchSubjectControlLockState,
): boolean {
  // A restore snapshot is optional. Camera shots and redundant watch requests
  // may enter watching mode without creating one, while leaving Watch already
  // has a safe fallback to level mode.
  // Vehicle driving and auto-tour also use the shared "watching" camera
  // owner, but they do not start a Watch behavior and create no restore
  // snapshot. Only a real Watch session owns the exclusive photo UI and locks
  // subject controls.
  return state.viewMode === 'watching' && state.hasRestoreSnapshot
}

export function resolveWatchRestorePoseKey(
  subjectType: MoveToSubjectType,
  subjectNodeId: string | null,
): string | null {
  if (subjectType === 'camera') {
    return WATCH_RESTORE_CAMERA_SUBJECT_KEY
  }
  const trimmed = typeof subjectNodeId === 'string' ? subjectNodeId.trim() : ''
  return trimmed.length ? trimmed : null
}

export function createWatchRestorePoseStore(): WatchRestorePoseStore {
  return {
    snapshots: new Map<string, WatchRestorePoseSnapshot>(),
  }
}

function isFiniteVector3(value: THREE.Vector3): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z)
}

function isFiniteQuaternion(value: THREE.Quaternion): boolean {
  return Number.isFinite(value.x)
    && Number.isFinite(value.y)
    && Number.isFinite(value.z)
    && Number.isFinite(value.w)
}

function cloneVector3(value: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3(value.x, value.y, value.z)
}

function cloneFollowCameraState(
  value: WatchRestoreFollowCameraStateSnapshot,
): WatchRestoreFollowCameraStateSnapshot {
  return {
    desiredPosition: cloneVector3(value.desiredPosition),
    desiredTarget: cloneVector3(value.desiredTarget),
    currentPosition: cloneVector3(value.currentPosition),
    currentTarget: cloneVector3(value.currentTarget),
    desiredAnchor: cloneVector3(value.desiredAnchor),
    currentAnchor: cloneVector3(value.currentAnchor),
    anchorHoldSeconds: value.anchorHoldSeconds,
    lastVelocityDirection: cloneVector3(value.lastVelocityDirection),
    heading: cloneVector3(value.heading),
    initialized: value.initialized,
    localOffset: cloneVector3(value.localOffset),
    hasLocalOffset: value.hasLocalOffset,
    shouldHoldAnchorForReverse: value.shouldHoldAnchorForReverse,
    motionDistanceBlend: value.motionDistanceBlend,
    lookaheadOffset: cloneVector3(value.lookaheadOffset),
  }
}

function isFiniteFollowCameraState(
  value: WatchRestoreFollowCameraStateSnapshot,
): boolean {
  return value.initialized
    && isFiniteVector3(value.desiredPosition)
    && isFiniteVector3(value.desiredTarget)
    && isFiniteVector3(value.currentPosition)
    && isFiniteVector3(value.currentTarget)
    && isFiniteVector3(value.desiredAnchor)
    && isFiniteVector3(value.currentAnchor)
    && Number.isFinite(value.anchorHoldSeconds)
    && isFiniteVector3(value.lastVelocityDirection)
    && isFiniteVector3(value.heading)
    && value.heading.lengthSq() > 1e-8
    && isFiniteVector3(value.localOffset)
    && typeof value.hasLocalOffset === 'boolean'
    && typeof value.shouldHoldAnchorForReverse === 'boolean'
    && Number.isFinite(value.motionDistanceBlend)
    && isFiniteVector3(value.lookaheadOffset)
}

function cloneCameraObstacleState(
  value: WatchRestoreCameraObstacleStateSnapshot,
): WatchRestoreCameraObstacleStateSnapshot {
  return {
    currentDistance: value.currentDistance,
    initialized: value.initialized,
    resumeSmoothing: value.resumeSmoothing,
  }
}

function isFiniteCameraObstacleState(
  value: WatchRestoreCameraObstacleStateSnapshot,
): boolean {
  return value.initialized
    && Number.isFinite(value.currentDistance)
    && value.currentDistance >= 0
    && typeof value.resumeSmoothing === 'boolean'
}

function cloneFollowCameraContinuity(
  value: WatchRestoreFollowCameraContinuitySnapshot,
): WatchRestoreFollowCameraContinuitySnapshot | undefined {
  if (!isFiniteFollowCameraState(value.follow) || !isFiniteCameraObstacleState(value.obstacle)) {
    return undefined
  }
  return {
    follow: cloneFollowCameraState(value.follow),
    obstacle: cloneCameraObstacleState(value.obstacle),
  }
}

function cloneCameraOffset(
  value: WatchRestoreCameraOffsetSnapshot,
): WatchRestoreCameraOffsetSnapshot | undefined {
  if (
    !Number.isFinite(value.distance)
    || !Number.isFinite(value.height)
    || !Number.isFinite(value.targetDistance)
    || !Number.isFinite(value.targetHeight)
    || !Number.isFinite(value.frontBlend)
    || !Number.isFinite(value.targetFrontBlend)
    || (value.kind !== 'offset' && value.kind !== 'restore')
  ) {
    return undefined
  }
  return { ...value }
}

function cloneCameraPose(
  value: WatchRestoreCameraPoseSnapshot | undefined,
): WatchRestoreCameraPoseSnapshot | undefined {
  if (!value) {
    return undefined
  }
  const { position, quaternion, up, target, projection } = value
  if (
    !isFiniteVector3(position)
    || !isFiniteQuaternion(quaternion)
    || !isFiniteVector3(up)
    || !isFiniteVector3(target)
    || !Number.isFinite(projection.fov)
    || !Number.isFinite(projection.near)
    || !Number.isFinite(projection.far)
    || !Number.isFinite(projection.zoom)
  ) {
    return undefined
  }
  return {
    position: position.clone(),
    quaternion: quaternion.clone(),
    up: up.clone(),
    target: target.clone(),
    projection: { ...projection },
  }
}

/**
 * Record (overwrite) the restore pose for a subject. Snapshots without a
 * resolvable key or with non-finite values are ignored so a failed capture can
 * never teleport the subject on a later leave.
 */
export function recordWatchRestorePose(
  store: WatchRestorePoseStore,
  snapshot: WatchRestorePoseSnapshot,
): boolean {
  const key = resolveWatchRestorePoseKey(snapshot.subjectType, snapshot.subjectNodeId)
  if (!key) {
    return false
  }
  const { position, quaternion } = snapshot
  if (!isFiniteVector3(position) || !isFiniteQuaternion(quaternion)) {
    return false
  }
  const camera = cloneCameraPose(snapshot.camera)
  const followCamera = snapshot.followCamera
    ? cloneFollowCameraContinuity(snapshot.followCamera)
    : undefined
  const cameraOffset = snapshot.cameraOffset
    ? cloneCameraOffset(snapshot.cameraOffset)
    : undefined
  store.snapshots.set(key, {
    subjectType: snapshot.subjectType,
    subjectNodeId: snapshot.subjectNodeId,
    position: position.clone(),
    quaternion: quaternion.clone(),
    ...(camera ? { camera } : {}),
    ...(followCamera ? { followCamera } : {}),
    ...(cameraOffset ? { cameraOffset } : {}),
  })
  return true
}

export function resolveWatchRestorePose(
  store: WatchRestorePoseStore,
  subjectType: MoveToSubjectType,
  subjectNodeId: string | null,
): WatchRestorePoseSnapshot | null {
  const key = resolveWatchRestorePoseKey(subjectType, subjectNodeId)
  if (!key) {
    return null
  }
  return store.snapshots.get(key) ?? null
}

/** Read and drop the snapshot so a restore only ever runs once per capture. */
export function consumeWatchRestorePose(
  store: WatchRestorePoseStore,
  subjectType: MoveToSubjectType,
  subjectNodeId: string | null,
): WatchRestorePoseSnapshot | null {
  const key = resolveWatchRestorePoseKey(subjectType, subjectNodeId)
  if (!key) {
    return null
  }
  const snapshot = store.snapshots.get(key) ?? null
  if (snapshot) {
    store.snapshots.delete(key)
  }
  return snapshot
}

export function clearWatchRestorePoseStore(store: WatchRestorePoseStore): void {
  store.snapshots.clear()
}

/**
 * Capture the live character follow state before Move To changes the subject.
 * Stored objects are cloned so later render frames cannot mutate the snapshot.
 */
export function captureWatchRestoreFollowCameraContinuity(
  follow: CameraFollowState,
  obstacle: WatchRestoreCameraObstacleStateSnapshot,
): WatchRestoreFollowCameraContinuitySnapshot | null {
  if (!follow.initialized || !isFiniteCameraObstacleState(obstacle)) {
    return null
  }
  const snapshot: WatchRestoreFollowCameraContinuitySnapshot = {
    follow: cloneFollowCameraState(follow),
    obstacle: cloneCameraObstacleState(obstacle),
  }
  return isFiniteFollowCameraState(snapshot.follow) ? snapshot : null
}

/**
 * Reapply a captured follow state after teleporting the character. Motion is
 * deliberately reset to neutral: velocity measured around the photo target
 * must not be carried back to the restored position. The first ordinary
 * follow update can then continue smoothly from this valid state instead of
 * doing a cold, immediate initialization over the restored camera pose.
 */
export function restoreWatchFollowCameraContinuity(
  snapshot: WatchRestoreFollowCameraContinuitySnapshot,
  follow: CameraFollowState,
  motion: FollowCameraMotionState,
): boolean {
  if (!isFiniteFollowCameraState(snapshot.follow) || !isFiniteCameraObstacleState(snapshot.obstacle)) {
    return false
  }
  const savedFollow = snapshot.follow
  follow.desiredPosition.copy(savedFollow.desiredPosition)
  follow.desiredTarget.copy(savedFollow.desiredTarget)
  follow.currentPosition.copy(savedFollow.currentPosition)
  follow.currentTarget.copy(savedFollow.currentTarget)
  follow.desiredAnchor.copy(savedFollow.desiredAnchor)
  follow.currentAnchor.copy(savedFollow.currentAnchor)
  follow.anchorHoldSeconds = savedFollow.anchorHoldSeconds
  follow.lastVelocityDirection.copy(savedFollow.lastVelocityDirection)
  follow.heading.copy(savedFollow.heading).normalize()
  follow.initialized = true
  follow.localOffset.copy(savedFollow.localOffset)
  follow.hasLocalOffset = savedFollow.hasLocalOffset
  follow.shouldHoldAnchorForReverse = savedFollow.shouldHoldAnchorForReverse
  follow.motionDistanceBlend = savedFollow.motionDistanceBlend
  follow.lookaheadOffset.copy(savedFollow.lookaheadOffset)

  motion.velocity.set(0, 0, 0)
  motion.velocityScratch.set(0, 0, 0)
  motion.lastAnchor.set(0, 0, 0)
  motion.hasSample = false
  return true
}

export function resolveWatchRestoreObstacleState(
  snapshot: WatchRestoreFollowCameraContinuitySnapshot,
): WatchRestoreCameraObstacleStateSnapshot | null {
  if (!isFiniteCameraObstacleState(snapshot.obstacle)) {
    return null
  }
  return cloneCameraObstacleState(snapshot.obstacle)
}
