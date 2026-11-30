import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  isEmptyNodeTransformPivotObject,
  setTransformPivotBoundsFromObject,
} from '@/utils/transformPivot'

describe('transform pivot bounds', () => {
  it('uses the logical origin for empty nodes instead of editor marker bounds', () => {
    const emptyNode = new THREE.Object3D()
    emptyNode.userData.emptyNode = true
    emptyNode.position.set(10, 2, 3)

    const markerCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 16, 12),
      new THREE.MeshBasicMaterial(),
    )
    emptyNode.add(markerCore, new THREE.AxesHelper(0.55))
    emptyNode.updateMatrixWorld(true)

    const bounds = setTransformPivotBoundsFromObject(emptyNode, new THREE.Box3())
    const center = bounds.getCenter(new THREE.Vector3())

    expect(isEmptyNodeTransformPivotObject(emptyNode)).toBe(true)
    expect(center.toArray()).toEqual([10, 2, 3])
    expect(bounds.min.toArray()).toEqual([10, 2, 3])
    expect(bounds.max.toArray()).toEqual([10, 2, 3])
  })

  it('keeps content bounds for regular scene objects', () => {
    const root = new THREE.Object3D()
    root.position.set(4, 0, -2)
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 4, 6),
      new THREE.MeshBasicMaterial(),
    )
    mesh.position.set(1, 2, 0)
    root.add(mesh)
    root.updateMatrixWorld(true)

    const bounds = setTransformPivotBoundsFromObject(root, new THREE.Box3())

    expect(isEmptyNodeTransformPivotObject(root)).toBe(false)
    expect(bounds.getCenter(new THREE.Vector3()).toArray()).toEqual([5, 2, -2])
    expect(bounds.getSize(new THREE.Vector3()).toArray()).toEqual([2, 4, 6])
  })
})
