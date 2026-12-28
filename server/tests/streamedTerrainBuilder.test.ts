import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import { encodeTerrainMesh, parseTerrainDescriptor, type TerrainSourcePackageManifest } from '@harmony/schema'
import { inspectTerrainSourceArchive, buildTerrainRevision } from '../src/services/streamedTerrain/builder'
import { LocalTerrainObjectStore } from '../src/services/streamedTerrain/objectStore'

test('builds a revision without downloading or returning the source archive', async () => {
  const mesh = encodeTerrainMesh({
    positions: [0, 0, 0, 10, 0, 0, 0, 2, 10],
    normals: [0, 1, 0, 0, 1, 0, 0, 1, 0],
    uvs: [0, 0, 1, 0, 0, 1],
  })
  const manifest: TerrainSourcePackageManifest = {
    schemaVersion: 1,
    name: 'fixture',
    bounds: { min: [0, 0, 0], max: [10, 2, 10] },
    coordinateSystem: {
      kind: 'local-enu',
      origin: { longitude: 120, latitude: 30, ellipsoidHeight: 0 },
      sourceSrid: null,
      heightDatum: { kind: 'ellipsoid', name: 'WGS84', offsetToEllipsoidMeters: 0 },
    },
    generator: { name: 'test', version: '1' },
    root: {
      id: 'root',
      bounds: { min: [0, 0, 0], max: [10, 2, 10] },
      geometricError: 4,
      refine: 'replace',
      mesh: 'meshes/root.hmesh',
      baseColorTexture: null,
      children: [],
    },
  }
  const archiveBytes = zipSync({
    'source.json': new TextEncoder().encode(JSON.stringify(manifest)),
    'meshes/root.hmesh': mesh,
  })
  const archive = inspectTerrainSourceArchive(archiveBytes)
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'harmony-terrain-'))
  try {
    const store = new LocalTerrainObjectStore(root, 'https://assets.example.test')
    const result = await buildTerrainRevision({
      assetId: 'terrain-test',
      archive,
      objectStore: store,
    })
    assert.equal(result.nodeCount, 1)
    assert.equal(result.renderBlockCount, 1)
    assert.equal(result.queryBlockCount, 1)
    const descriptor = parseTerrainDescriptor(result.descriptor)
    assert.equal(descriptor.revision, result.revision)
    assert.equal(descriptor.rootPageUrl.startsWith('https://assets.example.test/'), true)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
