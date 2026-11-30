import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  createCameraFollowState,
  FollowCameraController,
} from '@schema/motion'
import {
  createControlledNodeMotionRuntime,
} from '@schema/controlledNodeMotionRuntime'

function createInitializedFollowState() {
  const follow = createCameraFollowState()
  follow.initialized = true
  follow.heading.set(1, 0, 0)
  follow.currentPosition.set(5, 4, 0)
  follow.desiredPosition.copy(follow.currentPosition)
  follow.currentTarget.set(0, 1, 0)
  follow.desiredTarget.copy(follow.currentTarget)
  follow.currentAnchor.set(0, 0, 0)
  follow.desiredAnchor.copy(follow.currentAnchor)
  return follow
}

describe('follow camera immediate snap', () => {
  it('applies the destination heading without interpolating from the old heading', () => {
    const camera = new THREE.PerspectiveCamera()
    const follow = createInitializedFollowState()

    const controller = new FollowCameraController()
    controller.update({
      follow,
      placement: {
        distance: 5,
        heightOffset: 2,
        targetLift: 1,
        targetForward: 0,
      },
      anchorWorld: new THREE.Vector3(100, 2, 50),
      desiredForwardWorld: new THREE.Vector3(0, 0, 1),
      deltaSeconds: 1 / 60,
      ctx: { camera },
      immediate: true,
      lockLocalOffset: true,
    })

    expect(follow.heading.distanceTo(new THREE.Vector3(0, 0, 1))).toBeLessThan(1e-6)
    expect(camera.position.distanceTo(new THREE.Vector3(100, 4, 45))).toBeLessThan(1e-6)
  })

  it('keeps heading interpolation for regular follow updates', () => {
    const camera = new THREE.PerspectiveCamera()
    const follow = createInitializedFollowState()

    const controller = new FollowCameraController()
    controller.update({
      follow,
      placement: {
        distance: 5,
        heightOffset: 2,
        targetLift: 1,
        targetForward: 0,
      },
      anchorWorld: new THREE.Vector3(100, 2, 50),
      desiredForwardWorld: new THREE.Vector3(0, 0, 1),
      deltaSeconds: 1 / 60,
      ctx: { camera },
      immediate: false,
      lockLocalOffset: true,
    })

    expect(follow.heading.x).toBeGreaterThan(0)
    expect(follow.heading.z).toBeGreaterThan(0)
  })
})

describe('Move To character telemetry reset', () => {
  it('replaces the pre-teleport window with a zero-velocity target sample', () => {
    const runtime = createControlledNodeMotionRuntime()
    runtime.recordSample('character', {
      position: { x: 0, y: 1, z: 0 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      nowMs: 1_000,
    })

    runtime.clear('character')
    runtime.recordSample('character', {
      position: { x: 80, y: 12, z: 40 },
      quaternion: { x: 0, y: 1, z: 0, w: 0 },
      nowMs: 1_050,
    })

    const telemetry = runtime.get('character')
    expect(telemetry?.worldPosition.toArray()).toEqual([80, 12, 40])
    expect(telemetry?.worldLinearVelocity.lengthSq()).toBe(0)
    expect(telemetry?.worldAngularVelocity.lengthSq()).toBe(0)
  })
})
