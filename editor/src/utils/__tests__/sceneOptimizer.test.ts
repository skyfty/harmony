import { describe, expect, it } from 'vitest'
import { encode } from '@msgpack/msgpack'
import { strToU8, unzipSync, zipSync } from 'fflate'

import {
  buildOptimizedScenePackage,
  OPTIMIZED_SCENE_FORMAT,
  OPTIMIZED_SCENE_MANIFEST_PATH,
  parseOptimizedSceneManifest,
} from '@schema/sceneOptimizer'
import { OptimizedSceneRuntime } from '@schema/optimizedSceneRuntime'
import { OptimizedResourceStore } from '@schema/optimizedResourceStore'

function createSourcePackage() {
  const scene = {
    id: 'scene-1',
    name: 'Optimizer fixture',
    nodes: [
      {
        id: 'static-a',
        name: 'Static A',
        nodeType: 'Mesh',
        position: { x: 2, y: 0, z: 2 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        sourceAssetId: 'model-a',
        materials: [{ id: 'material-a', opaque: true }],
        components: {},
      },
      {
        id: 'static-b',
        name: 'Static B',
        nodeType: 'Mesh',
        position: { x: 3, y: 0, z: 2 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        sourceAssetId: 'model-a',
        materials: [{ id: 'material-a', opaque: true }],
        components: {},
      },
      {
        id: 'tree-reference',
        name: 'Script target',
        nodeType: 'Mesh',
        position: { x: 60, y: 0, z: 2 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        sourceAssetId: 'model-b',
        materials: [{ id: 'material-b', opaque: true }],
        components: {},
      },
      {
        id: 'logic',
        name: 'Behavior owner',
        nodeType: 'Empty',
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        components: {
          behavior: {
            props: {
              behaviors: [{
                script: {
                  type: 'hide',
                  params: { targetNodeId: 'tree-reference' },
                },
              }],
            },
          },
        },
      },
      {
        id: 'glass',
        name: 'Transparent pane',
        nodeType: 'Mesh',
        position: { x: 2, y: 0, z: 3 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        materials: [{ id: 'glass-material', transparent: true, opacity: 0.4 }],
        components: {},
      },
    ],
    assetRegistry: {
      'model-a': {
        sourceType: 'package',
        zipPath: 'resources/model-a.glb',
        bytes: 4,
        assetType: 'model',
      },
      'model-b': {
        sourceType: 'server',
        resolvedUrl: 'https://example.invalid/model-b.glb',
        bytes: 8,
        assetType: 'model',
      },
    },
  }
  const manifest = {
    format: 'harmony-scene-package',
    version: 12,
    project: { path: 'project/project.json' },
    scenes: [{ sceneId: 'scene-1', path: 'scenes/scene-1/scene.bin' }],
    resources: [{
      logicalId: 'model-a',
      resourceType: 'localAsset',
      path: 'resources/model-a.glb',
      ext: 'glb',
      mimeType: 'model/gltf-binary',
    }],
  }
  return zipSync({
    'manifest.bin': encode(manifest),
    'project/project.json': strToU8('{}'),
    'scenes/scene-1/scene.bin': encode(scene),
    'resources/model-a.glb': new Uint8Array([1, 2, 3, 4]),
  })
}

function createRegionManifest() {
  return {
    format: OPTIMIZED_SCENE_FORMAT,
    version: 1 as const,
    packageId: 'test',
    createdAt: '2026-01-01T00:00:00.000Z',
    source: {
      packageFormat: 'harmony-scene-package',
      packageVersion: 12,
      sceneId: 'scene-1',
      sceneName: 'Fixture',
      scenePath: 'scenes/scene-1/scene.bin',
      entryCount: 1,
    },
    coordinateSystem: 'harmony-right-handed-y-up-meters' as const,
    cellSizeMeters: 10,
    scenePath: 'scenes/scene-1/scene.bin',
    regions: [
      { id: 'r_0_0', cellX: 0, cellZ: 0, center: { x: 5, y: 0, z: 5 }, bounds: { min: { x: 0, y: -1, z: 0 }, max: { x: 10, y: 10, z: 10 } }, neighborIds: ['r_1_0'], staticDrawGroupIds: [], dynamicNodeIds: [], resourceIds: [], estimatedResourceBytes: 0 },
      { id: 'r_1_0', cellX: 1, cellZ: 0, center: { x: 15, y: 0, z: 5 }, bounds: { min: { x: 10, y: -1, z: 0 }, max: { x: 20, y: 10, z: 10 } }, neighborIds: ['r_0_0'], staticDrawGroupIds: [], dynamicNodeIds: [], resourceIds: [], estimatedResourceBytes: 0 },
    ],
    staticDrawGroups: [],
    dynamicNodes: [],
    resources: [],
    policy: {
      lazyResourceLoading: false as const,
      initialRegionAndExitsReady: true as const,
      deferNonCriticalWorkMs: 150,
      maxConcurrentRemoteUsers: 8,
      textureCompression: false as const,
      staticLightingBake: false as const,
    },
  }
}

describe('optimized scene package export', () => {
  it('separates static batches from script, visibility and transparent nodes', () => {
    const result = buildOptimizedScenePackage(createSourcePackage(), {
      cellSizeMeters: 48,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    const files = unzipSync(result.bytes)
    const parsed = parseOptimizedSceneManifest(
      JSON.parse(new TextDecoder().decode(files[OPTIMIZED_SCENE_MANIFEST_PATH])),
    )

    expect(parsed.format).toBe(OPTIMIZED_SCENE_FORMAT)
    expect(parsed.source.sceneId).toBe('scene-1')
    expect(parsed.regions).toHaveLength(2)
    expect(parsed.dynamicNodes.find((node) => node.nodeId === 'logic')?.reasons).toContain('behavior-script')
    expect(parsed.dynamicNodes.find((node) => node.nodeId === 'tree-reference')?.reasons).toContain('referenced-by-runtime-script')
    expect(parsed.dynamicNodes.find((node) => node.nodeId === 'glass')?.reasons).toContain('transparent-draw-order')
    expect(parsed.staticDrawGroups.flatMap((group) => group.nodeIds)).toEqual(['static-a', 'static-b'])
    expect(parsed.staticDrawGroups[0]?.action).toBe('instance')
    expect(parsed.resources.find((resource) => resource.logicalId === 'model-a')?.availability).toBe('embedded')
    expect(parsed.resources.find((resource) => resource.logicalId === 'model-b')?.availability).toBe('external')
    expect(result.diagnostics.nodeCount).toBe(5)
    expect(result.diagnostics.externalResourceCount).toBe(1)
  })
})

describe('optimized scene residency runtime', () => {
  it('prepares initial exits once and never loads regions for camera rotation', async () => {
    const prepared: string[] = []
    const runtime = new OptimizedSceneRuntime({
      manifest: createRegionManifest(),
      prepareRegion: (region) => {
        prepared.push(region.id)
      },
    })

    await runtime.prepareInitial({ x: 2, y: 0, z: 2 }, 0)
    expect(prepared).toEqual(['r_0_0', 'r_1_0'])
    expect(runtime.diagnostics().controlGranted).toBe(true)

    const startsBeforeRotation = runtime.diagnostics().regionPrepareStarts
    for (let index = 0; index < 10_000; index += 1) {
      runtime.notifyCameraRotated()
    }
    const diagnostics = runtime.diagnostics()
    expect(diagnostics.cameraRotationEvents).toBe(10_000)
    expect(diagnostics.regionPrepareStarts).toBe(startsBeforeRotation)
    expect(diagnostics.cameraRotationTriggeredRegionLoads).toBe(0)
  })

  it('uses continuous position and velocity to cross an already prepared exit', async () => {
    const prepared: string[] = []
    const released: string[] = []
    const runtime = new OptimizedSceneRuntime({
      manifest: createRegionManifest(),
      prepareRegion: (region) => {
        prepared.push(region.id)
      },
      releaseRegion: (regionId) => released.push(regionId),
      retentionMs: 0,
    })

    await runtime.prepareInitial({ x: 9, y: 0, z: 5 }, 0)
    prepared.length = 0
    await runtime.updateLocation({
      x: 9.8,
      y: 0,
      z: 5,
      speedMetersPerSecond: 2,
      headingX: 1,
      headingZ: 0,
    }, 100)
    await runtime.updateLocation({
      x: 11,
      y: 0,
      z: 5,
      speedMetersPerSecond: 2,
      headingX: 1,
      headingZ: 0,
    }, 200)

    expect(prepared).toEqual([])
    expect(released).toEqual([])
    expect(runtime.diagnostics().missedPrefetchCount).toBe(0)
  })
})

describe('optimized online resource store', () => {
  it('limits downloads, retries failures, reuses cache and keeps unresolved ids explicit', async () => {
    const manifest = createRegionManifest()
    manifest.resources = [
      { logicalId: 'asset-1', packagePath: null, resolvedUrl: 'https://cdn.invalid/1.glb', mimeType: 'model/gltf-binary', assetType: 'model', byteSize: 10, availability: 'external', hash: null },
      { logicalId: 'asset-2', packagePath: null, resolvedUrl: 'https://cdn.invalid/2.png', mimeType: 'image/png', assetType: 'image', byteSize: 20, availability: 'external', hash: null },
      { logicalId: 'asset-3', packagePath: null, resolvedUrl: 'https://cdn.invalid/3.glb', mimeType: 'model/gltf-binary', assetType: 'model', byteSize: 30, availability: 'external', hash: null },
      { logicalId: 'unknown', packagePath: null, resolvedUrl: null, mimeType: 'application/octet-stream', assetType: null, byteSize: 0, availability: 'external', hash: null },
    ]
    let active = 0
    let maxActive = 0
    const attempts = new Map<string, number>()
    const store = new OptimizedResourceStore({
      manifest,
      maxConcurrentDownloads: 2,
      maxAttempts: 2,
      retryDelayMs: 0,
      adapter: {
        resolveExternal: async (record) => {
          active += 1
          maxActive = Math.max(maxActive, active)
          attempts.set(record.logicalId, (attempts.get(record.logicalId) ?? 0) + 1)
          await new Promise((resolve) => setTimeout(resolve, 2))
          active -= 1
          if (record.logicalId === 'asset-2' && attempts.get(record.logicalId) === 1) {
            throw new Error('temporary network failure')
          }
          return { cacheHit: record.logicalId === 'asset-3', byteLength: record.byteSize }
        },
        readExternalBytes: async () => new Uint8Array([1]),
      },
    })

    const result = await store.ensureResources(['asset-1', 'asset-2', 'asset-3', 'unknown'])
    expect(maxActive).toBeLessThanOrEqual(2)
    expect(result.ready.sort()).toEqual(['asset-1', 'asset-2', 'asset-3'])
    expect(result.unavailable).toEqual(['unknown'])
    const diagnostics = store.diagnostics()
    expect(diagnostics.networkDownloadCount).toBe(2)
    expect(diagnostics.cacheHitCount).toBe(1)
    expect(diagnostics.retryCount).toBe(1)
    expect(diagnostics.unavailableCount).toBe(1)
    expect(diagnostics.failedCount).toBe(0)
  })
})
