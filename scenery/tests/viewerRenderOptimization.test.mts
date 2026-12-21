import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { ViewerRenderOptimizer } from '../common/utils/viewerRenderOptimizer.ts'
import {
  createViewerShadowCasterPolicy,
  createViewerShadowUpdateTracker,
  isViewerStaticBatchEligible,
  resolveViewerRenderOptimizationBudget,
} from '../common/utils/viewerRenderOptimization.ts'

const enabledInput = {
  adaptiveMode: 'full' as const,
  profileQuality: 'balanced' as const,
  memoryState: 'normal' as const,
  webgl2: true,
  enabled: true,
}

test('default full quality does not silently simplify authored shadows', () => {
  const budget = resolveViewerRenderOptimizationBudget({
    ...enabledInput,
    profileQuality: null,
  })
  assert.equal(budget.tier, 'full')
  assert.equal(budget.shadowCasters.enabled, false)
  assert.equal(budget.batchingEnabled, true)
})

test('batching-only mode neither creates a shadow tracker nor changes renderer shadow state', () => {
  const shadowMap = {
    enabled: true,
    autoUpdate: true,
    needsUpdate: false,
  }
  const renderer = { shadowMap } as unknown as THREE.WebGLRenderer
  const optimizer = new ViewerRenderOptimizer(
    new THREE.Group(),
    renderer,
    {
      enableShadowTracking: false,
      rescanIntervalMs: 60_000,
    },
  )
  optimizer.update({
    camera: new THREE.PerspectiveCamera(),
    budget: resolveViewerRenderOptimizationBudget({
      ...enabledInput,
      profileQuality: null,
    }),
    nowMs: 1,
    shadowsEnabled: true,
  })

  assert.equal(optimizer.stats()?.shadows.trackedCasterCount, 0)
  assert.equal(shadowMap.autoUpdate, true)
  assert.equal(shadowMap.needsUpdate, false)
  optimizer.dispose()
})

test('balanced quality only simplifies distant and projected-small casters', () => {
  const budget = resolveViewerRenderOptimizationBudget(enabledInput)
  assert.equal(budget.tier, 'balanced')
  const policy = createViewerShadowCasterPolicy(budget.shadowCasters)

  assert.equal(policy.evaluate('small-far', {
    projectedAreaFraction: 0.0002,
    distance: 14,
    dynamic: false,
    excluded: false,
  }), false)
  assert.equal(policy.evaluate('small-near', {
    projectedAreaFraction: 0.0002,
    distance: 8,
    dynamic: false,
    excluded: false,
  }), true)
  assert.equal(policy.evaluate('large-far', {
    projectedAreaFraction: 0.01,
    distance: 40,
    dynamic: false,
    excluded: false,
  }), true)
  assert.equal(policy.evaluate('dynamic', {
    projectedAreaFraction: 0.00001,
    distance: 40,
    dynamic: true,
    excluded: false,
  }), true)
  assert.equal(policy.evaluate('excluded', {
    projectedAreaFraction: 0.00001,
    distance: 40,
    dynamic: false,
    excluded: true,
  }), true)
})

test('caster restoration requires hysteresis and removal from the budget is immediate', () => {
  const budget = resolveViewerRenderOptimizationBudget(enabledInput)
  const policy = createViewerShadowCasterPolicy(budget.shadowCasters)
  const sample = {
    projectedAreaFraction: 0.0002,
    distance: 20,
    dynamic: false,
    excluded: false,
  }
  assert.equal(policy.evaluate('furniture', sample), false)
  assert.equal(policy.evaluate('furniture', {
    ...sample,
    projectedAreaFraction: budget.shadowCasters.cullAreaFraction * 1.25,
  }), false)
  assert.equal(policy.evaluate('furniture', {
    ...sample,
    projectedAreaFraction: budget.shadowCasters.restoreAreaFraction,
  }), true)
  assert.equal(policy.disabledCount, 0)
  assert.equal(policy.evaluate('furniture', sample), false)
  policy.clear()
  assert.equal(policy.get('furniture'), undefined)

  const disabled = createViewerShadowCasterPolicy({
    ...budget.shadowCasters,
    enabled: false,
  })
  assert.equal(disabled.evaluate('furniture', sample), true)
})

test('shadow update tracking ignores camera-only motion and reacts to caster changes', () => {
  const tracker = createViewerShadowUpdateTracker()
  const signature = {
    key: 'table',
    matrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1]),
    instanceVersion: 1,
    positionVersion: 1,
    materialVersion: 1,
    castShadow: true,
    visible: true,
  }
  assert.deepEqual(tracker.plan([signature], false), {
    autoUpdate: false,
    needsUpdate: true,
    dynamicCasterCount: 0,
    changedCasterCount: 1,
  })
  assert.equal(tracker.plan([signature], false).needsUpdate, false)

  const moved = {
    ...signature,
    matrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2.5, 3, 4, 1]),
  }
  assert.equal(tracker.plan([moved], false).needsUpdate, true)
  assert.equal(tracker.plan([moved], false).needsUpdate, false)
  assert.equal(tracker.plan([moved], true).autoUpdate, true)
  assert.equal(tracker.plan([moved], true).needsUpdate, false)
})

const eligible = {
  meshVisible: true,
  ancestorsVisible: true,
  renderOrder: 0,
  layersMask: 1,
  customMeshHooks: false,
  excluded: false,
  instanced: false,
  skinned: false,
  morphing: false,
  materialArray: false,
  materialVisible: true,
  transparent: false,
  transmissive: false,
  wireframe: false,
  customMaterialHooks: false,
  shaderMaterial: false,
  negativeDeterminant: false,
  positionAttribute: true,
  interleavedAttribute: false,
  partialDrawRange: false,
  supportedAttributes: true,
}

test('static batching is restricted to stable, opaque, compatible meshes', () => {
  assert.equal(isViewerStaticBatchEligible(eligible), true)
  for (const key of [
    'transparent',
    'transmissive',
    'skinned',
    'morphing',
    'instanced',
    'customMeshHooks',
    'customMaterialHooks',
    'shaderMaterial',
    'negativeDeterminant',
    'interleavedAttribute',
    'partialDrawRange',
    'excluded',
  ] as const) {
    assert.equal(isViewerStaticBatchEligible({ ...eligible, [key]: true }), false, key)
  }
})
