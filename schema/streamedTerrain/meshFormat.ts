import * as THREE from 'three'
import { gunzipSync, gzipSync } from 'fflate'

export const TERRAIN_MESH_MAGIC = 'HSTM'
export const TERRAIN_MESH_VERSION = 1
export const TERRAIN_MESH_CONTENT_TYPE = 'application/vnd.harmony.terrain-mesh+v1' as const

const HEADER_BYTES = 48

export interface DecodedTerrainMesh {
  geometry: THREE.BufferGeometry
  vertexCount: number
  triangleCount: number
  bounds: {
    min: [number, number, number]
    max: [number, number, number]
  }
}

export interface TerrainMeshInput {
  positions: ArrayLike<number>
  normals?: ArrayLike<number> | null
  uvs?: ArrayLike<number> | null
  indices?: ArrayLike<number> | null
}

function align4(value: number): number {
  return (value + 3) & ~3
}

export function encodeTerrainMesh(input: TerrainMeshInput): Uint8Array {
  const vertexCount = Math.floor(input.positions.length / 3)
  if (vertexCount < 3) {
    throw new Error('地形网格至少需要三个顶点')
  }
  const triangleSource = input.indices
  const indexCount = triangleSource ? triangleSource.length : vertexCount
  if (indexCount % 3 !== 0) {
    throw new Error('地形网格索引数量不是三的倍数')
  }
  const min = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]
  const max = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  for (let i = 0; i < vertexCount; i += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = Number(input.positions[i * 3 + axis]!)
      if (!Number.isFinite(value)) {
        throw new Error('地形网格包含无效坐标')
      }
      min[axis] = Math.min(min[axis]!, value)
      max[axis] = Math.max(max[axis]!, value)
    }
  }
  const positionBytes = vertexCount * 3 * 2
  const normalOffset = HEADER_BYTES + align4(positionBytes)
  const normalBytes = vertexCount * 3
  const uvOffset = align4(normalOffset + normalBytes)
  const uvBytes = vertexCount * 2 * 4
  const indexOffset = align4(uvOffset + uvBytes)
  const indexBytes = indexCount * 4
  const totalBytes = align4(indexOffset + indexBytes)
  const buffer = new ArrayBuffer(totalBytes)
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  bytes.set([0x48, 0x53, 0x54, 0x4d], 0)
  view.setUint16(4, TERRAIN_MESH_VERSION, true)
  view.setUint16(6, 0, true)
  view.setUint32(8, vertexCount, true)
  view.setUint32(12, indexCount, true)
  for (let axis = 0; axis < 3; axis += 1) {
    view.setFloat32(16 + axis * 4, min[axis]!, true)
    view.setFloat32(28 + axis * 4, max[axis]!, true)
  }
  const positions = new Int16Array(buffer, HEADER_BYTES, vertexCount * 3)
  const normals = new Int8Array(buffer, normalOffset, vertexCount * 3)
  const uvs = new Float32Array(buffer, uvOffset, vertexCount * 2)
  const indices = new Uint32Array(buffer, indexOffset, indexCount)
  for (let i = 0; i < vertexCount; i += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const span = max[axis]! - min[axis]!
      const normalized = span > 0
        ? ((Number(input.positions[i * 3 + axis]) - min[axis]!) / span) * 2 - 1
        : 0
      positions[i * 3 + axis] = Math.round(Math.max(-1, Math.min(1, normalized)) * 32767)
      const normal = input.normals
        ? Number(input.normals[i * 3 + axis] ?? 0)
        : axis === 1 ? 1 : 0
      normals[i * 3 + axis] = Math.round(Math.max(-1, Math.min(1, normal)) * 127)
    }
    uvs[i * 2] = Number(input.uvs?.[i * 2] ?? 0)
    uvs[i * 2 + 1] = Number(input.uvs?.[i * 2 + 1] ?? 0)
  }
  for (let i = 0; i < indexCount; i += 1) {
    const index = Math.floor(Number(triangleSource ? triangleSource[i] : i))
    if (index < 0 || index >= vertexCount) {
      throw new Error('地形网格索引超出顶点范围')
    }
    indices[i] = index
  }
  return bytes
}

export function decodeTerrainMesh(input: ArrayBuffer | Uint8Array): DecodedTerrainMesh {
  const rawInput = input instanceof Uint8Array ? input : new Uint8Array(input)
  const uncompressed = rawInput.byteLength >= 2 && rawInput[0] === 0x1f && rawInput[1] === 0x8b
    ? gunzipSync(rawInput)
    : rawInput
  const buffer = uncompressed instanceof Uint8Array
    ? uncompressed.buffer.slice(uncompressed.byteOffset, uncompressed.byteOffset + uncompressed.byteLength)
    : uncompressed
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < HEADER_BYTES) {
    throw new Error('地形网格文件已截断')
  }
  const bytes = new Uint8Array(buffer, 0, 4)
  if (String.fromCharCode(...bytes) !== TERRAIN_MESH_MAGIC) {
    throw new Error('地形网格文件标识无效')
  }
  const view = new DataView(buffer)
  const version = view.getUint16(4, true)
  if (version !== TERRAIN_MESH_VERSION) {
    throw new Error(`不支持的地形网格版本：${version}`)
  }
  const vertexCount = view.getUint32(8, true)
  const indexCount = view.getUint32(12, true)
  if (vertexCount < 3 || indexCount === 0 || indexCount % 3 !== 0) {
    throw new Error('地形网格头信息无效')
  }
  const min: [number, number, number] = [
    view.getFloat32(16, true),
    view.getFloat32(20, true),
    view.getFloat32(24, true),
  ]
  const max: [number, number, number] = [
    view.getFloat32(28, true),
    view.getFloat32(32, true),
    view.getFloat32(36, true),
  ]
  const positionBytes = vertexCount * 3 * 2
  const normalOffset = HEADER_BYTES + align4(positionBytes)
  const normalBytes = vertexCount * 3
  const uvOffset = align4(normalOffset + normalBytes)
  const uvBytes = vertexCount * 2 * 4
  const indexOffset = align4(uvOffset + uvBytes)
  const indexBytes = indexCount * 4
  if (indexOffset + indexBytes > buffer.byteLength) {
    throw new Error('地形网格文件长度不足')
  }
  const positions = new Int16Array(buffer, HEADER_BYTES, vertexCount * 3)
  const normals = new Int8Array(buffer, normalOffset, vertexCount * 3)
  const uvs = new Float32Array(buffer, uvOffset, vertexCount * 2)
  const indices = new Uint32Array(buffer, indexOffset, indexCount)
  const decodedPositions = new Float32Array(vertexCount * 3)
  const decodedNormals = new Float32Array(vertexCount * 3)
  for (let i = 0; i < vertexCount; i += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const span = max[axis]! - min[axis]!
      decodedPositions[i * 3 + axis] = min[axis]!
        + ((positions[i * 3 + axis]! + 32767) / 65534) * span
      decodedNormals[i * 3 + axis] = normals[i * 3 + axis]! / 127
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(decodedPositions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(decodedNormals, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs.slice(), 2))
  geometry.setIndex(new THREE.BufferAttribute(indices.slice(), 1))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return {
    geometry,
    vertexCount,
    triangleCount: indexCount / 3,
    bounds: { min, max },
  }
}

export function compressTerrainMesh(input: TerrainMeshInput): Uint8Array {
  return gzipSync(encodeTerrainMesh(input), { level: 6 })
}
