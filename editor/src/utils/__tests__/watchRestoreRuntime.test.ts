import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  consumeWatchRestorePose,
  createWatchRestorePoseStore,
  recordWatchRestorePose,
  resolveWatchRestorePose,
} from '@schema/behaviors/watchRestoreRuntime'

function createCameraPose() {
  return {
    position: new THREE.Vector3(8, 6, 4),
    quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5),
    up: new THREE.Vector3(0, 1, 0),
    target: new THREE.Vector3(1, 2, 3),
    projection: {
      fov: 55,
      near: 0.1,
      far: 5000,
      zoom: 1,
    },
  }
}

describe('watch restore pose snapshots', () => {
  it('clones the pre-move camera pose with the subject snapshot', () => {
    const store = createWatchRestorePoseStore()
    const camera = createCameraPose()

    expect(recordWatchRestorePose(store, {
      subjectType: 'character',
      subjectNodeId: 'character-1',
      position: new THREE.Vector3(2, 1, 3),
      quaternion: new THREE.Quaternion(),
      camera,
    })).toBe(true)

    camera.position.set(99, 99, 99)
    camera.target.set(99, 99, 99)
    camera.projection.fov = 12

    const stored = resolveWatchRestorePose(store, 'character', 'character-1')
    expect(stored?.camera?.position.toArray()).toEqual([8, 6, 4])
    expect(stored?.camera?.target.toArray()).toEqual([1, 2, 3])
    expect(stored?.camera?.projection.fov).toBe(55)
  })

  it('drops an invalid optional camera pose without blocking subject recovery', () => {
    const store = createWatchRestorePoseStore()
    const camera = createCameraPose()
    camera.projection.fov = Number.NaN

    expect(recordWatchRestorePose(store, {
      subjectType: 'character',
      subjectNodeId: 'character-1',
      position: new THREE.Vector3(2, 1, 3),
      quaternion: new THREE.Quaternion(),
      camera,
    })).toBe(true)

    const stored = resolveWatchRestorePose(store, 'character', 'character-1')
    expect(stored?.position.toArray()).toEqual([2, 1, 3])
    expect(stored?.camera).toBeUndefined()
  })

  it('consumes the subject and camera snapshot together exactly once', () => {
    const store = createWatchRestorePoseStore()
    recordWatchRestorePose(store, {
      subjectType: 'character',
      subjectNodeId: 'character-1',
      position: new THREE.Vector3(2, 1, 3),
      quaternion: new THREE.Quaternion(),
      camera: createCameraPose(),
    })

    const consumed = consumeWatchRestorePose(store, 'character', 'character-1')
    expect(consumed?.camera?.position.toArray()).toEqual([8, 6, 4])
    expect(resolveWatchRestorePose(store, 'character', 'character-1')).toBeNull()
  })
})
