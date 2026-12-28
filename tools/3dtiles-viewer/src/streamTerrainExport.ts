import type * as THREE from 'three'
import {
  TERRAIN_SOURCE_MANIFEST_NAME,
  TERRAIN_SOURCE_PACKAGE_SCHEMA_VERSION,
  type TerrainSourceNode,
  type TerrainSourcePackageManifest,
} from '../../../schema/streamedTerrain/sourcePackage'
import type {
  TerrainBounds,
  TerrainCoordinateSystem,
} from '../../../schema/streamedTerrain/protocol'
import { encodeTerrainMesh } from '../../../schema/streamedTerrain/meshFormat'
import { buildZipArchive } from './zipArchive'

export interface StreamTerrainExportNode {
  id: string
  bounds: TerrainBounds
  geometricError: number
  refine: 'replace' | 'add'
  geometry: THREE.BufferGeometry | null
  baseColorTexture: {
    fileName: string
    bytes: Uint8Array
  } | null
  children: StreamTerrainExportNode[]
}

export interface StreamTerrainExportInput {
  name: string
  coordinateSystem: TerrainCoordinateSystem
  bounds: TerrainBounds
  root: StreamTerrainExportNode
  generatorVersion?: string
  debug?: boolean
  onProgress?: (completed: number, total: number, label: string) => void
}

export function buildStreamTerrainSourceArchive(input: StreamTerrainExportInput): Uint8Array {
  const debugStartedAt = performance.now()
  let meshEncodeMs = 0
  let meshEncodeCount = 0
  let meshEncodedBytes = 0
  let textureFileCount = 0
  let textureFileBytes = 0
  let boundsValidationMs = 0
  const entries: Array<{ name: string; bytes: Uint8Array }> = []
  const texturePaths = new Map<string, string>()
  const meshPaths = new Map<string, string>()
  const totalNodes = countNodes(input.root)
  let completed = 0
  const usedPaths = new Set<string>()

  const uniquePath = (directory: string, preferredName: string): string => {
    const clean = preferredName
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      || 'item'
    let candidate = `${directory}/${clean}`
    let index = 2
    while (usedPaths.has(candidate)) {
      const dot = clean.lastIndexOf('.')
      candidate = dot > 0
        ? `${directory}/${clean.slice(0, dot)}-${index}${clean.slice(dot)}`
        : `${directory}/${clean}-${index}`
      index += 1
    }
    usedPaths.add(candidate)
    return candidate
  }

  const visit = (source: StreamTerrainExportNode): TerrainSourceNode => {
    const validationStartedAt = performance.now()
    if (!Number.isFinite(source.geometricError) || source.geometricError < 0) {
      throw new Error(`节点 ${source.id} 的几何误差无效`)
    }
    validateBounds(source.bounds)
    boundsValidationMs += performance.now() - validationStartedAt
    let meshPath: string | null = null
    if (source.geometry) {
      const encodeStartedAt = performance.now()
      const position = source.geometry.getAttribute('position')
      if (!position) {
        throw new Error(`节点 ${source.id} 的几何没有顶点`)
      }
      const index = source.geometry.getIndex()
      const normals = source.geometry.getAttribute('normal')
      const uvs = source.geometry.getAttribute('uv')
      const bytes = encodeTerrainMesh({
        positions: position.array as ArrayLike<number>,
        normals: normals?.array as ArrayLike<number> | undefined,
        uvs: uvs?.array as ArrayLike<number> | undefined,
        indices: index?.array as ArrayLike<number> | undefined,
      })
      meshEncodeMs += performance.now() - encodeStartedAt
      meshEncodeCount += 1
      meshEncodedBytes += bytes.byteLength
      meshPath = uniquePath('meshes', `${safeId(source.id)}.hmesh`)
      entries.push({ name: meshPath, bytes })
    }
    let texturePath: string | null = null
    if (source.baseColorTexture) {
      const cacheKey = source.baseColorTexture.fileName
      texturePath = texturePaths.get(cacheKey) ?? null
      if (!texturePath) {
        texturePath = uniquePath('textures', source.baseColorTexture.fileName)
        texturePaths.set(cacheKey, texturePath)
        textureFileCount += 1
        textureFileBytes += source.baseColorTexture.bytes.byteLength
        entries.push({
          name: texturePath,
          bytes: source.baseColorTexture.bytes,
        })
      }
    }
    const children = source.children.map(visit)
    completed += 1
    input.onProgress?.(completed, totalNodes, `打包 ${source.id}`)
    return {
      id: source.id,
      bounds: cloneBounds(source.bounds),
      geometricError: source.geometricError,
      refine: source.refine,
      mesh: meshPath,
      baseColorTexture: texturePath,
      children,
    }
  }

  const root = visit(input.root)
  const manifest: TerrainSourcePackageManifest = {
    schemaVersion: TERRAIN_SOURCE_PACKAGE_SCHEMA_VERSION,
    name: input.name,
    coordinateSystem: input.coordinateSystem,
    bounds: cloneBounds(input.bounds),
    root,
    generator: {
      name: 'harmony-3dtiles-viewer',
      version: input.generatorVersion ?? '1.0.0',
    },
  }
  entries.unshift({
    name: TERRAIN_SOURCE_MANIFEST_NAME,
    bytes: new TextEncoder().encode(JSON.stringify(manifest)),
  })
  const zipStartedAt = performance.now()
  if (input.debug) {
    console.info(`[streamed-terrain-export] 源包收集完成，开始同步 ZIP/CRC ${JSON.stringify({
      collectMs: Math.round(zipStartedAt - debugStartedAt),
      sourceNodes: totalNodes,
      generatedFiles: entries.length,
      meshEncodeCount,
      meshEncodeMs: Math.round(meshEncodeMs),
      meshEncodedMiB: Number((meshEncodedBytes / 1024 / 1024).toFixed(2)),
      textureFileCount,
      textureMiB: Number((textureFileBytes / 1024 / 1024).toFixed(2)),
      boundsValidationMs: Math.round(boundsValidationMs),
    })}`)
  }
  const archive = buildZipArchive(entries)
  if (input.debug) {
    console.info(`[streamed-terrain-export] ZIP/CRC 完成 ${JSON.stringify({
      zipAndCrcMs: Math.round(performance.now() - zipStartedAt),
      archiveMiB: Number((archive.byteLength / 1024 / 1024).toFixed(2)),
      totalArchiveMs: Math.round(performance.now() - debugStartedAt),
    })}`)
  }
  return archive
}

function countNodes(node: StreamTerrainExportNode): number {
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0)
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'tile'
}

function cloneBounds(bounds: TerrainBounds): TerrainBounds {
  return {
    min: [...bounds.min] as [number, number, number],
    max: [...bounds.max] as [number, number, number],
  }
}

function validateBounds(bounds: TerrainBounds): void {
  for (let axis = 0; axis < 3; axis += 1) {
    if (
      !Number.isFinite(bounds.min[axis])
      || !Number.isFinite(bounds.max[axis])
      || bounds.min[axis] > bounds.max[axis]
    ) {
      throw new Error('流式地形导出范围无效')
    }
  }
}
