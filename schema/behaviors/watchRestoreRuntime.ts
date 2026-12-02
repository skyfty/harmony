import * as THREE from 'three'
import type { MoveToSubjectType } from './moveToRuntime'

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
  store.snapshots.set(key, {
    subjectType: snapshot.subjectType,
    subjectNodeId: snapshot.subjectNodeId,
    position: position.clone(),
    quaternion: quaternion.clone(),
    ...(camera ? { camera } : {}),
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
