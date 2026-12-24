import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  cloneSetCameraFromNodeBehaviorParams,
  normalizeSetCameraFromNodeBehaviorParams,
  resolveCameraNodeReferencePose,
} from '@schema/behaviors/cameraNodeReferenceRuntime'
import { createBehaviorTemplate } from '@schema/behaviors/definitions'
import {
  registerBehaviorComponent,
  resetBehaviorRuntime,
  resolveBehaviorEvent,
  triggerBehaviorAction,
} from '@schema/behaviors/runtime'
import { shouldSyncMoveToCharacterCamera } from '@schema/behaviors/moveToRuntime'

function expectCameraAxes(
  pose: NonNullable<ReturnType<typeof resolveCameraNodeReferencePose>>,
  expectedForward: THREE.Vector3,
  expectedUp: THREE.Vector3,
): void {
  const cameraForward = new THREE.Vector3(0, 0, -1).applyQuaternion(pose.quaternion).normalize()
  const cameraUp = new THREE.Vector3(0, 1, 0).applyQuaternion(pose.quaternion).normalize()
  expect(cameraForward.distanceTo(expectedForward.normalize())).toBeLessThan(1e-7)
  expect(cameraUp.distanceTo(expectedUp.normalize())).toBeLessThan(1e-7)
  expect(pose.forward.distanceTo(cameraForward)).toBeLessThan(1e-7)
  expect(pose.up.distanceTo(cameraUp)).toBeLessThan(1e-7)
}

describe('camera node-reference runtime', () => {
  it('uses the node origin as camera position and maps X+ forward and Y+ up', () => {
    const pose = resolveCameraNodeReferencePose(
      new THREE.Vector3(12, -3, 8),
      new THREE.Quaternion(),
    )
    expect(pose).not.toBeNull()
    if (!pose) return
    expect(pose.position.toArray()).toEqual([12, -3, 8])
    expectCameraAxes(
      pose,
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
    )
  })

  it('inherits composed yaw, pitch, roll, and parent rotation', () => {
    const parent = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, -0.7, 0.1, 'XYZ'))
    const local = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, 0.9, 1.15, 'XYZ'))
    const world = parent.multiply(local).normalize()
    const pose = resolveCameraNodeReferencePose(new THREE.Vector3(4, 5, 6), world)
    expect(pose).not.toBeNull()
    if (!pose) return
    expectCameraAxes(
      pose,
      new THREE.Vector3(1, 0, 0).applyQuaternion(world),
      new THREE.Vector3(0, 1, 0).applyQuaternion(world),
    )
  })

  it('rejects non-finite positions and zero or non-finite rotations', () => {
    expect(resolveCameraNodeReferencePose(
      new THREE.Vector3(Number.NaN, 0, 0),
      new THREE.Quaternion(),
    )).toBeNull()
    expect(resolveCameraNodeReferencePose(
      new THREE.Vector3(),
      new THREE.Quaternion(0, 0, 0, 0),
    )).toBeNull()
    expect(resolveCameraNodeReferencePose(
      new THREE.Vector3(),
      new THREE.Quaternion(0, Number.POSITIVE_INFINITY, 0, 1),
    )).toBeNull()
  })

  it('normalizes and clones the node reference parameters', () => {
    expect(normalizeSetCameraFromNodeBehaviorParams({ targetNodeId: '  node-a  ' })).toEqual({
      targetNodeId: 'node-a',
    })
    expect(normalizeSetCameraFromNodeBehaviorParams({ targetNodeId: '   ' })).toEqual({
      targetNodeId: null,
    })
    const original = { targetNodeId: 'node-a' }
    const clone = cloneSetCameraFromNodeBehaviorParams(original)
    expect(clone).toEqual(original)
    expect(clone).not.toBe(original)
  })

  it('emits a synchronous continuation token and defaults to the behavior owner', () => {
    resetBehaviorRuntime()
    const template = createBehaviorTemplate('click', 'setCameraFromNode')
    expect(template.script.type).toBe('setCameraFromNode')
    if (template.script.type !== 'setCameraFromNode') {
      throw new Error('expected setCameraFromNode template')
    }
    expect(template.script.params).toEqual({ targetNodeId: null })
    registerBehaviorComponent('behavior-node', [template], new THREE.Object3D())
    const events = triggerBehaviorAction('behavior-node', 'click', {})
    const event = events.find((entry) => entry.type === 'set-camera-from-node')
    expect(event?.type).toBe('set-camera-from-node')
    if (!event || event.type !== 'set-camera-from-node') {
      throw new Error('expected node-reference camera event')
    }
    expect(event.targetNodeId).toBe('behavior-node')
    const followUps = resolveBehaviorEvent(event.token, { type: 'continue' })
    expect(followUps.some((entry) => entry.type === 'sequence-complete')).toBe(true)
    resetBehaviorRuntime()
  })

  it('emits the trimmed explicit reference node', () => {
    resetBehaviorRuntime()
    const template = createBehaviorTemplate('click', 'setCameraFromNode')
    if (template.script.type !== 'setCameraFromNode') {
      throw new Error('expected setCameraFromNode template')
    }
    template.script.params.targetNodeId = '  reference-node  '
    registerBehaviorComponent('behavior-node', [template], new THREE.Object3D())
    const events = triggerBehaviorAction('behavior-node', 'click', {})
    const event = events.find((entry) => entry.type === 'set-camera-from-node')
    expect(event?.type === 'set-camera-from-node' ? event.targetNodeId : null).toBe('reference-node')
    resetBehaviorRuntime()
  })

  it('keeps an explicit node-reference camera pose held across controlled character moves', () => {
    const options = {
      subjectType: 'character' as const,
      subjectNodeId: 'character-node',
      controlledCharacterNodeId: 'character-node',
    }
    expect(shouldSyncMoveToCharacterCamera(options)).toBe(true)
    expect(shouldSyncMoveToCharacterCamera({
      ...options,
      cameraNodeReferencePoseHeld: true,
    })).toBe(false)
  })
})
