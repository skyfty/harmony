import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  FollowCameraController,
  createBackFollowCameraTuning,
  createCameraFollowState,
  createFollowCameraMotionState,
  shouldHoldFollowHeadingForCameraRelativeInput,
  updateBackFollowCamera,
} from '@schema/motion'

function distanceFromPrevious(previous: THREE.Vector3, current: THREE.Vector3): number {
  return current.distanceTo(previous)
}

describe('follow camera stability', () => {
  it('holds the follow heading for rear-hemisphere camera-relative input', () => {
    const cameraForward = new THREE.Vector3(0, 0, 1)

    expect(shouldHoldFollowHeadingForCameraRelativeInput(cameraForward, Math.PI)).toBe(true)
    expect(shouldHoldFollowHeadingForCameraRelativeInput(
      cameraForward,
      THREE.MathUtils.degToRad(135),
    )).toBe(true)
    expect(shouldHoldFollowHeadingForCameraRelativeInput(
      cameraForward,
      THREE.MathUtils.degToRad(90),
    )).toBe(false)
    expect(shouldHoldFollowHeadingForCameraRelativeInput(
      cameraForward,
      THREE.MathUtils.degToRad(-45),
    )).toBe(false)
  })

  it('bounds camera translation and aim response after an actor teleport', () => {
    const camera = new THREE.PerspectiveCamera(60, 0.47, 0.1, 1000)
    const controls = {
      target: new THREE.Vector3(),
      enabled: true,
      update: () => undefined,
    }
    const follow = createCameraFollowState()
    const motion = createFollowCameraMotionState()
    const controller = new FollowCameraController()
    const anchor = new THREE.Vector3()
    const forward = new THREE.Vector3(0, 0, -1)
    const tuning = createBackFollowCameraTuning({
      positionLerpSpeed: 10,
      targetLerpSpeed: 8,
      positionMaxSpeedMps: 12,
      targetMaxSpeedMps: 18,
    })
    const update = (deltaSeconds: number, immediate = false): void => {
      updateBackFollowCamera({
        controller,
        motion,
        follow,
        placement: {
          distance: 5.1,
          heightOffset: 3.4,
          targetLift: 0.5,
          targetForward: 3,
        },
        anchorWorld: anchor,
        desiredForwardWorld: forward,
        deltaSeconds,
        ctx: { camera, mapControls: controls },
        tuning,
        worldUp: new THREE.Vector3(0, 1, 0),
        followForwardPitch: true,
        immediate,
      })
    }

    update(1 / 60, true)
    for (let frame = 0; frame < 30; frame += 1) {
      anchor.z -= 3 / 60
      update(1 / 60)
    }

    const previousCamera = camera.position.clone()
    const previousTarget = controls.target.clone()

    // A collision behavior teleported the actor several metres and turned it
    // to face the camera in one frame.
    anchor.add(new THREE.Vector3(2.4, 0, -7))
    forward.set(0.8, 0, 0.6)
    const deltaSeconds = 1 / 60
    update(deltaSeconds)

    expect(distanceFromPrevious(previousCamera, camera.position))
      .toBeLessThanOrEqual(12 * deltaSeconds + 1e-6)
    expect(distanceFromPrevious(previousTarget, controls.target))
      .toBeLessThanOrEqual(18 * deltaSeconds + 1e-6)

    for (let frame = 0; frame < 120; frame += 1) {
      update(deltaSeconds)
    }
    expect(camera.position.distanceTo(follow.desiredPosition)).toBeLessThan(0.05)
    expect(controls.target.distanceTo(follow.desiredTarget)).toBeLessThan(0.05)
  })
})
