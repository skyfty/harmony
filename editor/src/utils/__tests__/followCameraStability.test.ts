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

function projectActorCenter(
  camera: THREE.PerspectiveCamera,
  anchor: THREE.Vector3,
): THREE.Vector3 {
  camera.updateWorldMatrix(true, false)
  return new THREE.Vector3(anchor.x, anchor.y + 0.85, anchor.z).project(camera)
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

  it.each([
    { fps: 60, horizontalDirection: -1 },
    { fps: 60, horizontalDirection: 1 },
    { fps: 120, horizontalDirection: -1 },
    { fps: 120, horizontalDirection: 1 },
  ])(
    'keeps a diagonal-moving actor stable at $fps FPS with horizontal direction $horizontalDirection',
    ({ fps, horizontalDirection }) => {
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
      const forward = new THREE.Vector3(0, 0, 1)
      const moveDirection = new THREE.Vector3(
        horizontalDirection * Math.SQRT1_2,
        0,
        -Math.SQRT1_2,
      )
      const velocityWorld = moveDirection.clone().multiplyScalar(4.8)
      const tuning = createBackFollowCameraTuning({
        headingLerpSpeed: 1e-4,
        targetLerpSpeed: 0,
        positionLerpSpeed: 0,
        positionMaxSpeedMps: 12,
        targetMaxSpeedMps: 18,
      })
      const deltaSeconds = 1 / fps
      const update = (immediate = false): void => {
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
          velocityWorld,
          deltaSeconds,
          ctx: { camera, mapControls: controls },
          tuning,
          worldUp: new THREE.Vector3(0, 1, 0),
          followForwardPitch: true,
          immediate,
        })
      }

      update(true)
      const initialProjection = projectActorCenter(camera, anchor)
      expect(Math.abs(initialProjection.x)).toBeLessThan(0.02)

      for (let frame = 0; frame < fps * 3; frame += 1) {
        anchor.addScaledVector(moveDirection, velocityWorld.length() * deltaSeconds)
        update()
      }

      const finalProjection = projectActorCenter(camera, anchor)
      expect(Math.abs(finalProjection.x - initialProjection.x)).toBeLessThanOrEqual(0.08)
      expect(Math.abs(finalProjection.x)).toBeLessThanOrEqual(0.08)
      expect(camera.position.distanceTo(follow.desiredPosition)).toBeLessThan(1e-6)
      expect(controls.target.distanceTo(follow.desiredTarget)).toBeLessThan(1e-6)
    },
  )
})
