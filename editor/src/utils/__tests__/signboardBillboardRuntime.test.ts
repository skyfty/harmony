import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@schema/canvas', () => ({
  createCanvas: (width: number, height: number) => {
    const context = new Proxy<Record<PropertyKey, unknown>>({
      canvas: null,
      measureText: (text: string) => ({ width: text.length * 12 }),
      createLinearGradient: () => ({ addColorStop: () => undefined }),
    }, {
      get(target, property) {
        if (property in target) {
          return target[property]
        }
        return () => undefined
      },
      set(target, property, value) {
        target[property] = value
        return true
      },
    })
    const canvas = {
      width,
      height,
      getContext: () => context,
    }
    context.canvas = canvas
    return canvas
  },
}))

import {
  disposeSignboardBillboards,
  evaluateSignboardNodeVisibility,
  syncSignboardBillboards,
} from '@schema/overlay'

const NODE_ID = 'signboard-node'

function createCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 1000)
  camera.position.set(0, 3.45, 12)
  camera.updateMatrixWorld(true)
  return camera
}

function findBillboard(scene: THREE.Scene): THREE.Sprite | undefined {
  return scene.children.find((child) => (
    child.userData.harmonyRuntimeSignboardBillboard === true
  )) as THREE.Sprite | undefined
}

describe('Signboard billboard runtime visibility', () => {
  let nowMs = 0

  beforeEach(() => {
    nowMs = 0
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs)
  })

  afterEach(() => {
    disposeSignboardBillboards()
    vi.restoreAllMocks()
  })

  it('reveals a target as soon as a moving camera brings it into the frustum', () => {
    const scene = new THREE.Scene()
    const camera = createCamera()
    const target = new THREE.Group()
    target.position.set(0, 0, 0)
    scene.add(target)
    target.updateMatrixWorld(true)

    const sync = () => syncSignboardBillboards({
      scene,
      camera,
      nodeObjectMap: new Map([[NODE_ID, target]]),
      signboardNodeIds: new Set([NODE_ID]),
      resolveLabel: () => 'Warp Gate',
      resolveDisplayOptions: () => ({
        showLabel: true,
        showDistance: true,
        showPunchBadge: true,
        showDirectionGuidance: true,
        hideWhenNotVisible: true,
        nearHideDistance: 8,
        directionGuidanceMinDistance: 10,
      }),
      viewportWidth: 800,
      viewportHeight: 600,
    })

    camera.lookAt(0, 3, 20)
    camera.updateMatrixWorld(true)
    const behindGuidance = sync()
    expect(behindGuidance).toEqual([])
    nowMs = 600
    sync()
    expect(findBillboard(scene)).toBeUndefined()

    camera.lookAt(0, 0.9, 0)
    camera.updateMatrixWorld(true)
    nowMs = 700
    const inViewGuidance = sync()

    const billboard = findBillboard(scene)
    expect(billboard).toBeDefined()
    expect(billboard?.visible).toBe(true)
    expect((billboard?.material as THREE.SpriteMaterial).opacity).toBeGreaterThan(0)
    expect(billboard?.position.toArray()).toEqual([0, 0.9, 0])
    expect(inViewGuidance).toHaveLength(1)
    expect(inViewGuidance[0]).toMatchObject({
      nodeId: NODE_ID,
      showLabel: false,
      showDistance: false,
      estimatedWidthPx: 48,
      arrowAngleDeg: 0,
    })

    nowMs = 1300
    const settledGuidance = sync()
    expect(billboard?.visible).toBe(true)
    expect(settledGuidance).toHaveLength(1)
    expect(settledGuidance[0]).toMatchObject({
      nodeId: NODE_ID,
      showLabel: false,
      showDistance: false,
      estimatedWidthPx: 48,
      arrowAngleDeg: 0,
    })
    expect(settledGuidance[0]?.yPercent).toBeLessThan(50)
  })

  it('hides an occluded billboard but still emits its direction pointer', () => {
    const scene = new THREE.Scene()
    const camera = createCamera()
    const target = new THREE.Group()
    target.add(new THREE.Mesh(
      new THREE.BoxGeometry(1, 2, 1),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    ))
    target.position.set(0, 0, -150)
    scene.add(target)

    const occluder = new THREE.Mesh(
      new THREE.BoxGeometry(8, 8, 0.2),
      new THREE.MeshBasicMaterial(),
    )
    occluder.position.set(0, 2, -40)
    scene.add(occluder)
    scene.updateMatrixWorld(true)
    occluder.updateMatrixWorld(true)

    const sync = () => syncSignboardBillboards({
      scene,
      camera,
      nodeObjectMap: new Map([[NODE_ID, target]]),
      signboardNodeIds: new Set([NODE_ID]),
      resolveLabel: () => 'Occluded target',
      resolveDisplayOptions: () => ({
        showLabel: true,
        showDistance: true,
        showPunchBadge: false,
        showDirectionGuidance: true,
        hideWhenNotVisible: true,
        nearHideDistance: 8,
        directionGuidanceMinDistance: 10,
      }),
      occlusionRoots: [target, occluder],
      viewportWidth: 800,
      viewportHeight: 600,
    })

    camera.lookAt(0, 0.9, -150)
    camera.updateMatrixWorld(true)
    const anchor = new THREE.Vector3(0, 0.9, -150)
    const rayDirection = anchor.clone().sub(camera.position)
    const rayDistance = rayDirection.length()
    const ray = new THREE.Raycaster(
      camera.position.clone(),
      rayDirection.normalize(),
      0.1,
      rayDistance - 0.15,
    )
    expect(ray.intersectObject(occluder, true).length).toBeGreaterThan(0)
    const visibility = evaluateSignboardNodeVisibility(
      target,
      anchor,
      camera,
      { occlusionRoots: [target, occluder] },
    )
    expect(visibility).toEqual({
      visible: false,
      inFrustum: true,
      occlusionChecked: true,
    })
    const movingGuidance = sync()
    expect(movingGuidance).toHaveLength(1)
    expect(movingGuidance[0]).toMatchObject({
      nodeId: NODE_ID,
      arrowAngleDeg: 0,
    })
    nowMs = 600
    const settledGuidance = sync()
    expect(settledGuidance).toHaveLength(1)
    expect(settledGuidance[0]).toMatchObject({
      nodeId: NODE_ID,
      showLabel: true,
      showDistance: true,
    })

    const billboard = findBillboard(scene)
    expect(billboard).toBeDefined()
    expect(billboard?.visible).toBe(false)

    camera.position.x = 0.05
    camera.updateMatrixWorld(true)
    nowMs = 700
    expect(sync()).toHaveLength(1)
    expect(billboard?.visible).toBe(false)
  })

  it('applies an independent direction threshold to each signboard', () => {
    const scene = new THREE.Scene()
    const camera = createCamera()
    const earlyTarget = new THREE.Group()
    const lateTarget = new THREE.Group()
    earlyTarget.add(new THREE.Mesh(
      new THREE.BoxGeometry(1, 2, 1),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    ))
    lateTarget.add(new THREE.Mesh(
      new THREE.BoxGeometry(1, 2, 1),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    ))
    scene.add(earlyTarget, lateTarget)
    scene.updateMatrixWorld(true)

    const thresholds = new Map([
      ['threshold-10', 10],
      ['threshold-20', 20],
    ])
    const sync = () => syncSignboardBillboards({
      scene,
      camera,
      nodeObjectMap: new Map([
        ['threshold-10', earlyTarget],
        ['threshold-20', lateTarget],
      ]),
      signboardNodeIds: new Set(thresholds.keys()),
      resolveLabel: (nodeId) => nodeId,
      resolveDisplayOptions: (nodeId) => ({
        showLabel: true,
        showDistance: true,
        showPunchBadge: false,
        showDirectionGuidance: true,
        hideWhenNotVisible: true,
        nearHideDistance: 8,
        directionGuidanceMinDistance: thresholds.get(nodeId) ?? 10,
      }),
      occlusionRoots: [earlyTarget, lateTarget],
      viewportWidth: 800,
      viewportHeight: 600,
    })

    camera.lookAt(0, 0.9, 0)
    camera.updateMatrixWorld(true)
    expect(sync().map((entry) => entry.nodeId)).toEqual(['threshold-10'])
    nowMs = 600
    sync()
    nowMs = 610
    const guidance = sync()

    expect(guidance.map((entry) => entry.nodeId)).toEqual(['threshold-10'])
    const billboards = scene.children.filter((child) => (
      child.userData.harmonyRuntimeSignboardBillboard === true
    )) as THREE.Sprite[]
    expect(billboards).toHaveLength(2)
    expect(billboards.every((billboard) => billboard.visible)).toBe(true)
  })

  it('keeps the arrow and card text in one screen guidance entry when combining them', () => {
    const scene = new THREE.Scene()
    const camera = createCamera()
    const target = new THREE.Group()
    target.add(new THREE.Mesh(
      new THREE.BoxGeometry(1, 2, 1),
      new THREE.MeshBasicMaterial(),
    ))
    scene.add(target)
    scene.updateMatrixWorld(true)
    camera.lookAt(0, 0.9, 0)
    camera.updateMatrixWorld(true)

    const guidance = syncSignboardBillboards({
      scene,
      camera,
      nodeObjectMap: new Map([[NODE_ID, target]]),
      signboardNodeIds: new Set([NODE_ID]),
      resolveLabel: () => 'Exit',
      resolveDisplayOptions: () => ({
        showLabel: true,
        showDistance: true,
        showPunchBadge: false,
        showDirectionGuidance: true,
        hideWhenNotVisible: true,
        nearHideDistance: 8,
        directionGuidanceMinDistance: 10,
      }),
      occlusionRoots: [target],
      viewportWidth: 800,
      viewportHeight: 600,
      combineBillboardAndGuidance: true,
    })

    const billboard = findBillboard(scene)
    expect(billboard).toBeDefined()
    expect(billboard?.visible).toBe(false)
    expect(guidance).toHaveLength(1)
    expect(guidance[0]).toMatchObject({
      nodeId: NODE_ID,
      label: 'Exit',
      showLabel: true,
      showDistance: true,
    })
    expect(guidance[0]?.estimatedWidthPx).toBeGreaterThan(48)
  })

  it('resolves node metadata once per frame and reports diagnostic timings', () => {
    const scene = new THREE.Scene()
    const camera = createCamera()
    const target = new THREE.Group()
    target.add(new THREE.Mesh(
      new THREE.BoxGeometry(1, 2, 1),
      new THREE.MeshBasicMaterial(),
    ))
    scene.add(target)
    scene.updateMatrixWorld(true)
    camera.lookAt(0, 0.9, 0)
    camera.updateMatrixWorld(true)
    const samples: Array<{
      frustumChecks: number
      occlusionChecks: number
      textureRedraws: number
      visibilityCacheHits: number
    }> = []
    let labelCalls = 0
    let optionsCalls = 0
    const sync = () => syncSignboardBillboards({
      scene,
      camera,
      nodeObjectMap: new Map([[NODE_ID, target]]),
      signboardNodeIds: new Set([NODE_ID]),
      resolveLabel: () => {
        labelCalls += 1
        return 'Cached label'
      },
      resolveDisplayOptions: () => {
        optionsCalls += 1
        return {
          showLabel: true,
          showDistance: true,
          showPunchBadge: false,
          showDirectionGuidance: true,
          hideWhenNotVisible: true,
          nearHideDistance: 8,
          directionGuidanceMinDistance: 10,
        }
      },
      occlusionRoots: [target],
      viewportWidth: 800,
      viewportHeight: 600,
      diagnostics: {
        onMetrics: (metrics) => samples.push(metrics),
      },
    })

    sync()
    nowMs = 600
    sync()
    nowMs = 610
    sync()

    expect(labelCalls).toBe(3)
    expect(optionsCalls).toBe(3)
    expect(samples).toHaveLength(3)
    expect(samples[0]).toMatchObject({
      signboardCount: 1,
      frustumChecks: 1,
      occlusionChecks: 0,
      textureRedraws: 1,
    })
    expect(samples[1]?.occlusionChecks).toBe(1)
    expect(samples[2]?.visibilityCacheHits).toBe(1)
    expect(samples[2]?.textureRedraws).toBe(0)
  })
})
