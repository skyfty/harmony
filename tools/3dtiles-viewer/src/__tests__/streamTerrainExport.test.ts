import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildStreamTerrainSourceArchive } from '../streamTerrainExport'
import { decodeTerrainMesh } from '../../../../schema/streamedTerrain/meshFormat'

describe('buildStreamTerrainSourceArchive', () => {
  it('packages a complete hierarchy with canonical meshes and textures', () => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0,
      10, 0, 0,
      0, 5, 10,
    ], 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute([
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
    ], 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([
      0, 0,
      1, 0,
      0, 1,
    ], 2))
    const archive = buildStreamTerrainSourceArchive({
      name: 'fixture',
      bounds: { min: [0, 0, 0], max: [10, 5, 10] },
      coordinateSystem: {
        kind: 'local-enu',
        origin: { longitude: 120, latitude: 30, ellipsoidHeight: 10 },
        sourceSrid: null,
        heightDatum: { kind: 'ellipsoid', name: 'WGS84', offsetToEllipsoidMeters: 0 },
      },
      root: {
        id: 'root',
        bounds: { min: [0, 0, 0], max: [10, 5, 10] },
        geometricError: 8,
        refine: 'replace',
        geometry: null,
        baseColorTexture: null,
        children: [{
          id: 'leaf',
          bounds: { min: [0, 0, 0], max: [10, 5, 10] },
          geometricError: 0,
          refine: 'replace',
          geometry,
          baseColorTexture: {
            fileName: 'leaf.png',
            bytes: new Uint8Array([137, 80, 78, 71]),
          },
          children: [],
        }],
      },
    })

    const files = readStoredZipEntries(archive)
    const manifest = JSON.parse(new TextDecoder().decode(files['source.json'])) as {
      root: { children: Array<{ mesh: string; baseColorTexture: string }> }
    }
    const leaf = manifest.root.children[0]
    expect(leaf.mesh).toMatch(/^meshes\/.+\.hmesh$/)
    expect(leaf.baseColorTexture).toBe('textures/leaf.png')
    const decoded = decodeTerrainMesh(files[leaf.mesh])
    expect(decoded.vertexCount).toBe(3)
    expect(decoded.triangleCount).toBe(1)
  })

  it('fails instead of packaging a node with invalid error metadata', () => {
    expect(() => buildStreamTerrainSourceArchive({
      name: 'invalid',
      bounds: { min: [0, 0, 0], max: [1, 1, 1] },
      coordinateSystem: {
        kind: 'local-enu',
        origin: { longitude: 0, latitude: 0, ellipsoidHeight: 0 },
        sourceSrid: null,
        heightDatum: { kind: 'local', name: 'local', offsetToEllipsoidMeters: 0 },
      },
      root: {
        id: 'root',
        bounds: { min: [0, 0, 0], max: [1, 1, 1] },
        geometricError: -1,
        refine: 'replace',
        geometry: null,
        baseColorTexture: null,
        children: [],
      },
    })).toThrow(/几何误差/)
  })
})

function readStoredZipEntries(bytes: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const entries: Record<string, Uint8Array> = {}
  let offset = 0
  while (offset + 30 <= bytes.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true)
    if (method !== 0) {
      throw new Error('expected STORE zip')
    }
    const size = view.getUint32(offset + 18, true)
    const nameLength = view.getUint16(offset + 26, true)
    const extraLength = view.getUint16(offset + 28, true)
    const nameStart = offset + 30
    const name = new TextDecoder().decode(bytes.slice(nameStart, nameStart + nameLength))
    const dataStart = nameStart + nameLength + extraLength
    entries[name] = bytes.slice(dataStart, dataStart + size)
    offset = dataStart + size
  }
  return entries
}
