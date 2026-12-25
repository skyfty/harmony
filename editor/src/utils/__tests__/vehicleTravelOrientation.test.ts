import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  createHorizontalTravelQuaternion,
  createVehicleTravelQuaternion,
} from '@schema/vehicleTravelOrientation'

describe('vehicle travel orientation', () => {
  it.each([
    { forwardIndex: 0, rightIndex: 2, upIndex: 1 },
    { forwardIndex: 1, rightIndex: 0, upIndex: 2 },
    { forwardIndex: 2, rightIndex: 0, upIndex: 1 },
  ])('aligns configured Forward Axis $forwardIndex with the path tangent', ({ forwardIndex, rightIndex, upIndex }) => {
    const tangent = new THREE.Vector3(0.6, 0, -0.8).normalize()
    const quaternion = createVehicleTravelQuaternion({
      indexForwardAxis: forwardIndex,
      indexRightAxis: rightIndex,
      indexUpAxis: upIndex,
    }, tangent, new THREE.Vector3(0, 1, 0))
    const localForward = new THREE.Vector3(
      forwardIndex === 0 ? 1 : 0,
      forwardIndex === 1 ? 1 : 0,
      forwardIndex === 2 ? 1 : 0,
    )
    const actualForward = localForward.applyQuaternion(quaternion)
    expect(actualForward.x).toBeCloseTo(tangent.x, 6)
    expect(actualForward.y).toBeCloseTo(0, 6)
    expect(actualForward.z).toBeCloseTo(tangent.z, 6)
    const localUp = new THREE.Vector3(
      upIndex === 0 ? 1 : 0,
      upIndex === 1 ? 1 : 0,
      upIndex === 2 ? 1 : 0,
    )
    expect(localUp.applyQuaternion(quaternion).y).toBeGreaterThan(0.99)
  })
})

describe('character travel orientation', () => {
  it.each([
    { axis: '+x', local: new THREE.Vector3(1, 0, 0) },
    { axis: '-x', local: new THREE.Vector3(-1, 0, 0) },
    { axis: '+z', local: new THREE.Vector3(0, 0, 1) },
    { axis: '-z', local: new THREE.Vector3(0, 0, -1) },
  ])('uses Character Controller Forward Axis $axis as the forward direction', ({ local }) => {
    const tangent = new THREE.Vector3(-0.7, 0, 0.4).normalize()
    const quaternion = createHorizontalTravelQuaternion(local, tangent)
    const actualForward = local.clone().applyQuaternion(quaternion)
    expect(actualForward.x).toBeCloseTo(tangent.x, 6)
    expect(actualForward.y).toBeCloseTo(0, 6)
    expect(actualForward.z).toBeCloseTo(tangent.z, 6)
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion).y).toBeCloseTo(1, 6)
  })
})
