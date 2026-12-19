import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { ViewerInstancedBatchRuntime } from '../common/utils/viewerInstancedBatchRuntime.ts'
import { resolveViewerRenderOptimizationBudget } from '../common/utils/viewerRenderOptimization.ts'

function budget() {
  return resolveViewerRenderOptimizationBudget({
    adaptiveMode: 'full',
    profileQuality: null,
    memoryState: 'normal',
    webgl2: true,
    enabled: true,
  })
}

function createSource(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, 2)
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(x, 0, 0))
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(x + 2, 0, 0))
  mesh.instanceMatrix.needsUpdate = true
  mesh.computeBoundingSphere()
  mesh.userData.nodeId = `instances-${x}`
  return mesh
}

test('equivalent instance handles become one bounded runtime submission', () => {
  const root = new THREE.Group()
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  const material = new THREE.MeshStandardMaterial({ color: 0x225588 })
  const left = createSource(geometry, material, -4)
  const right = createSource(geometry.clone(), material.clone(), 4)
  root.add(left, right)
  const runtime = new ViewerInstancedBatchRuntime(root)

  runtime.update(0, budget())
  assert.deepEqual({
    active: runtime.stats().activeBatchCount,
    sources: runtime.stats().sourceMeshCount,
    instances: runtime.stats().sourceInstanceCount,
  }, {
    active: 1,
    sources: 2,
    instances: 4,
  })
  assert.equal(left.visible, false)
  assert.equal(right.visible, false)
  const output = root.children.find((child) => (
    child.userData.renderOptimizationBatch === true
  )) as THREE.InstancedMesh
  assert.equal(output.isInstancedMesh, true)
  assert.equal(output.count, 4)

  const raycaster = new THREE.Raycaster()
  raycaster.set(new THREE.Vector3(-4, 0, 5), new THREE.Vector3(0, 0, -1))
  const hits = raycaster.intersectObject(root, true)
  assert.equal(hits[0]?.object, left)
  assert.equal((hits[0] as THREE.Intersection & { instanceId?: number }).instanceId, 0)
  runtime.dispose()
})

test('an instance count change restores every source handle', () => {
  const root = new THREE.Group()
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  const material = new THREE.MeshStandardMaterial()
  const left = createSource(geometry, material, -4)
  const right = createSource(geometry, material.clone(), 4)
  root.add(left, right)
  const runtime = new ViewerInstancedBatchRuntime(root)
  runtime.update(0, budget())
  assert.equal(runtime.stats().activeBatchCount, 1)

  right.count = 1
  runtime.update(16, budget())
  assert.equal(runtime.stats().activeBatchCount, 0)
  assert.equal(left.visible, true)
  assert.equal(right.visible, true)
  runtime.dispose()
})
