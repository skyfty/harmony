import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { CharacterPoseLockRuntime } from '@schema/behaviors/characterPoseLockRuntime'

describe('CharacterPoseLockRuntime', () => {
  it('follows an anchor and applies its local-space offset', () => {
    const runtime = new CharacterPoseLockRuntime()
    const anchor = new THREE.Object3D()
    anchor.position.set(0, 2, 0)
    anchor.rotation.y = Math.PI / 2
    const target = new THREE.Object3D()

    expect(runtime.acquire({
      token: 'seat-lock',
      nodeId: 'character',
      anchorObject: anchor,
      fallbackPosition: new THREE.Vector3(),
      fallbackQuaternion: new THREE.Quaternion(),
      poseOffset: { x: 1, y: -0.137, z: 0 },
      applyWorldPose: (position, quaternion) => {
        target.position.copy(position)
        target.quaternion.copy(quaternion)
      },
    })).toBe(true)
    expect(runtime.isNodeLocked('character')).toBe(true)

    expect(target.position.x).toBeCloseTo(0, 5)
    expect(target.position.y).toBeCloseTo(1.863, 5)
    expect(target.position.z).toBeCloseTo(-1, 5)

    anchor.position.set(5, 3, 4)
    runtime.update()
    runtime.update()
    runtime.update()
    expect(target.position.x).toBeCloseTo(5, 5)
    expect(target.position.y).toBeCloseTo(2.863, 5)
    expect(target.position.z).toBeCloseTo(3, 5)

    runtime.release('seat-lock')
    expect(runtime.isNodeLocked('character')).toBe(false)
    anchor.position.set(100, 100, 100)
    runtime.update()
    expect(target.position.x).toBeCloseTo(5, 5)
    expect(runtime.size).toBe(0)
  })

  it('retains the captured pose when no anchor node is configured', () => {
    const runtime = new CharacterPoseLockRuntime()
    const target = new THREE.Object3D()
    const fallbackQuaternion = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      Math.PI / 2,
    )

    runtime.acquire({
      token: 'current-pose',
      nodeId: 'character',
      fallbackPosition: new THREE.Vector3(2, 3, 4),
      fallbackQuaternion,
      poseOffset: { x: 0, y: -0.2, z: 1 },
      applyWorldPose: (position, quaternion) => {
        target.position.copy(position)
        target.quaternion.copy(quaternion)
      },
    })

    expect(target.position.x).toBeCloseTo(3, 5)
    expect(target.position.y).toBeCloseTo(2.8, 5)
    expect(target.position.z).toBeCloseTo(4, 5)
    expect(target.quaternion.angleTo(fallbackQuaternion)).toBeCloseTo(0, 5)
  })

  it('replaces an existing lock for the same node and clears its authority', () => {
    const runtime = new CharacterPoseLockRuntime()
    const applyWorldPose = () => {}

    runtime.acquire({
      token: 'first-lock',
      nodeId: 'character',
      fallbackPosition: new THREE.Vector3(1, 2, 3),
      fallbackQuaternion: new THREE.Quaternion(),
      applyWorldPose,
    })
    runtime.acquire({
      token: 'second-lock',
      nodeId: 'character',
      fallbackPosition: new THREE.Vector3(4, 5, 6),
      fallbackQuaternion: new THREE.Quaternion(),
      applyWorldPose,
    })

    expect(runtime.has('first-lock')).toBe(false)
    expect(runtime.has('second-lock')).toBe(true)
    expect(runtime.isNodeLocked('character')).toBe(true)

    runtime.clear()
    expect(runtime.isNodeLocked('character')).toBe(false)
    expect(runtime.size).toBe(0)
  })

  it('keeps pose authority across physics frames and resumes after release', () => {
    const runtime = new CharacterPoseLockRuntime()
    const anchor = new THREE.Object3D()
    const target = new THREE.Object3D()
    anchor.position.set(0, 2, 0)

    runtime.acquire({
      token: 'seat-lock',
      nodeId: 'character',
      anchorObject: anchor,
      fallbackPosition: new THREE.Vector3(),
      fallbackQuaternion: new THREE.Quaternion(),
      poseOffset: { x: 0, y: -0.137, z: 0 },
      applyWorldPose: (position, quaternion) => {
        target.position.copy(position)
        target.quaternion.copy(quaternion)
      },
    })

    const applyPhysicsFrame = (y: number) => {
      if (!runtime.isNodeLocked('character')) {
        target.position.y = y
      }
    }

    applyPhysicsFrame(2.8)
    applyPhysicsFrame(3.1)
    applyPhysicsFrame(3.4)
    expect(target.position.y).toBeCloseTo(1.863, 5)

    runtime.release('seat-lock')
    applyPhysicsFrame(3.8)
    expect(target.position.y).toBeCloseTo(3.8, 5)
  })
})
