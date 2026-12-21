import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  captureWatchRestoreFollowCameraContinuity,
  consumeWatchRestorePose,
  createWatchRestorePoseStore,
  recordWatchRestorePose,
  resolveWatchRestoreObstacleState,
  resolveWatchRestorePose,
  restoreWatchFollowCameraContinuity,
} from '@schema/behaviors/watchRestoreRuntime'
import {
  createCameraFollowState,
  createFollowCameraMotionState,
  FollowCameraController,
  resetCameraFollowState,
  resetFollowCameraMotionState,
  SummerAfternoonCameraObstacleConstraint,
} from '@schema/motion'

function createCameraPose() {
  return {
    position: new THREE.Vector3(8, 6, 4),
    quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5),
    up: new THREE.Vector3(0, 1, 0),
    target: new THREE.Vector3(1, 2, 3),
    projection: {
      fov: 55,
      near: 0.1,
      far: 5000,
      zoom: 1,
    },
  }
}

describe('watch restore pose snapshots', () => {
  it('clones the pre-move camera pose with the subject snapshot', () => {
    const store = createWatchRestorePoseStore()
    const camera = createCameraPose()

    expect(recordWatchRestorePose(store, {
      subjectType: 'character',
      subjectNodeId: 'character-1',
      position: new THREE.Vector3(2, 1, 3),
      quaternion: new THREE.Quaternion(),
      camera,
    })).toBe(true)

    camera.position.set(99, 99, 99)
    camera.target.set(99, 99, 99)
    camera.projection.fov = 12

    const stored = resolveWatchRestorePose(store, 'character', 'character-1')
    expect(stored?.camera?.position.toArray()).toEqual([8, 6, 4])
    expect(stored?.camera?.target.toArray()).toEqual([1, 2, 3])
    expect(stored?.camera?.projection.fov).toBe(55)
  })

  it('drops an invalid optional camera pose without blocking subject recovery', () => {
    const store = createWatchRestorePoseStore()
    const camera = createCameraPose()
    camera.projection.fov = Number.NaN

    expect(recordWatchRestorePose(store, {
      subjectType: 'character',
      subjectNodeId: 'character-1',
      position: new THREE.Vector3(2, 1, 3),
      quaternion: new THREE.Quaternion(),
      camera,
    })).toBe(true)

    const stored = resolveWatchRestorePose(store, 'character', 'character-1')
    expect(stored?.position.toArray()).toEqual([2, 1, 3])
    expect(stored?.camera).toBeUndefined()
  })

  it('consumes the subject and camera snapshot together exactly once', () => {
    const store = createWatchRestorePoseStore()
    recordWatchRestorePose(store, {
      subjectType: 'character',
      subjectNodeId: 'character-1',
      position: new THREE.Vector3(2, 1, 3),
      quaternion: new THREE.Quaternion(),
      camera: createCameraPose(),
    })

    const consumed = consumeWatchRestorePose(store, 'character', 'character-1')
    expect(consumed?.camera?.position.toArray()).toEqual([8, 6, 4])
    expect(resolveWatchRestorePose(store, 'character', 'character-1')).toBeNull()
  })
})

describe('watch restore follow camera continuity', () => {
  it('clones the follow state and temporary camera offset into the subject snapshot', () => {
    const store = createWatchRestorePoseStore()
    const follow = createCameraFollowState()
    follow.initialized = true
    follow.heading.set(0, 0, 1)
    follow.currentPosition.set(0, 3, -5)
    follow.currentTarget.set(0, 1, 0)
    follow.localOffset.set(0, 3, -5)
    follow.hasLocalOffset = true
    const obstacle = {
      currentDistance: Math.hypot(5, 2),
      initialized: true,
      resumeSmoothing: false,
    }
    const followCamera = captureWatchRestoreFollowCameraContinuity(follow, obstacle)
    expect(followCamera).not.toBeNull()

    recordWatchRestorePose(store, {
      subjectType: 'character',
      subjectNodeId: 'character-1',
      position: new THREE.Vector3(2, 1, 3),
      quaternion: new THREE.Quaternion(),
      followCamera: followCamera!,
      cameraOffset: {
        distance: 7,
        height: 4,
        targetDistance: 8,
        targetHeight: 4.5,
        frontBlend: 0.25,
        targetFrontBlend: 1,
        kind: 'offset',
      },
    })
    follow.currentPosition.set(99, 99, 99)
    obstacle.currentDistance = 1
    followCamera!.follow.localOffset.set(99, 99, 99)

    const stored = resolveWatchRestorePose(store, 'character', 'character-1')
    expect(stored?.followCamera?.follow.currentPosition.toArray()).toEqual([0, 3, -5])
    expect(stored?.followCamera?.follow.localOffset.toArray()).toEqual([0, 3, -5])
    expect(stored?.followCamera?.obstacle.currentDistance).toBeCloseTo(Math.hypot(5, 2))
    expect(stored?.cameraOffset?.distance).toBe(7)
    expect(stored?.cameraOffset?.targetFrontBlend).toBe(1)
  })

  it('resumes an initialized follow state with neutral teleport velocity', () => {
    const saved = createCameraFollowState()
    saved.initialized = true
    saved.heading.set(1, 0, 0)
    saved.currentPosition.set(5, 4, 0)
    saved.desiredPosition.copy(saved.currentPosition)
    saved.currentTarget.set(0, 1, 0)
    saved.desiredTarget.copy(saved.currentTarget)
    saved.currentAnchor.set(0, 0, 0)
    saved.desiredAnchor.copy(saved.currentAnchor)
    saved.localOffset.set(0, 3, -5)
    saved.hasLocalOffset = true
    const savedObstacle = {
      currentDistance: 5.5,
      initialized: true,
      resumeSmoothing: false,
    }
    const continuity = captureWatchRestoreFollowCameraContinuity(saved, savedObstacle)!
    const restored = createCameraFollowState()
    const motion = createFollowCameraMotionState()
    motion.velocity.set(20, 0, 0)
    motion.hasSample = true

    expect(restoreWatchFollowCameraContinuity(continuity, restored, motion)).toBe(true)
    expect(restored.initialized).toBe(true)
    expect(restored.currentPosition.toArray()).toEqual([5, 4, 0])
    expect(restored.heading.toArray()).toEqual([1, 0, 0])
    expect(restored.localOffset.toArray()).toEqual([0, 3, -5])
    expect(motion.velocity.lengthSq()).toBe(0)
    expect(motion.hasSample).toBe(false)
    expect(resolveWatchRestoreObstacleState(continuity)?.currentDistance).toBe(5.5)
  })

  it('smooths obstacle pull-in after resume instead of snapping on the first frame', () => {
    const blocker = new THREE.Object3D()
    const constraint = new SummerAfternoonCameraObstacleConstraint({
      raycast: () => ({ distance: 2, object: blocker }),
    } as never)
    const followConstraint = constraint.createPoseConstraint(0.35, false, 1)
    expect(constraint.restoreState({
      currentDistance: 5,
      initialized: true,
      resumeSmoothing: false,
    }, true)).toBe(true)

    const camera = new THREE.PerspectiveCamera()
    const target = new THREE.Vector3(0, 0, 0)
    const desiredTarget = target.clone()
    const position = new THREE.Vector3(0, 0, 5)
    const desiredPosition = position.clone()
    for (let frame = 0; frame < 2; frame += 1) {
      followConstraint({
        camera,
        position,
        target,
        desiredPosition,
        desiredTarget,
        anchor: target,
        heading: new THREE.Vector3(0, 0, -1),
        deltaSeconds: 1 / 60,
      })
    }

    expect(camera.position.z).toBeGreaterThan(4.5)
    expect(camera.position.z).toBeLessThan(5)
  })

  it('keeps the restored camera pose through the first ordinary follow update', () => {
    const query = { raycast: () => null }
    const obstacle = new SummerAfternoonCameraObstacleConstraint(query as never)
    const follow = createCameraFollowState()
    const motion = createFollowCameraMotionState()
    const controller = new FollowCameraController()
    const camera = new THREE.PerspectiveCamera()
    const anchor = new THREE.Vector3(0, 0, 0)
    const placement = {
      distance: 5,
      heightOffset: 3,
      targetLift: 1,
      targetForward: 0,
    }
    const update = (deltaSeconds: number) => controller.update({
      follow,
      placement,
      anchorWorld: anchor,
      desiredForwardWorld: new THREE.Vector3(0, 0, 1),
      deltaSeconds,
      ctx: { camera },
      lockLocalOffset: true,
      poseConstraint: obstacle.createPoseConstraint(0.35),
    })

    expect(update(1 / 60)).toBe(true)
    const savedPosition = camera.position.clone()
    const savedTarget = new THREE.Vector3().copy(follow.currentTarget)
    const continuity = captureWatchRestoreFollowCameraContinuity(
      follow,
      obstacle.captureState(),
    )!

    resetCameraFollowState(follow)
    resetFollowCameraMotionState(motion)
    obstacle.reset()
    camera.position.set(120, 40, 80)
    expect(obstacle.restoreState(resolveWatchRestoreObstacleState(continuity)!, true)).toBe(true)
    expect(restoreWatchFollowCameraContinuity(continuity, follow, motion)).toBe(true)

    expect(update(1 / 60)).toBe(true)
    expect(camera.position.distanceTo(savedPosition)).toBeLessThan(1e-6)
    expect(follow.currentTarget.distanceTo(savedTarget)).toBeLessThan(1e-6)
    expect(follow.initialized).toBe(true)
    expect(motion.velocity.lengthSq()).toBe(0)
  })
})
