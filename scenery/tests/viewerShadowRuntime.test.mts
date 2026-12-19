import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { ViewerShadowRuntime } from '../common/utils/viewerShadowRuntime.ts'
import { resolveViewerRenderOptimizationBudget } from '../common/utils/viewerRenderOptimization.ts'

function createRenderer() {
  return {
    shadowMap: {
      enabled: true,
      autoUpdate: true,
      needsUpdate: false,
    },
  } as unknown as THREE.WebGLRenderer
}

function createFullBudget() {
  return resolveViewerRenderOptimizationBudget({
    adaptiveMode: 'full',
    profileQuality: null,
    memoryState: 'normal',
    webgl2: true,
    enabled: true,
  })
}

test('static shadow maps freeze for camera motion and refresh for caster motion', () => {
  const root = new THREE.Group()
  const light = new THREE.DirectionalLight()
  light.castShadow = true
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
  mesh.castShadow = true
  root.add(light, mesh)
  const renderer = createRenderer()
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
  camera.position.set(0, 2, 8)
  camera.lookAt(0, 0, 0)
  const runtime = new ViewerShadowRuntime(root, renderer, { refreshIntervalMs: 100 })
  const budget = createFullBudget()

  runtime.update(camera, budget, 0, true)
  assert.equal(renderer.shadowMap.autoUpdate, false)
  assert.equal(renderer.shadowMap.needsUpdate, true)
  const forcedAfterFirstFrame = runtime.stats().forcedUpdateCount
  // WebGLRenderer clears this after consuming the requested shadow update.
  renderer.shadowMap.needsUpdate = false

  camera.position.x += 2
  runtime.update(camera, budget, 300, true)
  assert.equal(renderer.shadowMap.needsUpdate, false)
  assert.equal(runtime.stats().forcedUpdateCount, forcedAfterFirstFrame)

  mesh.position.x = 3
  runtime.update(camera, budget, 600, true)
  assert.equal(renderer.shadowMap.needsUpdate, true)
  assert.equal(runtime.stats().forcedUpdateCount, forcedAfterFirstFrame + 1)

  runtime.dispose()
  assert.equal(renderer.shadowMap.autoUpdate, true)
})

test('skinned casters keep regular shadow updates enabled', () => {
  const root = new THREE.Group()
  const light = new THREE.DirectionalLight()
  light.castShadow = true
  const geometry = new THREE.CylinderGeometry(0.2, 0.2, 1, 4, 1)
  const skinned = new THREE.SkinnedMesh(
    geometry,
    new THREE.MeshStandardMaterial(),
  )
  skinned.bind(new THREE.Skeleton([
    new THREE.Bone(),
    new THREE.Bone(),
  ]), new THREE.Matrix4())
  skinned.castShadow = true
  root.add(light, skinned)
  const renderer = createRenderer()
  const runtime = new ViewerShadowRuntime(root, renderer, { refreshIntervalMs: 100 })
  runtime.update(
    new THREE.PerspectiveCamera(),
    createFullBudget(),
    0,
    true,
  )
  assert.equal(renderer.shadowMap.autoUpdate, true)
  assert.equal(runtime.stats().dynamicCasterCount, 1)
  runtime.dispose()
})

test('balanced shadow budget suppresses only small distant casters with hysteresis', () => {
  const root = new THREE.Group()
  const light = new THREE.DirectionalLight()
  light.castShadow = true
  const small = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshStandardMaterial())
  small.position.set(0, 0, -30)
  small.castShadow = true
  root.add(light, small)
  const renderer = createRenderer()
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200)
  camera.position.set(0, 0, 0)
  const budget = resolveViewerRenderOptimizationBudget({
    adaptiveMode: 'full',
    profileQuality: 'balanced',
    memoryState: 'normal',
    webgl2: true,
    enabled: true,
  })
  const runtime = new ViewerShadowRuntime(root, renderer, { refreshIntervalMs: 100 })
  runtime.update(camera, budget, 0, true)
  assert.equal(small.castShadow, false)
  assert.equal(runtime.stats().disabledCasterCount, 1)

  small.position.z = -2
  runtime.update(camera, budget, 300, true)
  assert.equal(small.castShadow, true)
  assert.equal(runtime.stats().disabledCasterCount, 0)
  runtime.dispose()
})
