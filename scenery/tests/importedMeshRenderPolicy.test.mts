import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import {
  IMPORTED_SHADOW_CASTER_MAX_TRIANGLES,
  applyImportedMeshRenderPolicy,
  resolveImportedMeshTriangleCount,
} from '../../schema/importedMeshRenderPolicy.ts'

function createMesh(triangleCount: number, side = THREE.FrontSide): THREE.Mesh {
  const geometry = new THREE.BufferGeometry()
  ;(geometry as unknown as { index: { count: number } }).index = {
    count: triangleCount * 3,
  }
  geometry.drawRange.start = 0
  geometry.drawRange.count = Infinity
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ side }),
  )
}

test('keeps authored material side while selecting shadow participation by triangle cost', () => {
  const mesh = createMesh(IMPORTED_SHADOW_CASTER_MAX_TRIANGLES, THREE.DoubleSide)
  const material = mesh.material as THREE.MeshBasicMaterial

  const policy = applyImportedMeshRenderPolicy(mesh)

  assert.equal(policy.triangleCount, IMPORTED_SHADOW_CASTER_MAX_TRIANGLES)
  assert.equal(policy.castShadow, true)
  assert.equal(policy.receiveShadow, true)
  assert.equal(material.side, THREE.DoubleSide)
  assert.equal(mesh.castShadow, true)
  assert.equal(mesh.receiveShadow, true)
})

test('keeps oversized imported meshes out of the shadow pass', () => {
  const mesh = createMesh(IMPORTED_SHADOW_CASTER_MAX_TRIANGLES + 1, THREE.BackSide)
  const material = mesh.material as THREE.MeshBasicMaterial

  const policy = applyImportedMeshRenderPolicy(mesh)

  assert.equal(policy.triangleCount, IMPORTED_SHADOW_CASTER_MAX_TRIANGLES + 1)
  assert.equal(policy.castShadow, false)
  assert.equal(policy.receiveShadow, true)
  assert.equal(material.side, THREE.BackSide)
  assert.equal(mesh.castShadow, false)
})

test('counts every instance when deciding imported shadow cost', () => {
  const geometry = createMesh(60_000).geometry
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshBasicMaterial(),
    2,
  )

  assert.equal(resolveImportedMeshTriangleCount(mesh), 120_000)
  assert.equal(applyImportedMeshRenderPolicy(mesh).castShadow, false)
})

test('respects the geometry draw range', () => {
  const mesh = createMesh(120_000)
  mesh.geometry.drawRange.start = 90_000
  mesh.geometry.drawRange.count = 30_000

  assert.equal(resolveImportedMeshTriangleCount(mesh), 10_000)
})

