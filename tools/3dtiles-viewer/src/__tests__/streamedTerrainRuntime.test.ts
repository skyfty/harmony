import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import * as THREE from 'three'
import { encodeTerrainMesh } from '../../../../schema/streamedTerrain/meshFormat'
import {
  MemoryTerrainContentStore,
  TerrainContentFetcher,
} from '../../../../schema/streamedTerrain/storage'
import { createStreamedTerrainRuntime } from '../../../../schema/streamedTerrain/runtime'
import type { StreamedTerrainComponentProps } from '../../../../schema/streamedTerrain/config'
import type { TerrainDescriptorV1, TerrainTreePage } from '../../../../schema/streamedTerrain/protocol'

describe('streamed terrain runtime', () => {
  it('loads only the visible root block and answers surface queries from it', async () => {
    const mesh = encodeTerrainMesh({
      positions: [-10, 4, -10, 10, 4, -10, -10, 4, 10, 10, 4, 10],
      normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
      uvs: [0, 0, 1, 0, 0, 1, 1, 1],
      indices: [0, 1, 2, 2, 1, 3],
    })
    const hash = createHash('sha256').update(mesh).digest('hex')
    const descriptor: TerrainDescriptorV1 = {
      kind: 'harmony-streamed-terrain',
      schemaVersion: 1,
      assetId: 'terrain-test',
      revision: 'rev-1',
      name: 'fixture',
      baseUrl: 'https://terrain.test/',
      rootPageUrl: 'root.json',
      bounds: { min: [-10, 0, -10], max: [10, 10, 10] },
      coordinateSystem: {
        kind: 'local-enu',
        origin: { longitude: 120, latitude: 30, ellipsoidHeight: 0 },
        sourceSrid: null,
        heightDatum: { kind: 'ellipsoid', name: 'WGS84', offsetToEllipsoidMeters: 0 },
      },
      profiles: [],
      sourceArchiveSha256: 'source',
      buildFingerprint: 'build',
      public: true,
    }
    const page: TerrainTreePage = {
      schemaVersion: 1,
      assetId: 'terrain-test',
      revision: 'rev-1',
      nodes: [{
        id: 'root',
        path: 'root',
        depth: 0,
        bounds: descriptor.bounds,
        geometricError: 0,
        refine: 'replace',
        render: {
          geometry: {
            url: 'mesh.hmesh.gz',
            sha256: hash,
            byteLength: mesh.byteLength,
            contentType: 'application/vnd.harmony.terrain-mesh+v1',
          },
          baseColorTexture: null,
        },
        query: {
          surface: {
            url: 'mesh.hmesh.gz',
            sha256: hash,
            byteLength: mesh.byteLength,
            contentType: 'application/vnd.harmony.terrain-mesh+v1',
          },
        },
        procedural: {},
        childPageUrl: null,
      }],
    }
    const requests: string[] = []
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input)
      requests.push(url)
      if (url.endsWith('current.hterrain')) {
        return new Response(JSON.stringify(descriptor), { status: 200 })
      }
      if (url.endsWith('root.json')) {
        return new Response(JSON.stringify(page), { status: 200 })
      }
      if (url.endsWith('mesh.hmesh.gz')) {
        return new Response(mesh, { status: 200 })
      }
      return new Response(null, { status: 404 })
    }
    const props: StreamedTerrainComponentProps = {
      assetId: 'terrain-test',
      descriptorUrl: 'https://terrain.test/current.hterrain',
      descriptor: null,
      activeRegion: null,
      maxDepth: null,
      maxQuality: 'high',
      enableRender: true,
      enableQueries: true,
      enableCollision: true,
      priority: 0,
      verticalOffset: 0,
      preloadRevision: null,
    }
    const host = new THREE.Group()
    const runtime = createStreamedTerrainRuntime({
      nodeId: 'node-1',
      props,
      getFrameState: () => ({
        cameraWorldPosition: { x: 0, y: 30, z: 30 },
        cameraWorldDirection: { x: 0, y: -0.4, z: -1 },
      }),
      fetcher: new TerrainContentFetcher({
        store: new MemoryTerrainContentStore(),
        fetch: fakeFetch,
      }),
    })
    runtime.attach(host)
    for (let attempt = 0; attempt < 20 && runtime.stats.loadedRenderBlockCount === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(runtime.stats.loadedRenderBlockCount).toBe(1)
    expect((await runtime.querySurface(0, 0))?.height).toBeCloseTo(4)
    expect(requests.filter((url) => url.endsWith('mesh.hmesh.gz'))).toHaveLength(1)
    runtime.dispose()
  })
})
