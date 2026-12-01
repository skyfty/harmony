import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  buildMoveToCharacterTargetPose,
  buildMoveToTargetPose,
} from '@schema/behaviors/moveToRuntime'

describe('buildMoveToCharacterTargetPose', () => {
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
})
