import * as THREE from 'three'

import type { CameraFollowPoseConstraint } from './followCameraController'

export type CameraFramingSafeArea = {
  minNdcX: number
  maxNdcX: number
  minNdcY: number
  maxNdcY: number
  activationRatio: number
  releaseRatio: number
  releaseDelaySeconds: number
}

export type CameraFramingConstraintOptions = {
  worldBounds?: THREE.Box3
  safeArea?: Partial<CameraFramingSafeArea>
  damping?: number
  targetMaxSpeedMps?: number
  paddingMeters?: number
  maxFovExpansionDegrees?: number
}

export type CameraFramingBoundsCacheOptions = {
  paddingRatio?: number
  paddingMeters?: number
}

export const DEFAULT_CAMERA_FRAMING_SAFE_AREA: CameraFramingSafeArea = {
  minNdcX: -0.95,
  maxNdcX: 0.95,
  minNdcY: -0.98,
  maxNdcY: 0.92,
  activationRatio: 0.98,
  releaseRatio: 0.97,
  releaseDelaySeconds: 0.18,
}

type ProjectedBounds = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  hasPointBehindCamera: boolean
}

const AABB_CORNERS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
]

function clampFinite(value: number, fallback: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return fallback
  }
  return THREE.MathUtils.clamp(value, minimum, maximum)
}

function normalizeSafeArea(overrides?: Partial<CameraFramingSafeArea>): CameraFramingSafeArea {
  const minNdcX = clampFinite(
    overrides?.minNdcX ?? DEFAULT_CAMERA_FRAMING_SAFE_AREA.minNdcX,
    DEFAULT_CAMERA_FRAMING_SAFE_AREA.minNdcX,
    -1,
    0,
  )
  const maxNdcX = clampFinite(
    overrides?.maxNdcX ?? DEFAULT_CAMERA_FRAMING_SAFE_AREA.maxNdcX,
    DEFAULT_CAMERA_FRAMING_SAFE_AREA.maxNdcX,
    0,
    1,
  )
  const minNdcY = clampFinite(
    overrides?.minNdcY ?? DEFAULT_CAMERA_FRAMING_SAFE_AREA.minNdcY,
    DEFAULT_CAMERA_FRAMING_SAFE_AREA.minNdcY,
    -1,
    0,
  )
  const maxNdcY = clampFinite(
    overrides?.maxNdcY ?? DEFAULT_CAMERA_FRAMING_SAFE_AREA.maxNdcY,
    DEFAULT_CAMERA_FRAMING_SAFE_AREA.maxNdcY,
    0,
    1,
  )
  return {
    minNdcX,
    maxNdcX: Math.max(minNdcX + 1e-4, maxNdcX),
    minNdcY,
    maxNdcY: Math.max(minNdcY + 1e-4, maxNdcY),
    activationRatio: clampFinite(
      overrides?.activationRatio ?? DEFAULT_CAMERA_FRAMING_SAFE_AREA.activationRatio,
      DEFAULT_CAMERA_FRAMING_SAFE_AREA.activationRatio,
      0,
      1,
    ),
    releaseRatio: clampFinite(
      overrides?.releaseRatio ?? DEFAULT_CAMERA_FRAMING_SAFE_AREA.releaseRatio,
      DEFAULT_CAMERA_FRAMING_SAFE_AREA.releaseRatio,
      0,
      1,
    ),
    releaseDelaySeconds: Math.max(
      0,
      Number.isFinite(overrides?.releaseDelaySeconds)
        ? Number(overrides?.releaseDelaySeconds)
        : DEFAULT_CAMERA_FRAMING_SAFE_AREA.releaseDelaySeconds,
    ),
  }
}

function setProjectedBoundsEmpty(target: ProjectedBounds): void {
  target.minX = Infinity
  target.maxX = -Infinity
  target.minY = Infinity
  target.maxY = -Infinity
  target.hasPointBehindCamera = false
}

/**
 * Caches the visible object's local AABB and transforms it into world space.
 * Call invalidate() when a model, skin, or visual attachment is replaced.
 */
export class CameraFramingBoundsCache {
  readonly worldBounds = new THREE.Box3()

  private readonly localBounds = new THREE.Box3()
  private readonly inverseMatrix = new THREE.Matrix4()
  private readonly partMatrix = new THREE.Matrix4()
  private readonly partBounds = new THREE.Box3()
  private readonly paddingRatio: number
  private readonly paddingMeters: number
  private sourceObjectUuid: string | null = null

  constructor(options: CameraFramingBoundsCacheOptions = {}) {
    this.paddingRatio = clampFinite(options.paddingRatio ?? 0.08, 0.08, 0, 1)
    this.paddingMeters = Math.max(
      0,
      Number.isFinite(options.paddingMeters) ? Number(options.paddingMeters) : 0.04,
    )
  }

  invalidate(): void {
    this.sourceObjectUuid = null
    this.worldBounds.makeEmpty()
  }

  update(object: THREE.Object3D): THREE.Box3 {
    if (this.sourceObjectUuid !== object.uuid || this.localBounds.isEmpty()) {
      object.updateWorldMatrix(true, true)
      this.localBounds.makeEmpty()
      this.inverseMatrix.copy(object.matrixWorld).invert()
      this.expandObjectLocalBounds(object)
      if (this.localBounds.isEmpty()) {
        this.worldBounds.makeEmpty()
        return this.worldBounds
      }

      const size = this.localBounds.getSize(new THREE.Vector3())
      this.localBounds.expandByScalar(Math.max(
        this.paddingMeters,
        Math.max(size.x, size.y, size.z) * this.paddingRatio,
      ))
      this.sourceObjectUuid = object.uuid
    }

    this.worldBounds.copy(this.localBounds).applyMatrix4(object.matrixWorld)
    return this.worldBounds
  }

  private expandObjectLocalBounds(object: THREE.Object3D): void {
    if (!object.visible) {
      return
    }
    const mesh = object as THREE.Mesh & { isSkinnedMesh?: boolean; computeBoundingBox?: () => void }
    if (mesh.geometry?.getAttribute('position')) {
      mesh.geometry.computeBoundingBox()
      if (!mesh.geometry.boundingBox) {
        return
      }
      if (mesh.isSkinnedMesh && mesh.computeBoundingBox) {
        mesh.computeBoundingBox()
        const skinnedBounds = (mesh as THREE.Object3D & { boundingBox?: THREE.Box3 | null }).boundingBox
        this.partBounds.copy(
          skinnedBounds && !skinnedBounds.isEmpty()
            ? skinnedBounds
            : mesh.geometry.boundingBox,
        )
      } else {
        this.partBounds.copy(mesh.geometry.boundingBox)
      }
      this.partMatrix.multiplyMatrices(this.inverseMatrix, object.matrixWorld)
      this.partBounds.applyMatrix4(this.partMatrix)
      this.localBounds.union(this.partBounds)
    }
    for (const child of object.children) {
      this.expandObjectLocalBounds(child)
    }
  }
}

/**
 * Keeps a visible world-space box inside a screen-space safe area by moving
 * only the camera look target. The camera boom and heading are left untouched,
 * preserving the existing steering and obstacle-avoidance behavior.
 */
export class CameraFramingConstraint {
  readonly worldBounds: THREE.Box3

  private readonly safeArea: CameraFramingSafeArea
  private readonly damping: number
  private readonly targetMaxSpeedMps: number
  private readonly paddingMeters: number
  private readonly maxFovExpansionDegrees: number
  private readonly projectedBounds: ProjectedBounds = {
    minX: 0,
    maxX: 0,
    minY: 0,
    maxY: 0,
    hasPointBehindCamera: false,
  }
  private readonly corner = new THREE.Vector3()
  private readonly cameraSpaceCorner = new THREE.Vector3()
  private readonly desiredTarget = new THREE.Vector3()
  private readonly targetStepStart = new THREE.Vector3()
  private engaged = false
  private releaseElapsedSeconds = 0
  private cooldownSeconds = 0
  private holdEngaged = false
  private baseFov: number | null = null

  constructor(options: CameraFramingConstraintOptions = {}) {
    this.worldBounds = options.worldBounds?.clone() ?? new THREE.Box3()
    this.safeArea = normalizeSafeArea(options.safeArea)
    this.damping = Math.max(
      0,
      Number.isFinite(options.damping) ? Number(options.damping) : 18,
    )
    this.targetMaxSpeedMps = Math.max(
      0,
      Number.isFinite(options.targetMaxSpeedMps) ? Number(options.targetMaxSpeedMps) : 0,
    )
    this.paddingMeters = Math.max(
      0,
      Number.isFinite(options.paddingMeters) ? Number(options.paddingMeters) : 0,
    )
    this.maxFovExpansionDegrees = clampFinite(
      options.maxFovExpansionDegrees ?? 18,
      18,
      0,
      45,
    )
  }

  reset(camera?: THREE.PerspectiveCamera): void {
    this.engaged = false
    this.releaseElapsedSeconds = 0
    this.cooldownSeconds = 0
    this.holdEngaged = false
    if (camera && this.baseFov !== null) {
      camera.fov = this.baseFov
      camera.updateProjectionMatrix()
    }
    this.baseFov = null
  }

  setHoldEngaged(hold: boolean): void {
    this.holdEngaged = hold
    if (hold) {
      this.cooldownSeconds = 0
    }
  }

  setWorldBounds(bounds: THREE.Box3): void {
    this.worldBounds.copy(bounds)
    if (!this.paddingMeters) {
      return
    }
    this.worldBounds.expandByScalar(this.paddingMeters)
  }

  createPoseConstraint(): CameraFollowPoseConstraint {
    return (params) => this.apply(params)
  }

  private apply(params: Parameters<CameraFollowPoseConstraint>[0]): void {
    const camera = params.camera
    if (this.worldBounds.isEmpty()) {
      this.reset(camera)
      return
    }

    camera.updateMatrixWorld()
    this.projectBounds(camera)
    const framingRatio = this.resolveFramingRatio()
    const deltaSeconds = Math.max(0, params.deltaSeconds)

    if (this.cooldownSeconds > 0 && !this.holdEngaged) {
      this.cooldownSeconds = Math.max(0, this.cooldownSeconds - deltaSeconds)
      this.restoreCameraFov(camera, deltaSeconds)
      return
    }

    if (!this.engaged) {
      if (framingRatio <= this.safeArea.activationRatio) {
        this.restoreCameraFov(camera, deltaSeconds)
        return
      }
      this.engaged = true
      this.releaseElapsedSeconds = 0
      this.baseFov = camera.fov
    }

    this.worldBounds.getCenter(this.desiredTarget)
    if (
      this.projectedBounds.hasPointBehindCamera
      || !Number.isFinite(framingRatio)
      || framingRatio >= 1
      || deltaSeconds <= 0
    ) {
      this.targetStepStart.copy(params.target)
      params.target.copy(this.desiredTarget)
    } else {
      const alpha = this.damping > 0
        ? 1 - Math.exp(-this.damping * deltaSeconds)
        : 1
      this.targetStepStart.copy(params.target)
      params.target.lerp(this.desiredTarget, alpha)
    }
    this.clampTargetStep(params.target, deltaSeconds)

    // Target recentering is normally enough. In tight spaces where the
    // avoidance system pulls the camera very close, a bounded FOV expansion
    // keeps the complete character visible without moving the camera through
    // an obstacle. It is restored after the framing constraint releases.
    camera.lookAt(params.target)
    camera.updateMatrixWorld()
    this.projectBounds(camera)
    if (this.resolveFramingRatio() > 1) {
      this.expandCameraFovToFit(camera)
    }
    if (!this.holdEngaged && this.resolveFramingRatio() <= this.safeArea.releaseRatio) {
      this.releaseElapsedSeconds += deltaSeconds
      if (this.releaseElapsedSeconds >= this.safeArea.releaseDelaySeconds) {
        this.engaged = false
        this.releaseElapsedSeconds = 0
        this.cooldownSeconds = 0.35
      }
    } else {
      this.releaseElapsedSeconds = 0
    }
  }

  private projectBounds(camera: THREE.PerspectiveCamera): void {
    const projected = this.projectedBounds
    setProjectedBoundsEmpty(projected)
    const min = this.worldBounds.min
    const max = this.worldBounds.max

    for (const [x, y, z] of AABB_CORNERS) {
      this.corner.set(
        x ? max.x : min.x,
        y ? max.y : min.y,
        z ? max.z : min.z,
      )
      this.cameraSpaceCorner
        .copy(this.corner)
        .applyMatrix4(camera.matrixWorldInverse)
      if (this.cameraSpaceCorner.z >= -camera.near) {
        projected.hasPointBehindCamera = true
      }
      this.corner.project(camera)
      projected.minX = Math.min(projected.minX, this.corner.x)
      projected.maxX = Math.max(projected.maxX, this.corner.x)
      projected.minY = Math.min(projected.minY, this.corner.y)
      projected.maxY = Math.max(projected.maxY, this.corner.y)
    }
  }

  private resolveFramingRatio(): number {
    if (this.projectedBounds.hasPointBehindCamera) {
      return Infinity
    }
    if (
      Math.abs(this.safeArea.minNdcX) <= 1e-6
      || this.safeArea.maxNdcX <= 1e-6
      || Math.abs(this.safeArea.minNdcY) <= 1e-6
      || this.safeArea.maxNdcY <= 1e-6
    ) {
      return Infinity
    }
    const horizontalRatio = Math.max(
      this.projectedBounds.minX < 0
        ? Math.abs(this.projectedBounds.minX) / Math.abs(this.safeArea.minNdcX)
        : 0,
      this.projectedBounds.maxX > 0
        ? this.projectedBounds.maxX / this.safeArea.maxNdcX
        : 0,
    )
    const verticalRatio = Math.max(
      this.projectedBounds.minY < 0
        ? Math.abs(this.projectedBounds.minY) / Math.abs(this.safeArea.minNdcY)
        : 0,
      this.projectedBounds.maxY > 0
        ? this.projectedBounds.maxY / this.safeArea.maxNdcY
        : 0,
    )
    return Math.max(horizontalRatio, verticalRatio)
  }

  private expandCameraFovToFit(camera: THREE.PerspectiveCamera): void {
    const baseFov = this.baseFov ?? camera.fov
    const maximumFov = Math.min(110, baseFov + this.maxFovExpansionDegrees)
    let nextFov = camera.fov
    while (nextFov < maximumFov && this.resolveFramingRatio() > 1) {
      nextFov = Math.min(maximumFov, nextFov + 0.5)
      camera.fov = nextFov
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      this.projectBounds(camera)
    }
  }

  private clampTargetStep(target: THREE.Vector3, deltaSeconds: number): void {
    if (this.targetMaxSpeedMps <= 0 || deltaSeconds <= 0) {
      return
    }
    const step = target.distanceTo(this.targetStepStart)
    const maxStep = this.targetMaxSpeedMps * deltaSeconds
    if (step <= maxStep || step <= 1e-8) {
      return
    }
    target
      .sub(this.targetStepStart)
      .multiplyScalar(maxStep / step)
      .add(this.targetStepStart)
  }

  private restoreCameraFov(camera: THREE.PerspectiveCamera, deltaSeconds: number): void {
    if (this.baseFov === null) {
      return
    }
    const targetFov = this.baseFov
    const alpha = deltaSeconds > 0 && this.damping > 0
      ? 1 - Math.exp(-this.damping * deltaSeconds)
      : 1
    camera.fov += (targetFov - camera.fov) * alpha
    if (Math.abs(camera.fov - targetFov) <= 0.01) {
      camera.fov = targetFov
      this.baseFov = null
    }
    camera.updateProjectionMatrix()
  }
}

export function createCameraFramingConstraint(
  options: CameraFramingConstraintOptions = {},
): CameraFramingConstraint {
  return new CameraFramingConstraint(options)
}

export function composeCameraFollowPoseConstraints(
  ...constraints: Array<CameraFollowPoseConstraint | null | undefined>
): CameraFollowPoseConstraint {
  const activeConstraints = constraints.filter(
    (constraint): constraint is CameraFollowPoseConstraint => typeof constraint === 'function',
  )
  return (params) => {
    for (const constraint of activeConstraints) {
      constraint(params)
    }
  }
}
