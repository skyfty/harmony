import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  CameraFramingBoundsCache,
  CameraFramingConstraint,
  composeCameraFollowPoseConstraints,
  createBackFollowCameraTuning,
  createCameraFollowState,
  createFollowCameraMotionState,
  DEFAULT_CAMERA_FRAMING_SAFE_AREA,
  FollowCameraController,
  updateBackFollowCamera,
  type CameraFollowPoseConstraint,
} from '@schema/motion'

function createActorBounds(min = new THREE.Vector3(-0.35, 0, -0.35), max = new THREE.Vector3(0.35, 1.7, 0.35)) {
  return new THREE.Box3(min, max)
}

function projectBounds(camera: THREE.PerspectiveCamera, bounds: THREE.Box3): {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
} {
  camera.updateMatrixWorld()
  const result = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
  }
  const point = new THREE.Vector3()
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        point.set(x, y, z).project(camera)
        result.minX = Math.min(result.minX, point.x)
        result.maxX = Math.max(result.maxX, point.x)
        result.minY = Math.min(result.minY, point.y)
        result.maxY = Math.max(result.maxY, point.y)
        result.minZ = Math.min(result.minZ, point.z)
        result.maxZ = Math.max(result.maxZ, point.z)
      }
    }
  }
  return result
}

function createPoseParams(
  camera: THREE.PerspectiveCamera,
  bounds: THREE.Box3,
  target = new THREE.Vector3(0, 1.2, 3),
  deltaSeconds = 1 / 60,
): Parameters<CameraFollowPoseConstraint>[0] {
  return {
    camera,
    position: camera.position,
    target,
    desiredPosition: camera.position.clone(),
    desiredTarget: target.clone(),
    anchor: bounds.getCenter(new THREE.Vector3()),
    heading: new THREE.Vector3(0, 0, 1),
    deltaSeconds,
  }
}

function expectInsideSafeArea(camera: THREE.PerspectiveCamera, bounds: THREE.Box3): void {
  const projected = projectBounds(camera, bounds)
  expect(projected.minX).toBeGreaterThanOrEqual(DEFAULT_CAMERA_FRAMING_SAFE_AREA.minNdcX - 1e-6)
  expect(projected.maxX).toBeLessThanOrEqual(DEFAULT_CAMERA_FRAMING_SAFE_AREA.maxNdcX + 1e-6)
  expect(projected.minY).toBeGreaterThanOrEqual(DEFAULT_CAMERA_FRAMING_SAFE_AREA.minNdcY - 1e-6)
  expect(projected.maxY).toBeLessThanOrEqual(DEFAULT_CAMERA_FRAMING_SAFE_AREA.maxNdcY + 1e-6)
  expect(projected.minZ).toBeGreaterThanOrEqual(-1)
  expect(projected.maxZ).toBeLessThanOrEqual(1)
}

describe('camera framing constraint', () => {
  it('leaves a safely framed target untouched', () => {
    const bounds = createActorBounds()
    const camera = new THREE.PerspectiveCamera(55, 0.47, 0.1, 1000)
    camera.position.set(0, 3.2, -6.8)
    const params = createPoseParams(camera, bounds)
    const initialTarget = params.target.clone()
    camera.lookAt(params.target)

    const constraint = new CameraFramingConstraint({ worldBounds: bounds })
    constraint.createPoseConstraint()(params)

    expect(params.target.distanceTo(initialTarget)).toBeLessThan(1e-8)
  })

  it('recenters the full character after the avoidance camera pulls in', () => {
    const bounds = createActorBounds(
      new THREE.Vector3(-0.42, 0, -0.42),
      new THREE.Vector3(0.42, 1.9, 0.42),
    )
    const camera = new THREE.PerspectiveCamera(55, 0.47, 0.1, 1000)
    camera.position.set(0, 3.2, -1)
    const params = createPoseParams(camera, bounds)
    const initialPosition = camera.position.clone()
    const initialHeading = params.heading.clone()
    const initialFov = camera.fov
    camera.lookAt(params.target)

    const constraint = new CameraFramingConstraint({ worldBounds: bounds })
    constraint.createPoseConstraint()(params)
    camera.lookAt(params.target)

    expectInsideSafeArea(camera, bounds)
    expect(camera.fov).toBeGreaterThan(initialFov)
    expect(camera.position.distanceTo(initialPosition)).toBeLessThan(1e-8)
    expect(params.heading.distanceTo(initialHeading)).toBeLessThan(1e-8)
  })

  it('composes framing after an obstacle constraint without undoing avoidance', () => {
    const bounds = createActorBounds()
    const camera = new THREE.PerspectiveCamera(55, 0.47, 0.1, 1000)
    camera.position.set(0, 3.2, -6.8)
    const params = createPoseParams(camera, bounds)
    camera.lookAt(params.target)
    const avoidance: CameraFollowPoseConstraint = (pose) => {
      pose.camera.position.set(0, 3.2, -1)
      pose.camera.lookAt(pose.target)
    }
    const framing = new CameraFramingConstraint({ worldBounds: bounds }).createPoseConstraint()
    const pipeline = composeCameraFollowPoseConstraints(avoidance, framing)

    pipeline(params)
    camera.lookAt(params.target)

    expect(camera.position.z).toBeCloseTo(-1, 6)
    expectInsideSafeArea(camera, bounds)
  })

  it('starts correcting before the actor reaches the screen edge', () => {
    const bounds = createActorBounds(
      new THREE.Vector3(-0.35, 0, -0.35),
      new THREE.Vector3(0.35, 1.7, 0.35),
    )
    const camera = new THREE.PerspectiveCamera(55, 0.47, 0.1, 1000)
    camera.position.set(0, 3.2, -1.15)
    const params = createPoseParams(camera, bounds)
    const originalTarget = params.target.clone()
    camera.lookAt(params.target)

    const constraint = new CameraFramingConstraint({ worldBounds: bounds })
    constraint.createPoseConstraint()(params)

    expect(params.target.distanceTo(originalTarget)).toBeGreaterThan(0)
  })

  it('recenters an actor that drifts into the viewer center band', () => {
    const bounds = createActorBounds()
    const camera = new THREE.PerspectiveCamera(55, 0.47, 0.1, 1000)
    camera.position.set(0, 3.4, -5.1)
    const lookTarget = new THREE.Vector3(1.8, 0.85, 0)
    camera.lookAt(lookTarget)
    camera.updateMatrixWorld(true)
    const actorCenter = bounds.getCenter(new THREE.Vector3())
    const initialProjection = actorCenter.clone().project(camera)
    expect(Math.abs(initialProjection.x)).toBeGreaterThan(0.22)

    const constraint = new CameraFramingConstraint({
      worldBounds: bounds,
      safeArea: {
        minNdcX: -0.22,
        maxNdcX: 0.22,
        minNdcY: -0.72,
        maxNdcY: 0.38,
        activationRatio: 0.96,
        releaseRatio: 0.86,
        releaseDelaySeconds: 0.12,
      },
      targetMaxSpeedMps: 12,
    })
    constraint.setHoldEngaged(true)
    const poseConstraint = constraint.createPoseConstraint()
    const params = createPoseParams(camera, bounds, lookTarget)

    for (let frame = 0; frame < 30; frame += 1) {
      poseConstraint(params)
      camera.lookAt(params.target)
    }

    camera.updateMatrixWorld(true)
    const correctedProjection = actorCenter.clone().project(camera)
    expect(Math.abs(correctedProjection.x)).toBeLessThanOrEqual(0.08)
  })

  it('limits target recentering speed when framing engages', () => {
    const bounds = createActorBounds(
      new THREE.Vector3(-0.42, 0, -0.42),
      new THREE.Vector3(0.42, 1.9, 0.42),
    )
    const camera = new THREE.PerspectiveCamera(55, 0.47, 0.1, 1000)
    camera.position.set(0, 3.2, -1)
    const params = createPoseParams(camera, bounds)
    const originalTarget = params.target.clone()
    camera.lookAt(params.target)

    const constraint = new CameraFramingConstraint({
      worldBounds: bounds,
      targetMaxSpeedMps: 2,
    })
    const poseConstraint = constraint.createPoseConstraint()
    const deltaSeconds = 1 / 60
    poseConstraint(params)

    expect(params.target.distanceTo(originalTarget))
      .toBeLessThanOrEqual(2 * deltaSeconds + 1e-6)
  })

  it('restores the original FOV after the actor returns to a comfortable distance', () => {
    const bounds = createActorBounds(
      new THREE.Vector3(-0.42, 0, -0.42),
      new THREE.Vector3(0.42, 1.9, 0.42),
    )
    const camera = new THREE.PerspectiveCamera(55, 0.47, 0.1, 1000)
    camera.position.set(0, 3.2, -1)
    const constraint = new CameraFramingConstraint({ worldBounds: bounds })
    const poseConstraint = constraint.createPoseConstraint()
    let params = createPoseParams(camera, bounds)
    camera.lookAt(params.target)
    poseConstraint(params)
    expect(camera.fov).toBeGreaterThan(55)

    camera.position.set(0, 3.2, -6.8)
    for (let frame = 0; frame < 180; frame += 1) {
      params = createPoseParams(camera, bounds)
      poseConstraint(params)
      camera.lookAt(params.target)
    }

    expect(camera.fov).toBeCloseTo(55, 2)
  })
})

describe('character follow framing integration', () => {
  it.each([60, 120])(
    'keeps the complete actor in frame while walking toward the camera at %i FPS',
    (fps) => {
      const bounds = createActorBounds()
      const camera = new THREE.PerspectiveCamera(55, 0.47, 0.1, 1000)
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
      const framing = new CameraFramingConstraint({ worldBounds: bounds })
      const framingConstraint = framing.createPoseConstraint()
      const avoidance: CameraFollowPoseConstraint = (pose) => {
        // The scene's avoidance constraint can pull the boom all the way to
        // its one-metre minimum while the original look target remains ahead.
        pose.camera.position.set(pose.anchor.x, pose.anchor.y + 3.2, pose.anchor.z - 1)
        pose.camera.lookAt(pose.target)
      }
      const poseConstraint = composeCameraFollowPoseConstraints(avoidance, framingConstraint)
      const deltaSeconds = 1 / fps

      for (let frame = 0; frame < fps * 4; frame += 1) {
        if (frame > 0) {
          anchor.z -= 5.4 * deltaSeconds
          bounds.translate(new THREE.Vector3(0, 0, -5.4 * deltaSeconds))
        }
        framing.setWorldBounds(bounds)
        framing.setHoldEngaged(true)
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
          velocityWorld: new THREE.Vector3(0, 0, -5.4),
          deltaSeconds,
          ctx: { camera, mapControls: controls },
          tuning: createBackFollowCameraTuning({
            headingLerpSpeed: 1e-4,
            targetLerpSpeed: 8,
            positionLerpSpeed: 10,
          }),
          worldUp: new THREE.Vector3(0, 1, 0),
          followForwardPitch: true,
          immediate: frame === 0,
          poseConstraint,
        })
        camera.lookAt(follow.currentTarget)
        expectInsideSafeArea(camera, bounds)
      }
    },
  )
})

describe('camera framing bounds cache', () => {
  it('tracks object transforms and invalidates visual replacements', () => {
    const root = new THREE.Group()
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 1.7, 0.7),
      new THREE.MeshBasicMaterial(),
    )
    mesh.position.y = 0.85
    root.add(mesh)
    root.position.set(2, 3, 4)
    root.updateMatrixWorld(true)

    const cache = new CameraFramingBoundsCache()
    const firstBounds = cache.update(root).clone()
    expect(firstBounds.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(2, 3.85, 4))).toBeLessThan(1e-5)
    expect(firstBounds.getSize(new THREE.Vector3()).y).toBeGreaterThan(1.7)

    root.position.x += 5
    root.updateMatrixWorld(true)
    const movedBounds = cache.update(root)
    expect(movedBounds.getCenter(new THREE.Vector3()).x).toBeGreaterThan(6.9)

    mesh.scale.set(2, 2, 2)
    root.updateMatrixWorld(true)
    cache.invalidate()
    const resizedBounds = cache.update(root)
    expect(resizedBounds.getSize(new THREE.Vector3()).x).toBeGreaterThan(firstBounds.getSize(new THREE.Vector3()).x * 1.8)
  })
})
