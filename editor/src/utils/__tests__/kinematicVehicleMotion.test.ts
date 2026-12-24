import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  resolveSweptKinematicVehiclePose,
  stepKinematicVehicleMotion,
  type KinematicVehicleMotionState,
} from '@schema/kinematicVehicleMotion'

const dimensions = { width: 2.4, height: 1.4, length: 4.2 }

function createState(): KinematicVehicleMotionState {
  return {
    position: new THREE.Vector3(0, 1, 0),
    quaternion: new THREE.Quaternion(),
    velocityWorld: new THREE.Vector3(),
    yaw: 0,
    speed: 0,
    steering: 0,
    grounded: true,
    rideHeight: 0,
  }
}

function flatSurface() {
  return {
    point: new THREE.Vector3(0, 0, 0),
    normal: new THREE.Vector3(0, 1, 0),
  }
}

describe('kinematic vehicle motion', () => {
  it('accelerates, coasts, brakes, and reverses without a physics body', () => {
    const state = createState()
    const options = {
      state,
      deltaSeconds: 1 / 30,
      throttle: 1,
      steering: 0,
      brake: 0,
      forwardSoftCap: 8,
      forwardHardCap: 12,
      reverseCap: 3,
      dimensions,
      sampleSurface: flatSurface,
    }
    for (let index = 0; index < 30; index += 1) {
      stepKinematicVehicleMotion(options)
    }
    expect(state.speed).toBeGreaterThan(4)
    expect(state.position.x).toBeGreaterThan(1)

    const movingSpeed = state.speed
    for (let index = 0; index < 30; index += 1) {
      stepKinematicVehicleMotion({ ...options, throttle: 0, brake: 1 })
    }
    expect(state.speed).toBeLessThan(movingSpeed * 0.02)

    for (let index = 0; index < 20; index += 1) {
      stepKinematicVehicleMotion({ ...options, throttle: -1 })
    }
    expect(state.speed).toBeLessThan(0)
  })

  it('drops an initially elevated vehicle onto the sampled surface', () => {
    const state = createState()
    state.position.y = 120
    stepKinematicVehicleMotion({
      state,
      deltaSeconds: 1 / 60,
      throttle: 0,
      steering: 0,
      brake: 0,
      forwardSoftCap: 8,
      forwardHardCap: 12,
      reverseCap: 3,
      dimensions,
      sampleSurface: (x) => ({
        point: new THREE.Vector3(x, 42, 0),
        normal: new THREE.Vector3(0, 1, 0),
      }),
    })
    expect(state.position.y).toBeCloseTo(42, 6)
    expect(state.rideHeight).toBe(0)
    expect(state.grounded).toBe(true)
  })

  it('keeps model-origin ground clearance above the sampled surface', () => {
    const state = createState()
    state.position.y = 80
    state.rideHeight = 0.65
    stepKinematicVehicleMotion({
      state,
      deltaSeconds: 1 / 60,
      throttle: 0,
      steering: 0,
      brake: 0,
      forwardSoftCap: 8,
      forwardHardCap: 12,
      reverseCap: 3,
      dimensions,
      sampleSurface: flatSurface,
    })
    expect(state.position.y).toBeCloseTo(0.65, 6)
  })

  it('reduces uphill speed and aligns the vehicle to the sampled slope', () => {
    const flat = createState()
    const uphill = createState()
    const uphillSurface = (x: number) => ({
      point: new THREE.Vector3(x, x * 0.25, 0),
      normal: new THREE.Vector3(-0.25, 1, 0).normalize(),
    })
    const common = {
      deltaSeconds: 1 / 60,
      throttle: 1,
      steering: 0,
      brake: 0,
      forwardSoftCap: 12,
      forwardHardCap: 16,
      reverseCap: 3,
      dimensions,
    }
    for (let index = 0; index < 120; index += 1) {
      stepKinematicVehicleMotion({ ...common, state: flat, sampleSurface: flatSurface })
      stepKinematicVehicleMotion({ ...common, state: uphill, sampleSurface: uphillSurface })
    }
    expect(uphill.speed).toBeLessThan(flat.speed * 0.75)
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(uphill.quaternion)
    expect(forward.y).toBeGreaterThan(0.15)
  })

  it('stops before unsupported ground instead of falling', () => {
    const state = createState()
    const options = {
      state,
      deltaSeconds: 1 / 30,
      throttle: 1,
      steering: 0,
      brake: 0,
      forwardSoftCap: 8,
      forwardHardCap: 12,
      reverseCap: 3,
      dimensions,
      sampleSurface: (x: number) => x < 1.5 ? flatSurface() : null,
    }
    for (let index = 0; index < 120; index += 1) {
      stepKinematicVehicleMotion(options)
    }
    expect(state.position.x).toBeLessThan(1.5)
    expect(state.speed).toBe(0)
    expect(state.grounded).toBe(false)
  })

  it('stops at a discontinuous surface drop instead of snapping below a floor', () => {
    const state = createState()
    state.position.y = 8
    const options = {
      state,
      deltaSeconds: 1 / 30,
      throttle: 1,
      steering: 0,
      brake: 0,
      forwardSoftCap: 8,
      forwardHardCap: 12,
      reverseCap: 3,
      dimensions,
      sampleSurface: (x: number) => ({
        point: new THREE.Vector3(x, x < 1.5 ? 8 : 2, 0),
        normal: new THREE.Vector3(0, 1, 0),
      }),
    }
    for (let index = 0; index < 120; index += 1) {
      stepKinematicVehicleMotion(options)
    }
    // The chassis stays on the final supported footprint, with its rear
    // supports still on the upper floor, instead of falling to y=2.
    expect(state.position.x).toBeLessThan(3.1)
    expect(state.position.y).toBeGreaterThan(7.9)
    expect(state.speed).toBe(0)
  })

  it('slides a swept pose along a blocking surface without crossing it', () => {
    const resolved = resolveSweptKinematicVehiclePose({
      request: {
        fromPosition: new THREE.Vector3(0, 1, 0),
        toPosition: new THREE.Vector3(3, 1, 2),
        fromQuaternion: new THREE.Quaternion(),
        toQuaternion: new THREE.Quaternion(),
        ...dimensions,
      },
      queryPenetrations: (position) => position.x > 1
        ? [{ normal: new THREE.Vector3(-1, 0, 0), depth: position.x - 1 }]
        : [],
    })
    expect(resolved.blocked).toBe(false)
    expect(resolved.position.x).toBeLessThan(1.05)
    expect(resolved.position.z).toBeGreaterThan(1.5)
  })

  it('reports a full stop for a head-on collision', () => {
    const resolved = resolveSweptKinematicVehiclePose({
      request: {
        fromPosition: new THREE.Vector3(0, 1, 0),
        toPosition: new THREE.Vector3(3, 1, 0),
        fromQuaternion: new THREE.Quaternion(),
        toQuaternion: new THREE.Quaternion(),
        ...dimensions,
      },
      queryPenetrations: (position) => position.x > 1
        ? [{ normal: new THREE.Vector3(-1, 0, 0), depth: position.x - 1 }]
        : [],
    })
    expect(resolved.blocked).toBe(true)
    expect(resolved.position.x).toBeLessThan(1.05)
  })
})
