import * as THREE from 'three'
import type { Vector3Like } from '../core'

export type CharacterPoseLockRegistration = {
  token: string
  nodeId: string
  /** Optional live anchor. Without it, the supplied fallback pose is retained. */
  anchorObject?: THREE.Object3D | null
  fallbackPosition: THREE.Vector3
  fallbackQuaternion: THREE.Quaternion
  /** Applied in anchor-local space. */
  poseOffset?: Vector3Like | null
  /** Optional alignment applied after the anchor rotation. */
  orientationOffset?: THREE.Quaternion | null
  applyWorldPose: (position: THREE.Vector3, quaternion: THREE.Quaternion) => void
}

type CharacterPoseLockEntry = CharacterPoseLockRegistration & {
  storedPosition: THREE.Vector3
  storedQuaternion: THREE.Quaternion
}

const anchorPositionScratch = new THREE.Vector3()
const anchorQuaternionScratch = new THREE.Quaternion()
const poseOffsetScratch = new THREE.Vector3()

function resolveEntryWorldPose(
  entry: CharacterPoseLockEntry,
  position: THREE.Vector3,
  quaternion: THREE.Quaternion,
): boolean {
  if (entry.anchorObject) {
    if (!entry.anchorObject.isObject3D) {
      return false
    }
    entry.anchorObject.updateWorldMatrix(true, false)
    entry.anchorObject.getWorldPosition(anchorPositionScratch)
    entry.anchorObject.getWorldQuaternion(anchorQuaternionScratch)
    position.copy(anchorPositionScratch)
    quaternion.copy(anchorQuaternionScratch)
    if (entry.orientationOffset) {
      quaternion.multiply(entry.orientationOffset)
    }
  } else {
    position.copy(entry.storedPosition)
    quaternion.copy(entry.storedQuaternion)
  }
  if (entry.poseOffset) {
    poseOffsetScratch
      .set(
        Number.isFinite(entry.poseOffset.x) ? entry.poseOffset.x : 0,
        Number.isFinite(entry.poseOffset.y) ? entry.poseOffset.y : 0,
        Number.isFinite(entry.poseOffset.z) ? entry.poseOffset.z : 0,
      )
      .applyQuaternion(quaternion)
    position.add(poseOffsetScratch)
  }
  return true
}

export class CharacterPoseLockRuntime {
  private readonly entriesByToken = new Map<string, CharacterPoseLockEntry>()
  private readonly tokenByNodeId = new Map<string, string>()

  get size(): number {
    return this.entriesByToken.size
  }

  /** True while this node's behavior pose must not be replaced by physics. */
  isNodeLocked(nodeId: string): boolean {
    return this.tokenByNodeId.has(nodeId)
  }

  has(token: string): boolean {
    return this.entriesByToken.has(token)
  }

  acquire(registration: CharacterPoseLockRegistration): boolean {
    if (!registration.token || !registration.nodeId) {
      return false
    }
    this.release(registration.token)
    const existingToken = this.tokenByNodeId.get(registration.nodeId)
    if (existingToken) {
      this.release(existingToken)
    }
    const entry: CharacterPoseLockEntry = {
      ...registration,
      storedPosition: registration.fallbackPosition.clone(),
      storedQuaternion: registration.fallbackQuaternion.clone(),
    }
    const position = new THREE.Vector3()
    const quaternion = new THREE.Quaternion()
    if (!resolveEntryWorldPose(entry, position, quaternion)) {
      return false
    }
    this.entriesByToken.set(entry.token, entry)
    this.tokenByNodeId.set(entry.nodeId, entry.token)
    entry.applyWorldPose(position, quaternion)
    return true
  }

  update(): void {
    const position = new THREE.Vector3()
    const quaternion = new THREE.Quaternion()
    this.entriesByToken.forEach((entry) => {
      if (resolveEntryWorldPose(entry, position, quaternion)) {
        entry.applyWorldPose(position, quaternion)
      }
    })
  }

  release(token: string | null | undefined): void {
    if (!token) {
      return
    }
    const entry = this.entriesByToken.get(token)
    this.entriesByToken.delete(token)
    if (entry && this.tokenByNodeId.get(entry.nodeId) === token) {
      this.tokenByNodeId.delete(entry.nodeId)
    }
  }

  clear(): void {
    this.entriesByToken.clear()
    this.tokenByNodeId.clear()
  }
}
