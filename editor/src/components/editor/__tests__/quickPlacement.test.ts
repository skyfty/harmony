import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  convertWorldDeltaToParentLocalDelta,
  resolveQuickPlacementGeometry,
  resolveVisibleSurfaceNormal,
} from '../quickPlacement'

function expectVector(actual: THREE.Vector3, expected: THREE.Vector3, precision = 6): void {
  expect(actual.x).toBeCloseTo(expected.x, precision)
  expect(actual.y).toBeCloseTo(expected.y, precision)
  expect(actual.z).toBeCloseTo(expected.z, precision)
}

function box(
  size: [number, number, number] = [2, 2, 2],
  position: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size))
  mesh.position.set(...position)
  mesh.updateMatrixWorld(true)
  return mesh
}

describe('quick placement geometry', () => {
  it('uses the center of the bottom support area on a horizontal surface', () => {
    const source = box([4, 2, 6], [20, 5, -10])
    const hit = new THREE.Vector3(-3, 7, 8)

    const result = resolveQuickPlacementGeometry(source, hit, new THREE.Vector3(0, 1, 0))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expectVector(result.contactPointWorld, new THREE.Vector3(20, 4, -10))
    expectVector(result.worldDelta, new THREE.Vector3(-23, 3, 18))
  })

  it('keeps the original orientation and uses the exposed support edge on an oblique surface', () => {
    const source = box([2, 2, 2], [8, 3, -2])
    const normal = new THREE.Vector3(1, 1, 0).normalize()
    const hit = new THREE.Vector3(12, -4, 5)

    const result = resolveQuickPlacementGeometry(source, hit, normal)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expectVector(result.contactPointWorld, new THREE.Vector3(7, 2, -2))
    expectVector(result.worldDelta, hit.clone().sub(result.contactPointWorld))
    expect(source.position.toArray()).toEqual([8, 3, -2])
  })

  it('includes renderable descendants that follow the selected group', () => {
    const source = new THREE.Group()
    const upper = box([2, 2, 2], [0, 0, 0])
    const lower = box([1, 1, 1], [3, -4, 1])
    source.add(upper, lower)
    source.position.set(10, 2, 0)
    source.updateMatrixWorld(true)

    const result = resolveQuickPlacementGeometry(
      source,
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 1, 0),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    // The lower child's bottom is at world y=-2.5 and its footprint center is x=13, z=1.
    expectVector(result.contactPointWorld, new THREE.Vector3(13, -2.5, 1))
  })

  it('ignores hidden and editor-only geometry in the support query', () => {
    const source = new THREE.Group()
    const visible = box([2, 2, 2], [0, 0, 0])
    const hidden = box([2, 20, 2], [0, -20, 0])
    hidden.visible = false
    const helper = box([2, 40, 2], [0, -40, 0])
    helper.userData.editorOnly = true
    source.add(visible, hidden, helper)
    source.updateMatrixWorld(true)

    const result = resolveQuickPlacementGeometry(
      source,
      new THREE.Vector3(),
      new THREE.Vector3(0, 1, 0),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.contactPointWorld.y).toBeCloseTo(-1)
  })

  it('evaluates the currently displayed instance matrices', () => {
    const source = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial(), 2)
    source.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-5, 1, 0))
    source.setMatrixAt(1, new THREE.Matrix4().makeTranslation(5, 1, 0))
    source.position.set(20, 4, -3)
    source.instanceMatrix.needsUpdate = true
    source.updateMatrixWorld(true)

    const result = resolveQuickPlacementGeometry(
      source,
      new THREE.Vector3(),
      new THREE.Vector3(0, 1, 0),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expectVector(result.contactPointWorld, new THREE.Vector3(20, 4, -3))
  })

  it('derives a visible-side normal from the evaluated hit triangle', () => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry())
    mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0,
      1, 0, 0,
      0, 1, 0,
    ], 3))
    mesh.updateMatrixWorld(true)
    const intersection = {
      object: mesh,
      point: new THREE.Vector3(0.25, 0.25, 0),
      face: { a: 0, b: 1, c: 2, normal: new THREE.Vector3(), materialIndex: 0 },
      distance: 1,
    } as unknown as THREE.Intersection

    const visible = resolveVisibleSurfaceNormal(intersection, new THREE.Vector3(0, 0, -1))

    expect(visible).not.toBeNull()
    expectVector(visible!.normal, new THREE.Vector3(0, 0, 1))
    expectVector(visible!.point, intersection.point)
  })

  it('converts a world delta through a rotated and non-uniformly scaled parent', () => {
    const parentWorld = new THREE.Matrix4().compose(
      new THREE.Vector3(1000, -250, 30),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, -0.7, 0.35)),
      new THREE.Vector3(2, 4, 0.5),
    )
    const localDelta = new THREE.Vector3(3, -2, 5)
    const worldDelta = localDelta.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(parentWorld))

    const converted = convertWorldDeltaToParentLocalDelta(parentWorld, worldDelta)

    expect(converted).not.toBeNull()
    expectVector(converted!, localDelta)
  })

  it('preserves a small delta between very large world coordinates', () => {
    const source = box([2, 2, 2], [1e9, 1e9 + 1, -1e9])
    const hit = new THREE.Vector3(1e9 + 2.25, 1e9 + 3.5, -1e9 - 1.75)

    const result = resolveQuickPlacementGeometry(source, hit, new THREE.Vector3(0, 1, 0))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.worldDelta.x).toBeCloseTo(2.25, 7)
    expect(result.worldDelta.y).toBeCloseTo(3.5, 7)
    expect(result.worldDelta.z).toBeCloseTo(-1.75, 7)
  })

  it('reports when the selected source has no rendered surface', () => {
    const result = resolveQuickPlacementGeometry(
      new THREE.Group(),
      new THREE.Vector3(),
      new THREE.Vector3(0, 1, 0),
    )

    expect(result).toMatchObject({ ok: false, code: 'source-has-no-surface' })
  })
})
