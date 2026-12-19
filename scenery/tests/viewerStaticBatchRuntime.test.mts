import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import {
  ViewerStaticBatchRuntime,
  buildViewerMaterialSignature,
} from '../common/utils/viewerStaticBatchRuntime.ts'
import { resolveViewerRenderOptimizationBudget } from '../common/utils/viewerRenderOptimization.ts'

function createBudget() {
  return resolveViewerRenderOptimizationBudget({
    adaptiveMode: 'full',
    profileQuality: null,
    memoryState: 'normal',
    webgl2: true,
    enabled: true,
  })
}

function createPlaneMesh(x: number, material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(1, 1, 1, 1)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.x = x
  mesh.userData.nodeId = `node-${x}`
  return mesh
}

test('material signatures ignore identity but retain rendering differences', () => {
  const left = new THREE.MeshStandardMaterial({ color: 0x336699, roughness: 0.7 })
  const right = new THREE.MeshStandardMaterial({ color: 0x336699, roughness: 0.7 })
  const rough = new THREE.MeshStandardMaterial({ color: 0x336699, roughness: 0.2 })
  assert.notEqual(left.uuid, right.uuid)
  assert.equal(buildViewerMaterialSignature(left), buildViewerMaterialSignature(right))
  assert.notEqual(buildViewerMaterialSignature(left), buildViewerMaterialSignature(rough))
})

test('static batch replaces compatible meshes and restores them on transform change', () => {
  const root = new THREE.Group()
  const sharedGeometry = new THREE.BoxGeometry(1, 1, 1)
  const material = new THREE.MeshStandardMaterial({ color: 0x884422 })
  const left = new THREE.Mesh(sharedGeometry, material)
  const right = new THREE.Mesh(sharedGeometry, material.clone())
  left.position.x = -2
  right.position.x = 2
  left.userData.nodeId = 'left'
  right.userData.nodeId = 'right'
  root.add(left, right)
  const runtime = new ViewerStaticBatchRuntime(root, { maxBuildsPerUpdate: 1 })
  runtime.update(0, createBudget())

  assert.equal(runtime.stats().activeBatchCount, 1)
  assert.equal(runtime.stats().sourceMeshCount, 2)
  assert.equal(left.visible, false)
  assert.equal(right.visible, false)
  const batch = root.children.find((child) => child.userData.renderOptimizationBatch === true)
  assert.ok(batch)
  assert.deepEqual(batch.userData.renderOptimizationSourceNodes, ['left', 'right'])
  assert.equal(batch.castShadow, false)

  const raycaster = new THREE.Raycaster()
  raycaster.set(new THREE.Vector3(-2, 0, 5), new THREE.Vector3(0, 0, -1))
  const hits = raycaster.intersectObject(root, true)
  assert.equal(hits[0]?.object, left)

  right.position.x = 4
  runtime.update(16, createBudget())
  assert.equal(runtime.stats().activeBatchCount, 0)
  assert.equal(left.visible, true)
  assert.equal(right.visible, true)
  assert.equal(
    root.children.some((child) => child.userData.renderOptimizationBatch === true),
    false,
  )
  runtime.dispose()
})

test('transparent and excluded meshes are never hidden behind a batch', () => {
  const root = new THREE.Group()
  const transparent = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 })
  const opaque = new THREE.MeshStandardMaterial()
  for (const [x, material] of [[-2, transparent], [0, transparent], [2, opaque], [4, opaque]] as const) {
    const mesh = createPlaneMesh(x, material)
    if (x === 4) {
      mesh.userData.renderOptimization = { excludeBatch: true }
    }
    root.add(mesh)
  }
  const runtime = new ViewerStaticBatchRuntime(root, { maxBuildsPerUpdate: 1 })
  runtime.update(0, createBudget())
  const opaqueMeshes = root.children.filter((child) => (
    child instanceof THREE.Mesh
    && child.material === opaque
  ))
  assert.deepEqual(opaqueMeshes.map((mesh) => mesh.visible), [true, true])
  assert.equal(runtime.stats().activeBatchCount, 0)
  runtime.dispose()
})
