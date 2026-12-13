import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import type { SceneJsonExportDocument } from '@schema/core'
import {
  SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_FORWARD,
  SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_LIFT,
  SUMMER_AFTERNOON_CAMERA_OBSTACLE_DISTANCE_RATIO,
  SUMMER_AFTERNOON_CAMERA_ROTATION_RATE_PER_SECOND,
  SUMMER_AFTERNOON_CHARACTER_CAMERA_DISTANCE,
  SUMMER_AFTERNOON_CHARACTER_CAMERA_HEIGHT,
  SummerAfternoonCameraBlockerQuery,
  SummerAfternoonCameraBlockerSource,
  SummerAfternoonCameraObstacleConstraint,
  resolveFrameRateAdjustedLerpAlpha,
  resolveSummerAfternoonCameraChaseHeadingRate,
} from '@schema/motion'
import type { CameraFollowPoseConstraint } from '@schema/motion'

function createBlocker(z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 0.5),
    new THREE.MeshBasicMaterial(),
  )
  mesh.position.set(0, 1, z)
  mesh.updateMatrixWorld(true)
  return mesh
}

function createPose(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  position: THREE.Vector3,
): Parameters<CameraFollowPoseConstraint>[0] {
  return {
    camera,
    target,
    position: position.clone(),
    desiredTarget: target.clone(),
    desiredPosition: position.clone(),
    anchor: target.clone(),
    heading: new THREE.Vector3(0, 0, 1),
    deltaSeconds: 1 / 60,
  }
}

describe('Summer Afternoon follow camera profile', () => {
  it('matches the reference target-relative camera composition', () => {
    expect(SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_LIFT).toBe(1.1)
    expect(SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_FORWARD).toBe(0.5)
    expect(SUMMER_AFTERNOON_CHARACTER_CAMERA_DISTANCE).toBe(5.25)
    expect(SUMMER_AFTERNOON_CHARACTER_CAMERA_HEIGHT).toBe(2.1)
    expect(SUMMER_AFTERNOON_CAMERA_ROTATION_RATE_PER_SECOND)
      .toBeCloseTo(-Math.log(0.97) * 60, 10)
  })

  it('converts the reference 0.05 per-frame arm lerp to a frame-rate-independent alpha', () => {
    const at60 = resolveFrameRateAdjustedLerpAlpha(0.05, 1 / 60)
    const twoStepsAt120 = 1 - Math.pow(
      1 - resolveFrameRateAdjustedLerpAlpha(0.05, 1 / 120),
      2,
    )
    expect(at60).toBeCloseTo(0.05, 10)
    expect(twoStepsAt120).toBeCloseTo(at60, 10)
  })

  it('uses the current character heading when scaling camera chase', () => {
    const cameraForward = new THREE.Vector3(0, 0, 1)
    const fullRate = SUMMER_AFTERNOON_CAMERA_ROTATION_RATE_PER_SECOND

    expect(resolveSummerAfternoonCameraChaseHeadingRate(
      cameraForward,
      new THREE.Vector3(0, 0, 1),
    )).toBeCloseTo(fullRate, 10)
    expect(resolveSummerAfternoonCameraChaseHeadingRate(
      cameraForward,
      new THREE.Vector3(1, 0, 0),
    )).toBeCloseTo(fullRate, 10)
    expect(resolveSummerAfternoonCameraChaseHeadingRate(
      cameraForward,
      new THREE.Vector3(0, 0, -1),
    )).toBeCloseTo(0, 10)
  })
})

describe('Summer Afternoon camera blocker raycast', () => {
  it('returns the nearest triangle hit inside a Camera Blocker subtree', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const blocker = createBlocker(-3)
    query.setBlockers([blocker])

    const hit = query.raycast(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      5.75,
    )

    expect(hit).not.toBeNull()
    expect(hit?.object).toBe(blocker)
    expect(hit?.distance).toBeCloseTo(2.75, 5)
    query.dispose()
  })

  it('rebuilds an accelerated mesh after its geometry changes', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const blocker = createBlocker(-3)
    query.setBlockers([blocker])
    const raycast = () => query.raycast(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      5.75,
    )
    expect(raycast()?.distance).toBeCloseTo(2.75, 5)

    blocker.geometry.dispose()
    blocker.geometry = new THREE.BoxGeometry(2, 2, 0.5)
    blocker.position.z = -5
    expect(raycast()?.distance).toBeCloseTo(4.75, 5)
    query.dispose()
  })

  it('resolves enabled Camera Blocker nodes through the runtime source', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const source = new SummerAfternoonCameraBlockerSource(query)
    const blocker = createBlocker(-3)
    blocker.userData.cameraBlockerEnabled = false
    const document = {
      nodes: [{
        id: 'camera-blocker',
        components: {
          cameraBlocker: {
            id: 'camera-blocker-component',
            type: 'cameraBlocker',
            enabled: false,
            props: {},
          },
        },
      }],
    } as unknown as SceneJsonExportDocument

    source.sync(document, (nodeId) => nodeId === 'camera-blocker' ? blocker : null)
    expect(query.raycast(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      5.75,
    )).toBeNull()

    const blockerComponent = document.nodes[0]?.components?.cameraBlocker as
      | { enabled: boolean }
      | undefined
    if (blockerComponent) {
      blockerComponent.enabled = true
    }
    blocker.userData.cameraBlockerEnabled = true
    source.sync(document, (nodeId) => nodeId === 'camera-blocker' ? blocker : null)
    expect(query.raycast(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      5.75,
    )?.distance).toBeCloseTo(2.75, 5)

    blocker.userData.cameraBlockerEnabled = false
    source.sync(document, (nodeId) => nodeId === 'camera-blocker' ? blocker : null)
    expect(query.raycast(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      5.75,
    )).toBeNull()
    source.reset()
    query.dispose()
  })
})

describe('Summer Afternoon camera obstacle constraint', () => {
  it('leaves an unobstructed follow pose at the full arm distance', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const constraint = new SummerAfternoonCameraObstacleConstraint(query)
    const camera = new THREE.PerspectiveCamera()
    const target = new THREE.Vector3(0, 1, 0)
    const desiredPosition = new THREE.Vector3(0, 2, -5.75)
    const pose = createPose(camera, target, desiredPosition)

    constraint.createPoseConstraint(0.35)(pose)

    expect(camera.position.distanceTo(desiredPosition)).toBeLessThan(1e-10)
    query.dispose()
  })

  it('pulls the arm to 90 percent of the hit distance with the capsule floor', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const blocker = createBlocker(-3)
    query.setBlockers([blocker])
    const constraint = new SummerAfternoonCameraObstacleConstraint(query)
    const camera = new THREE.PerspectiveCamera()
    const target = new THREE.Vector3(0, 1, 0)
    const desiredPosition = new THREE.Vector3(0, 2, -5.75)
    const pose = createPose(camera, target, desiredPosition)
    const direction = desiredPosition.clone().sub(target).normalize()
    const hitDistance = query.raycast(target, direction, desiredPosition.distanceTo(target))!.distance

    constraint.createPoseConstraint(0.35, true)(pose)

    expect(camera.position.distanceTo(target)).toBeCloseTo(
      hitDistance * SUMMER_AFTERNOON_CAMERA_OBSTACLE_DISTANCE_RATIO,
      5,
    )
    expect(pose.position.distanceTo(camera.position)).toBeLessThan(1e-10)
    query.dispose()
  })

  it('applies the Camera Zone pull-in ratio as an upper distance limit', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const blocker = createBlocker(-3)
    query.setBlockers([blocker])
    const constraint = new SummerAfternoonCameraObstacleConstraint(query)
    const camera = new THREE.PerspectiveCamera()
    const target = new THREE.Vector3(0, 1, 0)
    const desiredPosition = new THREE.Vector3(0, 2, -5.75)
    const pose = createPose(camera, target, desiredPosition)

    constraint.createPoseConstraint(0.35, true, 0.35)(pose)

    expect(camera.position.distanceTo(target)).toBeCloseTo(
      target.distanceTo(desiredPosition) * 0.35,
      5,
    )
    query.dispose()
  })

  it('pulls in immediately on the first blocked frame instead of easing through the wall', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const constraint = new SummerAfternoonCameraObstacleConstraint(query)
    const camera = new THREE.PerspectiveCamera()
    const target = new THREE.Vector3(0, 1, 0)
    const desiredPosition = new THREE.Vector3(0, 2, -5.75)
    const pose = createPose(camera, target, desiredPosition)
    const applyConstraint = constraint.createPoseConstraint(0.35)
    pose.deltaSeconds = 1 / 60

    applyConstraint(pose)
    expect(camera.position.distanceTo(target))
      .toBeCloseTo(target.distanceTo(desiredPosition), 5)

    const blocker = createBlocker(-3)
    query.setBlockers([blocker])
    const direction = desiredPosition.clone().sub(target).normalize()
    const hitDistance = query.raycast(
      target,
      direction,
      target.distanceTo(desiredPosition),
    )!.distance
    applyConstraint(pose)

    expect(camera.position.distanceTo(target)).toBeCloseTo(
      hitDistance * SUMMER_AFTERNOON_CAMERA_OBSTACLE_DISTANCE_RATIO,
      5,
    )
    query.dispose()
  })

  it('keeps the wall bound when the capsule floor would place the camera beyond it', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const blocker = createBlocker(-0.55)
    query.setBlockers([blocker])
    const constraint = new SummerAfternoonCameraObstacleConstraint(query)
    const camera = new THREE.PerspectiveCamera()
    const target = new THREE.Vector3(0, 1, 0)
    const desiredPosition = new THREE.Vector3(0, 2, -5.75)
    const pose = createPose(camera, target, desiredPosition)
    const direction = desiredPosition.clone().sub(target).normalize()
    const hitDistance = query.raycast(
      target,
      direction,
      target.distanceTo(desiredPosition),
    )!.distance

    constraint.createPoseConstraint(0.5, true)(pose)

    expect(camera.position.distanceTo(target)).toBeCloseTo(
      hitDistance * SUMMER_AFTERNOON_CAMERA_OBSTACLE_DISTANCE_RATIO,
      5,
    )
    expect(camera.position.distanceTo(target)).toBeLessThan(0.625)
    query.dispose()
  })

  it.each([60, 120])(
    'never crosses the wall while the character approaches it at %i FPS',
    (fps) => {
      const query = new SummerAfternoonCameraBlockerQuery()
      const blocker = createBlocker(-3)
      query.setBlockers([blocker])
      const constraint = new SummerAfternoonCameraObstacleConstraint(query)
      const applyConstraint = constraint.createPoseConstraint(0.35)
      const camera = new THREE.PerspectiveCamera()
      const target = new THREE.Vector3(0, 1, 0)
      const desiredPosition = new THREE.Vector3()
      const followOffset = new THREE.Vector3(0, 1, -5.75)
      const deltaSeconds = 1 / fps
      const wallNearFace = -2.75

      for (let frame = 1; frame <= fps; frame += 1) {
        target.z = -2 * (frame / fps)
        desiredPosition.copy(target).add(followOffset)
        const pose = createPose(camera, target, desiredPosition)
        pose.deltaSeconds = deltaSeconds
        applyConstraint(pose)

        const direction = desiredPosition.clone().sub(target).normalize()
        const hit = query.raycast(
          target,
          direction,
          target.distanceTo(desiredPosition),
        )
        if (hit) {
          const safeDistance = hit.distance
            * SUMMER_AFTERNOON_CAMERA_OBSTACLE_DISTANCE_RATIO
          expect(camera.position.distanceTo(target))
            .toBeLessThanOrEqual(safeDistance + 1e-6)
        }
        expect(camera.position.z).toBeGreaterThan(wallNearFace)
      }
      query.dispose()
    },
  )

  it('recovers toward the full arm after blockers are cleared', () => {
    const query = new SummerAfternoonCameraBlockerQuery()
    const blocker = createBlocker(-3)
    query.setBlockers([blocker])
    const constraint = new SummerAfternoonCameraObstacleConstraint(query)
    const camera = new THREE.PerspectiveCamera()
    const target = new THREE.Vector3(0, 1, 0)
    const desiredPosition = new THREE.Vector3(0, 2, -5.75)
    const pose = createPose(camera, target, desiredPosition)

    constraint.createPoseConstraint(0.35, true)(pose)
    const pulledInDistance = camera.position.distanceTo(target)
    query.setBlockers([])
    pose.deltaSeconds = 1 / 60
    constraint.createPoseConstraint(0.35)(pose)
    const firstRecoveryDistance = camera.position.distanceTo(target)

    expect(firstRecoveryDistance).toBeGreaterThan(pulledInDistance)
    expect(firstRecoveryDistance).toBeLessThan(desiredPosition.distanceTo(target))
    query.dispose()
  })
})
