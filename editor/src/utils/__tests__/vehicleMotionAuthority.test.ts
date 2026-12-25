import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { VehicleMotionAuthorityController } from '@schema/vehicleMotionAuthority'

function createVehicleBinding() {
  const object = new THREE.Group()
  object.position.set(4, 0.75, -2)
  object.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.6)
  const body = {
    collisionResponse: true,
    collisionFilterMask: 0xffff,
    collisionFilterGroup: 1,
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    velocity: new THREE.Vector3(),
    angularVelocity: new THREE.Vector3(),
    sleep: () => undefined,
  }
  return { object, body }
}

describe('vehicle motion authority', () => {
  it('lets a Guide Route own the render pose until kinematic travel ends', () => {
    const authority = new VehicleMotionAuthorityController()
    const { object, body } = createVehicleBinding()

    authority.beginAutoSurface('vehicle', {
      body,
      bodies: [body],
      object,
      orientationAdjustment: null,
    })

    expect(authority.getState('vehicle')).toBe('auto-surface')
    expect(authority.shouldWritePhysicsToObject('vehicle')).toBe(false)
    expect(body.collisionResponse).toBe(false)
    expect(body.collisionFilterMask).toBe(0)
    expect(body.collisionFilterGroup).toBe(0)

    object.position.set(8, 1, 3)
    object.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.4)
    authority.endAutoSurface('vehicle')

    expect(authority.shouldWritePhysicsToObject('vehicle')).toBe(true)
    expect(body.collisionResponse).toBe(true)
    expect(body.collisionFilterMask).toBe(0xffff)
    expect(body.collisionFilterGroup).toBe(1)
    expect(body.position.distanceTo(object.position)).toBeLessThan(1e-6)
    const bodyForward = new THREE.Vector3(1, 0, 0).applyQuaternion(body.quaternion)
    const objectForward = new THREE.Vector3(1, 0, 0).applyQuaternion(object.quaternion)
    expect(bodyForward.distanceTo(objectForward)).toBeLessThan(1e-6)
  })
})
