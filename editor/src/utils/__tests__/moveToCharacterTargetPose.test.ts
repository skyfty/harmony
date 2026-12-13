import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  buildMoveToCharacterTargetPose,
  buildMoveToCharacterTargetPoseOnSurface,
  buildMoveToGroundProbe,
  buildMoveToTargetPose,
  resolveMoveToGroundSurfaceY,
  shouldSyncMoveToCharacterCamera,
} from '@schema/behaviors/moveToRuntime'

describe('Move To camera synchronization', () => {
  it('syncs only when the moved subject is the active controlled character', () => {
    expect(shouldSyncMoveToCharacterCamera({
      subjectType: 'character',
      subjectNodeId: 'hero',
      controlledCharacterNodeId: 'hero',
    })).toBe(true)
    expect(shouldSyncMoveToCharacterCamera({
      subjectType: 'character',
      subjectNodeId: 'hero',
      controlledCharacterNodeId: 'hero',
      cameraShotActive: true,
    })).toBe(false)
    expect(shouldSyncMoveToCharacterCamera({
      subjectType: 'character',
      subjectNodeId: 'hero',
      controlledCharacterNodeId: 'hero',
      cameraShotFinalPoseHeld: true,
    })).toBe(true)
    expect(shouldSyncMoveToCharacterCamera({
      subjectType: 'character',
      subjectNodeId: 'other-character',
      controlledCharacterNodeId: 'hero',
    })).toBe(false)
    expect(shouldSyncMoveToCharacterCamera({
      subjectType: 'vehicle',
      subjectNodeId: 'hero',
      controlledCharacterNodeId: 'hero',
    })).toBe(false)
  })
})

describe('buildMoveToCharacterTargetPose', () => {
  it('preserves the exact target-node world quaternion', () => {
    const targetQuaternion = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-Math.PI, -1.5648074477206109, -Math.PI, 'XYZ'),
    ).normalize()

    const target = buildMoveToTargetPose(
      new THREE.Vector3(437.4190697852488, 15.660503831862, -31.902901022050976),
      targetQuaternion,
    )

    expect(target.quaternion.angleTo(targetQuaternion)).toBeLessThan(1e-8)
    expect(target.forward.distanceTo(
      new THREE.Vector3(1, 0, 0).applyQuaternion(targetQuaternion),
    )).toBeLessThan(1e-8)
    expect(target.up.distanceTo(
      new THREE.Vector3(0, 1, 0).applyQuaternion(targetQuaternion),
    )).toBeLessThan(1e-8)
  })

  it('moves a feet anchor to the character body center', () => {
    const target = buildMoveToTargetPose(
      new THREE.Vector3(1, 2, 3),
      new THREE.Quaternion(),
    )
    const bodyPose = buildMoveToCharacterTargetPose(target, {
      colliderRadius: 0.35,
      colliderHeight: 1.7,
    })

    expect(bodyPose.position.x).toBeCloseTo(1, 6)
    expect(bodyPose.position.y).toBeCloseTo(2.85, 6)
    expect(bodyPose.position.z).toBeCloseTo(3, 6)
    expect(target.position.y).toBeCloseTo(2, 6)
  })

  it('uses the target surface up axis for sloped destinations', () => {
    const targetQuaternion = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      Math.PI / 4,
    )
    const target = buildMoveToTargetPose(
      new THREE.Vector3(0, 0, 0),
      targetQuaternion,
    )
    const bodyPose = buildMoveToCharacterTargetPose(target, {
      colliderRadius: 0.35,
      colliderHeight: 1.7,
    })

    expect(bodyPose.position.dot(target.up)).toBeCloseTo(0.85, 6)
  })

  it('sanitizes invalid collider dimensions with safe defaults', () => {
    const target = buildMoveToTargetPose(
      new THREE.Vector3(),
      new THREE.Quaternion(),
    )
    const bodyPose = buildMoveToCharacterTargetPose(target, {
      colliderRadius: Number.NaN,
      colliderHeight: Number.POSITIVE_INFINITY,
    })

    expect(bodyPose.position.y).toBeCloseTo(0.85, 6)
  })

  it('places the feet on a detected surface while preserving orientation', () => {
    const target = buildMoveToTargetPose(
      new THREE.Vector3(437.33717615679603, 16.136274218501587, -32.17921832450764),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(
        1.2444866225064837,
        1.3413661973962399,
        -1.2363388337874581,
      )),
    )
    const bodyPose = buildMoveToCharacterTargetPoseOnSurface(target, {
      colliderRadius: 0.35,
      colliderHeight: 1.7,
    }, 15.561489466845222)

    expect(bodyPose.position.distanceTo(
      buildMoveToCharacterTargetPose(target, {
        colliderRadius: 0.35,
        colliderHeight: 1.7,
      }).position,
    )).toBeCloseTo(0.554784751656365, 5)
    expect(bodyPose.position.x).not.toBeCloseTo(target.position.x, 6)
    expect(bodyPose.forward.distanceTo(target.forward)).toBeLessThan(1e-6)
    expect(bodyPose.up.distanceTo(target.up)).toBeLessThan(1e-6)
    expect(bodyPose.quaternion.angleTo(target.quaternion)).toBeLessThan(1e-6)
  })
})

describe('move to ground probing', () => {
  it('probes from just above the feet anchor down to the maximum snap depth', () => {
    const probe = buildMoveToGroundProbe(new THREE.Vector3(1, 16.136, 3))

    expect(probe.origin.toArray()).toEqual([1, 16.386, 3])
    expect(probe.target.toArray()).toEqual([1, 15.136, 3])
  })

  it('accepts a nearby upward-facing roof hit', () => {
    expect(resolveMoveToGroundSurfaceY({
      bodyId: 12,
      point: { x: 437.337, y: 15.561, z: -32.179 },
      normal: { x: 0, y: 1, z: 0 },
    }, 16.136, 7)).toBeCloseTo(15.561, 6)
    expect(resolveMoveToGroundSurfaceY({
      bodyId: 12,
      point: [437.337, 15.561, -32.179],
      normal: [0, 1, 0],
    }, 16.136, 7)).toBeCloseTo(15.561, 6)
  })

  it('rejects self hits, side walls, stale hits, and missing hits', () => {
    expect(resolveMoveToGroundSurfaceY({
      bodyId: 7,
      point: { x: 0, y: 15.5, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
    }, 16.136, 7)).toBeNull()
    expect(resolveMoveToGroundSurfaceY({
      bodyId: 12,
      point: { x: 0, y: 15.5, z: 0 },
      normal: { x: 1, y: 0.2, z: 0 },
    }, 16.136, 7)).toBeNull()
    expect(resolveMoveToGroundSurfaceY({
      bodyId: 12,
      point: { x: 0, y: 14.5, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
    }, 16.136, 7)).toBeNull()
    expect(resolveMoveToGroundSurfaceY(null, 16.136, 7)).toBeNull()
  })
})
