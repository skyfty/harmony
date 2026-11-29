import * as THREE from 'three'
import {
  computeFollowLerpAlpha,
  type CameraFollowPoseConstraint,
} from './followCameraController'
import type { CameraAvoidanceComponentProps } from './components/definitions/cameraAvoidanceComponent'

export type CameraObstacleSource = 'physics' | 'mesh'

export type CameraObstacleHit = {
  /** Distance the camera sphere centre can travel before touching an obstacle. */
  distance: number
  point: THREE.Vector3
  normal: THREE.Vector3
  nodeId?: string | null
  source: CameraObstacleSource
}

export type CameraObstacleQueryParams = {
  from: THREE.Vector3
  to: THREE.Vector3
  radius: number
  ignoreNodeIds: readonly string[]
}

export type CameraObstacleQuery = (params: CameraObstacleQueryParams) => CameraObstacleHit | null

export type CameraAvoidanceConstraintParams = Parameters<CameraFollowPoseConstraint>[0] & {
  deltaSeconds: number
  props: CameraAvoidanceComponentProps
  query: CameraObstacleQuery
  ignoreNodeIds: readonly string[]
  nowMs?: number
}

export type CameraAvoidanceCandidateId =
  | 'base'
  | 'raised'
  | 'shoulder-left'
  | 'shoulder-right'
  | 'raised-shoulder-left'
  | 'raised-shoulder-right'

export type CameraAvoidanceUpdateResult = {
  obstructed: boolean
  candidateId: CameraAvoidanceCandidateId
  idealDistance: number
  safeDistance: number
  targetPosition: THREE.Vector3
}

type CameraAvoidanceCandidate = {
  id: CameraAvoidanceCandidateId
  position: THREE.Vector3
  deviation: number
  fullDistance: number
  safeDistance: number
  meetsMinimum: boolean
}

const CAMERA_AVOIDANCE_SWITCH_INTERVAL_MS = 300
const CAMERA_AVOIDANCE_MIN_CLEARANCE = 0.05
const CAMERA_AVOIDANCE_MIN_IMPROVEMENT = 0.18
const CAMERA_AVOIDANCE_PULL_IN_SPEED = 14
const CAMERA_AVOIDANCE_FAST_PULL_IN_SPEED = 28
const CAMERA_AVOIDANCE_MAX_PULL_SPEED_MPS = 24
const CAMERA_AVOIDANCE_MAX_PULL_STEP_METERS = 0.28
const CAMERA_AVOIDANCE_MAX_RETURN_SPEED_MPS = 12
const CAMERA_AVOIDANCE_MAX_RETURN_STEP_METERS = 0.2
const CAMERA_AVOIDANCE_WORLD_UP = new THREE.Vector3(0, 1, 0)

function readNowMs(explicitNowMs?: number): number {
  if (Number.isFinite(explicitNowMs)) {
    return explicitNowMs as number
  }
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

function safeDistanceFromHit(fullDistance: number, hit: CameraObstacleHit | null): number {
  if (!hit) {
    return fullDistance
  }
  const hitDistance = Number.isFinite(hit.distance) ? hit.distance : 0
  return THREE.MathUtils.clamp(hitDistance, 0, fullDistance)
}

export class CameraAvoidanceConstraint {
  private activeCandidateId: CameraAvoidanceCandidateId = 'base'
  private activeCandidateAtMs = 0
  private clearSinceMs: number | null = null
  private lastSafePosition = new THREE.Vector3()
  private hasLastSafePosition = false

  reset(): void {
    this.activeCandidateId = 'base'
    this.activeCandidateAtMs = 0
    this.clearSinceMs = null
    this.lastSafePosition.set(0, 0, 0)
    this.hasLastSafePosition = false
  }

  apply(params: CameraAvoidanceConstraintParams): CameraAvoidanceUpdateResult {
    const nowMs = readNowMs(params.nowMs)
    const worldUp = CAMERA_AVOIDANCE_WORLD_UP
    const pivot = params.anchor.clone().addScaledVector(worldUp, params.props.pivotHeight)
    const baseDirection = params.position.clone().sub(pivot)
    const baseDistance = baseDirection.length()

    if (!Number.isFinite(baseDistance) || baseDistance <= 1e-4) {
      this.reset()
      return {
        obstructed: false,
        candidateId: 'base',
        idealDistance: 0,
        safeDistance: 0,
        targetPosition: params.position.clone(),
      }
    }

    baseDirection.multiplyScalar(1 / baseDistance)
    const cameraRight = new THREE.Vector3().crossVectors(worldUp, baseDirection)
    if (cameraRight.lengthSq() <= 1e-8) {
      cameraRight.set(1, 0, 0)
    } else {
      cameraRight.normalize()
    }

    const candidates = this.buildCandidates({
      basePosition: params.position,
      worldUp,
      cameraRight,
      props: params.props,
    })
    const evaluateCandidate = (candidate: CameraAvoidanceCandidate): void => {
      candidate.fullDistance = candidate.position.distanceTo(pivot)
      if (candidate.fullDistance <= 1e-4) {
        candidate.safeDistance = 0
        candidate.meetsMinimum = false
        return
      }
      const hit = params.query({
        from: pivot,
        to: candidate.position,
        radius: params.props.probeRadius,
        ignoreNodeIds: params.ignoreNodeIds,
      })
      candidate.safeDistance = safeDistanceFromHit(candidate.fullDistance, hit)
      candidate.meetsMinimum =
        candidate.safeDistance + 1e-4 >= Math.min(params.props.minimumDistance, candidate.fullDistance)
    }

    const base = candidates[0]!
    evaluateCandidate(base)
    const obstructed = base.safeDistance + 1e-4 < base.fullDistance
    const needsTightSpaceAssist =
      obstructed
      && base.safeDistance + 1e-4 < Math.min(params.props.minimumDistance, base.fullDistance)
    if (needsTightSpaceAssist) {
      for (let index = 1; index < candidates.length; index += 1) {
        evaluateCandidate(candidates[index]!)
      }
    }
    let selectedCandidate = base

    if (obstructed) {
      if (needsTightSpaceAssist) {
        const viable = candidates
          .filter((candidate) => candidate.meetsMinimum)
          .sort((left, right) => (
            left.deviation - right.deviation
            || right.safeDistance - left.safeDistance
          ))
        const activeCandidate = candidates.find((candidate) => candidate.id === this.activeCandidateId) ?? null
        const canSwitch = nowMs - this.activeCandidateAtMs >= CAMERA_AVOIDANCE_SWITCH_INTERVAL_MS
        const best = viable[0] ?? null

        if (activeCandidate && activeCandidate.meetsMinimum) {
          selectedCandidate = activeCandidate
        }

        if (best) {
          const activeImprovement = best.safeDistance - selectedCandidate.safeDistance
          const shouldSwitch =
            selectedCandidate.id === 'base'
            || (
              canSwitch
              && (
                selectedCandidate.deviation - best.deviation > CAMERA_AVOIDANCE_MIN_IMPROVEMENT
                || activeImprovement > params.props.probeRadius
              )
            )
          if (shouldSwitch) {
            selectedCandidate = best
          }
        } else {
          selectedCandidate = candidates.reduce((bestFallback, candidate) => {
            if (candidate.safeDistance > bestFallback.safeDistance + 1e-4) {
              return candidate
            }
            if (
              Math.abs(candidate.safeDistance - bestFallback.safeDistance) <= 1e-4
              && candidate.deviation < bestFallback.deviation
            ) {
              return candidate
            }
            return bestFallback
          }, candidates[0]!)
        }
      }

      if (selectedCandidate.id !== this.activeCandidateId) {
        this.activeCandidateId = selectedCandidate.id
        this.activeCandidateAtMs = nowMs
      }
      this.clearSinceMs = null

      const safeDistance = Math.max(
        CAMERA_AVOIDANCE_MIN_CLEARANCE,
        Math.min(selectedCandidate.fullDistance, selectedCandidate.safeDistance),
      )
      const direction = selectedCandidate.position.clone().sub(pivot)
      if (direction.lengthSq() <= 1e-8) {
        direction.copy(baseDirection)
      } else {
        direction.normalize()
      }
      const constrainedPosition = pivot.clone().addScaledVector(direction, safeDistance)

      if (this.hasLastSafePosition) {
        const currentDistance = this.lastSafePosition.distanceTo(pivot)
        const pullInSpeed = currentDistance - safeDistance > 1.5
          ? CAMERA_AVOIDANCE_FAST_PULL_IN_SPEED
          : CAMERA_AVOIDANCE_PULL_IN_SPEED
        const pullInAlpha = params.deltaSeconds > 0
          ? computeFollowLerpAlpha(params.deltaSeconds, pullInSpeed)
          : 1
        const remainingDistance = this.lastSafePosition.distanceTo(constrainedPosition)
        const maxStep = Math.min(
          CAMERA_AVOIDANCE_MAX_PULL_STEP_METERS,
          CAMERA_AVOIDANCE_MAX_PULL_SPEED_MPS * params.deltaSeconds,
        )
        if (params.deltaSeconds <= 0) {
          this.lastSafePosition.copy(constrainedPosition)
        } else if (remainingDistance > 1e-6 && remainingDistance * pullInAlpha > maxStep) {
          this.lastSafePosition.lerp(
            constrainedPosition,
            maxStep / remainingDistance,
          )
        } else {
          this.lastSafePosition.lerp(constrainedPosition, pullInAlpha)
        }
      } else {
        this.lastSafePosition.copy(constrainedPosition)
        this.hasLastSafePosition = true
      }
      params.camera.position.copy(this.lastSafePosition)
      params.camera.lookAt(params.target)
      return {
        obstructed: true,
        candidateId: selectedCandidate.id,
        idealDistance: baseDistance,
        safeDistance,
        targetPosition: params.camera.position.clone(),
      }
    }

    if (this.clearSinceMs === null) {
      this.clearSinceMs = nowMs
    }
    const returnReadyAtMs = this.clearSinceMs + params.props.returnDelaySeconds * 1000
    const returnPosition = params.position.clone()
    if (nowMs < returnReadyAtMs && this.hasLastSafePosition) {
      params.camera.position.copy(this.lastSafePosition)
    } else {
      const returnAlpha = params.deltaSeconds > 0
        ? computeFollowLerpAlpha(params.deltaSeconds, params.props.returnSpeed)
        : 1
      if (returnAlpha >= 1 || !this.hasLastSafePosition) {
        params.camera.position.copy(returnPosition)
      } else {
        const remainingDistance = this.lastSafePosition.distanceTo(returnPosition)
        const maxStep = Math.min(
          CAMERA_AVOIDANCE_MAX_RETURN_STEP_METERS,
          CAMERA_AVOIDANCE_MAX_RETURN_SPEED_MPS * params.deltaSeconds,
        )
        const moveDistance = Math.min(
          remainingDistance,
          Math.min(remainingDistance * returnAlpha, maxStep),
        )
        if (remainingDistance > 1e-6) {
          params.camera.position
            .copy(this.lastSafePosition)
            .lerp(returnPosition, moveDistance / remainingDistance)
        } else {
          params.camera.position.copy(returnPosition)
        }
      }
      this.lastSafePosition.copy(params.camera.position)
      this.hasLastSafePosition = true
    }
    this.activeCandidateId = 'base'
    params.camera.lookAt(params.target)
    return {
      obstructed: false,
      candidateId: 'base',
      idealDistance: baseDistance,
      safeDistance: baseDistance,
      targetPosition: params.camera.position.clone(),
    }
  }

  private buildCandidates(params: {
    basePosition: THREE.Vector3
    worldUp: THREE.Vector3
    cameraRight: THREE.Vector3
    props: CameraAvoidanceComponentProps
  }): CameraAvoidanceCandidate[] {
    const basePosition = params.basePosition.clone()
    const candidates: CameraAvoidanceCandidate[] = [
      this.createCandidate('base', basePosition, 0),
    ]
    if (params.props.raiseEnabled && params.props.raiseHeight > 1e-4) {
      candidates.push(this.createCandidate(
        'raised',
        basePosition.clone().addScaledVector(params.worldUp, params.props.raiseHeight),
        params.props.raiseHeight,
      ))
    }
    if (params.props.shoulderEnabled && params.props.shoulderOffset > 1e-4) {
      const left = basePosition.clone().addScaledVector(params.cameraRight, -params.props.shoulderOffset)
      const right = basePosition.clone().addScaledVector(params.cameraRight, params.props.shoulderOffset)
      candidates.push(
        this.createCandidate('shoulder-left', left, params.props.shoulderOffset),
        this.createCandidate('shoulder-right', right, params.props.shoulderOffset),
      )
      if (params.props.raiseEnabled && params.props.raiseHeight > 1e-4) {
        candidates.push(
          this.createCandidate(
            'raised-shoulder-left',
            left.clone().addScaledVector(params.worldUp, params.props.raiseHeight),
            Math.hypot(params.props.shoulderOffset, params.props.raiseHeight),
          ),
          this.createCandidate(
            'raised-shoulder-right',
            right.clone().addScaledVector(params.worldUp, params.props.raiseHeight),
            Math.hypot(params.props.shoulderOffset, params.props.raiseHeight),
          ),
        )
      }
    }
    return candidates
  }

  private createCandidate(
    id: CameraAvoidanceCandidateId,
    position: THREE.Vector3,
    deviation: number,
  ): CameraAvoidanceCandidate {
    return {
      id,
      position,
      deviation,
      fullDistance: 0,
      safeDistance: 0,
      meetsMinimum: false,
    }
  }
}
