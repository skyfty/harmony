import crypto from 'node:crypto'
import path from 'node:path'
import { unzipSync } from 'fflate'
import {
  decodeTerrainMesh,
  compressTerrainMesh,
  type TerrainBounds,
  type TerrainContentRef,
  type TerrainCoordinateSystem,
  type TerrainDescriptorV1,
  type TerrainQualityProfile,
  type TerrainRenderBlock,
  type TerrainSourceNode,
  type TerrainSourcePackageManifest,
  type TerrainTreeNode,
  type TerrainTreePage,
} from '@harmony/schema'
import {
  HARMONY_STREAMED_TERRAIN_KIND,
  HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION,
} from '@harmony/schema/streamedTerrain/protocol'
import {
  TERRAIN_MESH_CONTENT_TYPE,
  TERRAIN_MESH_MAGIC,
} from '@harmony/schema/streamedTerrain/meshFormat'
import {
  TERRAIN_SOURCE_MANIFEST_NAME,
  TERRAIN_SOURCE_PACKAGE_SCHEMA_VERSION,
} from '@harmony/schema/streamedTerrain/sourcePackage'
import type { TerrainObjectStore } from './objectStore'

const BUILDER_VERSION = '1.0.0'
const MAX_SOURCE_ARCHIVE_BYTES = 2 * 1024 * 1024 * 1024
const MAX_SOURCE_UNPACKED_BYTES = 4 * 1024 * 1024 * 1024
const MAX_SOURCE_NODES = 250_000

export interface TerrainBuildProgress {
  status: 'preflighting' | 'building' | 'validating'
  progress: number
  phase: string
  message: string
}

export interface TerrainSourceArchive {
  sourceSha256: string
  manifest: TerrainSourcePackageManifest
  files: Map<string, Uint8Array>
  sourceBytes: number
}

export interface TerrainBuildResult {
  revision: string
  buildFingerprint: string
  descriptor: TerrainDescriptorV1
  nodeCount: number
  renderBlockCount: number
  queryBlockCount: number
  textureCount: number
  sourceBytes: number
  builtBytes: number
}

export function inspectTerrainSourceArchive(
  archive: Uint8Array,
): TerrainSourceArchive {
  if (archive.byteLength === 0 || archive.byteLength > MAX_SOURCE_ARCHIVE_BYTES) {
    throw new Error('地形源包为空或超过 2 GiB 限制')
  }
  let unpacked: Record<string, Uint8Array>
  try {
    let unpackedBytes = 0
    unpacked = unzipSync(archive, {
      filter: (file) => {
        unpackedBytes += file.originalSize
        if (unpackedBytes > MAX_SOURCE_UNPACKED_BYTES) {
          throw new Error('地形源包解压后超过 4 GiB 限制')
        }
        return !file.name.endsWith('/')
      },
    })
  } catch (error) {
    throw new Error(`地形源包不是有效 ZIP：${error instanceof Error ? error.message : String(error)}`)
  }
  const files = new Map<string, Uint8Array>()
  let sourceBytes = 0
  for (const [rawName, data] of Object.entries(unpacked)) {
    const name = sanitizeArchivePath(rawName)
    if (files.has(name)) {
      throw new Error(`地形源包包含重复路径：${name}`)
    }
    files.set(name, data)
    sourceBytes += data.byteLength
  }
  const manifestBytes = files.get(TERRAIN_SOURCE_MANIFEST_NAME)
  if (!manifestBytes) {
    throw new Error(`地形源包缺少 ${TERRAIN_SOURCE_MANIFEST_NAME}`)
  }
  let manifest: TerrainSourcePackageManifest
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as TerrainSourcePackageManifest
  } catch {
    throw new Error('地形源清单不是有效 JSON')
  }
  validateSourceManifest(manifest, files)
  return {
    sourceSha256: sha256(archive),
    manifest,
    files,
    sourceBytes,
  }
}

export async function buildTerrainRevision(options: {
  assetId: string
  archive: TerrainSourceArchive
  objectStore: TerrainObjectStore
  onProgress?: (progress: TerrainBuildProgress) => void
}): Promise<TerrainBuildResult> {
  const { assetId, archive, objectStore, onProgress } = options
  const revision = sha256(new TextEncoder().encode(
    `${archive.sourceSha256}|${BUILDER_VERSION}`,
  )).slice(0, 20)
  const revisionRoot = `streamed-terrain/revisions/${encodeURIComponent(assetId)}/${revision}`
  const progress = (status: TerrainBuildProgress['status'], value: number, phase: string): void => {
    onProgress?.({ status, progress: Math.max(0, Math.min(1, value)), phase, message: phase })
  }
  progress('preflighting', 0.02, '校验源清单和文件引用')

  const meshCache = new Map<string, Promise<TerrainContentRef>>()
  const textureCache = new Map<string, Promise<TerrainContentRef>>()
  const pageJobs: Array<Promise<void>> = []
  const builtKeys = new Set<string>()
  let builtBytes = builtKeys.size
  let renderBlockCount = 0
  const textureHashes = new Set<string>()

  const buildTexture = (sourcePath: string): Promise<TerrainContentRef> => {
    const existing = textureCache.get(sourcePath)
    if (existing) {
      return existing
    }
    const task = (async () => {
      const source = archive.files.get(sourcePath)
      if (!source) {
        throw new Error(`缺少基础色贴图：${sourcePath}`)
      }
      const contentType = inferImageContentType(sourcePath)
      validateImageSignature(source, contentType, sourcePath)
      const extension = contentType === 'image/png'
        ? '.png'
        : contentType === 'image/ktx2' ? '.ktx2' : '.jpg'
      const hash = sha256(source)
      const key = `${revisionRoot}/objects/${hash}${extension}`
      if (!builtKeys.has(key)) {
        const stored = await objectStore.put(key, source, contentType)
        builtKeys.add(key)
        builtBytes += stored.byteLength
      }
      return {
        url: objectStore.publicUrl(key),
        sha256: hash,
        byteLength: source.byteLength,
        contentType,
      }
    })()
    textureCache.set(sourcePath, task)
    return task
  }

  const buildMesh = (sourcePath: string): Promise<TerrainContentRef> => {
    const existing = meshCache.get(sourcePath)
    if (existing) {
      return existing
    }
    const task = (async () => {
      const source = archive.files.get(sourcePath)
      if (!source) {
        throw new Error(`缺少地形网格：${sourcePath}`)
      }
      if (new TextDecoder().decode(source.slice(0, 4)) !== TERRAIN_MESH_MAGIC) {
        throw new Error(`地形网格不是 HSTM 格式：${sourcePath}`)
      }
      const decoded = decodeTerrainMesh(source)
      const position = decoded.geometry.getAttribute('position') as
        | import('three').BufferAttribute
        | undefined
      const normal = decoded.geometry.getAttribute('normal') as
        | import('three').BufferAttribute
        | undefined
      const uv = decoded.geometry.getAttribute('uv') as
        | import('three').BufferAttribute
        | undefined
      const index = decoded.geometry.getIndex()
      if (!position || !index) {
        throw new Error(`地形网格缺少顶点或索引：${sourcePath}`)
      }
      const canonical = compressTerrainMesh({
        positions: position.array as ArrayLike<number>,
        normals: normal?.array as ArrayLike<number> | undefined,
        uvs: uv?.array as ArrayLike<number> | undefined,
        indices: index.array as ArrayLike<number>,
      })
      decoded.geometry.dispose()
      const hash = sha256(canonical)
      const key = `${revisionRoot}/objects/${hash}.hmesh.gz`
      if (!builtKeys.has(key)) {
        const stored = await objectStore.put(key, canonical, TERRAIN_MESH_CONTENT_TYPE)
        builtKeys.add(key)
        builtBytes += stored.byteLength
      }
      return {
        url: objectStore.publicUrl(key),
        sha256: hash,
        byteLength: canonical.byteLength,
        contentType: TERRAIN_MESH_CONTENT_TYPE,
      }
    })()
    meshCache.set(sourcePath, task)
    return task
  }

  let processed = 0
  const totalNodes = countNodes(archive.manifest.root)
  const visit = async (
    source: TerrainSourceNode,
    parentPath: string,
  ): Promise<TerrainTreeNode> => {
    const nodePath = parentPath ? `${parentPath}/${source.id}` : source.id
    const childNodes: TerrainTreeNode[] = []
    for (const child of source.children) {
      childNodes.push(await visit(child, nodePath))
    }
    let childPageUrl: string | null = null
    if (childNodes.length) {
      const pageKey = `${revisionRoot}/pages/${safeFileSegment(nodePath)}-${sha256(new TextEncoder().encode(nodePath)).slice(0, 12)}.json`
      const page: TerrainTreePage = {
        schemaVersion: HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION,
        assetId,
        revision,
        nodes: childNodes,
      }
      pageJobs.push(objectStore.put(
        pageKey,
        JSON.stringify(page),
        'application/json',
      ).then((stored) => {
        builtKeys.add(pageKey)
        builtBytes += stored.byteLength
      }))
      childPageUrl = objectStore.publicUrl(pageKey)
    }
    let render: TerrainRenderBlock | null = null
    let query: TerrainTreeNode['query'] = null
    if (source.mesh) {
      const geometry = await buildMesh(source.mesh)
      const baseColorTexture = source.baseColorTexture
        ? await buildTexture(source.baseColorTexture)
        : null
      render = { geometry, baseColorTexture }
      renderBlockCount += 1
      if (baseColorTexture) {
        textureHashes.add(baseColorTexture.sha256)
      }
      // Query data is intentionally fixed to the exact source mesh and does not
      // follow the renderer's selected child or parent LOD.
      query = { surface: geometry }
    }
    processed += 1
    progress('building', 0.1 + (processed / Math.max(1, totalNodes)) * 0.8, `构建 ${nodePath}`)
    return {
      id: source.id,
      path: nodePath,
      depth: nodePath.split('/').length - 1,
      bounds: cloneBounds(source.bounds),
      geometricError: source.geometricError,
      refine: source.refine,
      render,
      query,
      procedural: {},
      childPageUrl,
    }
  }

  const rootNode = await visit(archive.manifest.root, '')
  await Promise.all(pageJobs)
  const rootPageKey = `${revisionRoot}/pages/root-index.json`
  const rootPage: TerrainTreePage = {
    schemaVersion: HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION,
    assetId,
    revision,
    nodes: [rootNode],
  }
  const rootPageStored = await objectStore.put(
    rootPageKey,
    JSON.stringify(rootPage),
    'application/json',
  )
  builtKeys.add(rootPageKey)
  builtBytes += rootPageStored.byteLength

  progress('validating', 0.94, '核验构建清单和内容哈希')
  const queryBlockCount = renderBlockCount
  const textureCount = textureHashes.size
  const profiles: TerrainQualityProfile[] = [
    {
      id: 'mobile',
      maxScreenSpaceError: 5,
      memoryBudgetBytes: 48 * 1024 * 1024,
      persistentBudgetBytes: 96 * 1024 * 1024,
      concurrency: 2,
    },
    {
      id: 'desktop',
      maxScreenSpaceError: 2,
      memoryBudgetBytes: 192 * 1024 * 1024,
      persistentBudgetBytes: 1024 * 1024 * 1024,
      concurrency: 6,
    },
  ]
  const buildFingerprint = sha256(new TextEncoder().encode(
    `${archive.sourceSha256}|${BUILDER_VERSION}|${rootPageStored.sha256}`,
  ))
  const descriptor: TerrainDescriptorV1 = {
    kind: HARMONY_STREAMED_TERRAIN_KIND,
    schemaVersion: HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION,
    assetId,
    revision,
    name: archive.manifest.name,
    baseUrl: `${objectStore.publicUrl(revisionRoot)}/`,
    rootPageUrl: objectStore.publicUrl(rootPageKey),
    bounds: cloneBounds(archive.manifest.bounds),
    coordinateSystem: cloneCoordinateSystem(archive.manifest.coordinateSystem),
    profiles,
    sourceArchiveSha256: archive.sourceSha256,
    buildFingerprint,
    public: true,
  }
  const descriptorStored = await objectStore.put(
    `${revisionRoot}/terrain.hterrain`,
    JSON.stringify(descriptor, null, 2),
    'application/json',
  )
  builtKeys.add(`${revisionRoot}/terrain.hterrain`)
  builtBytes += descriptorStored.byteLength
  progress('validating', 1, '构建完成')
  return {
    revision,
    buildFingerprint,
    descriptor,
    nodeCount: totalNodes,
    renderBlockCount,
    queryBlockCount,
    textureCount,
    sourceBytes: archive.sourceBytes,
    builtBytes,
  }
}

function validateSourceManifest(
  manifest: TerrainSourcePackageManifest,
  files: Map<string, Uint8Array>,
): void {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('地形源清单结构无效')
  }
  if (manifest.schemaVersion !== TERRAIN_SOURCE_PACKAGE_SCHEMA_VERSION) {
    throw new Error(`不支持的地形源清单版本：${String(manifest.schemaVersion)}`)
  }
  if (!manifest.name?.trim()) {
    throw new Error('地形名称不能为空')
  }
  validateBounds(manifest.bounds, '根范围')
  if (!manifest.coordinateSystem || !Number.isFinite(manifest.coordinateSystem.origin.longitude)) {
    throw new Error('地形坐标系统无效')
  }
  const seen = new Set<string>()
  const visit = (node: TerrainSourceNode, depth: number): void => {
    if (seen.size >= MAX_SOURCE_NODES) {
      throw new Error(`地形节点数量超过 ${MAX_SOURCE_NODES} 限制`)
    }
    if (!node || typeof node.id !== 'string' || !node.id.trim()) {
      throw new Error('地形节点缺少 ID')
    }
    if (seen.has(node.id)) {
      throw new Error(`地形节点 ID 重复：${node.id}`)
    }
    seen.add(node.id)
    validateBounds(node.bounds, `节点 ${node.id}`)
    if (!Number.isFinite(node.geometricError) || node.geometricError < 0) {
      throw new Error(`节点 ${node.id} 的几何误差无效`)
    }
    if (node.refine !== 'replace' && node.refine !== 'add') {
      throw new Error(`节点 ${node.id} 的 refine 无效`)
    }
    if (node.mesh && !files.has(sanitizeArchivePath(node.mesh))) {
      throw new Error(`节点 ${node.id} 引用的网格不存在：${node.mesh}`)
    }
    if (node.baseColorTexture && !files.has(sanitizeArchivePath(node.baseColorTexture))) {
      throw new Error(`节点 ${node.id} 引用的贴图不存在：${node.baseColorTexture}`)
    }
    if (depth > 64) {
      throw new Error(`节点 ${node.id} 层级超过 64`)
    }
    for (const child of node.children ?? []) {
      if (child.geometricError > node.geometricError && node.geometricError > 0) {
        throw new Error(`子节点 ${child.id} 的几何误差大于父节点 ${node.id}`)
      }
      visit(child, depth + 1)
    }
  }
  visit(manifest.root, 0)
  const referenced = new Set<string>([TERRAIN_SOURCE_MANIFEST_NAME])
  const collect = (node: TerrainSourceNode): void => {
    if (node.mesh) referenced.add(sanitizeArchivePath(node.mesh))
    if (node.baseColorTexture) referenced.add(sanitizeArchivePath(node.baseColorTexture))
    for (const child of node.children ?? []) collect(child)
  }
  collect(manifest.root)
  for (const name of files.keys()) {
    if (!referenced.has(name) && !name.endsWith('/')) {
      throw new Error(`地形源包包含未在清单中声明的文件：${name}`)
    }
  }
}

function sanitizeArchivePath(value: string): string {
  const normalized = value.replace(/\\/g, '/').replace(/^\.\/+/, '')
  if (
    !normalized
    || normalized.startsWith('/')
    || normalized.endsWith('/')
    || normalized.split('/').some((segment) => segment === '..' || segment === '')
  ) {
    throw new Error(`地形源包路径无效：${value}`)
  }
  return normalized
}

function validateBounds(bounds: TerrainBounds, label: string): void {
  if (!bounds || bounds.min?.length !== 3 || bounds.max?.length !== 3) {
    throw new Error(`${label}范围无效`)
  }
  for (let axis = 0; axis < 3; axis += 1) {
    const min = Number(bounds.min[axis])
    const max = Number(bounds.max[axis])
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
      throw new Error(`${label}范围无效`)
    }
  }
}

function inferImageContentType(sourcePath: string): TerrainContentRef['contentType'] {
  const extension = path.extname(sourcePath).toLowerCase()
  if (extension === '.png') return 'image/png'
  if (extension === '.ktx2') return 'image/ktx2'
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg'
  throw new Error(`不支持的基础色贴图格式：${sourcePath}`)
}

function validateImageSignature(
  bytes: Uint8Array,
  contentType: TerrainContentRef['contentType'],
  sourcePath: string,
): void {
  const valid = contentType === 'image/png'
    ? bytes.length >= 8
      && bytes[0] === 0x89
      && bytes[1] === 0x50
      && bytes[2] === 0x4e
      && bytes[3] === 0x47
    : contentType === 'image/jpeg'
      ? bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : bytes.length >= 12
        && bytes[0] === 0xab
        && bytes[1] === 0x4b
        && bytes[2] === 0x54
        && bytes[3] === 0x58
  if (!valid) {
    throw new Error(`基础色贴图内容与扩展名不符：${sourcePath}`)
  }
}

function countNodes(node: TerrainSourceNode): number {
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0)
}

function cloneBounds(bounds: TerrainBounds): TerrainBounds {
  return {
    min: [...bounds.min] as [number, number, number],
    max: [...bounds.max] as [number, number, number],
  }
}

function cloneCoordinateSystem(value: TerrainCoordinateSystem): TerrainCoordinateSystem {
  return JSON.parse(JSON.stringify(value)) as TerrainCoordinateSystem
}

function sha256(value: Uint8Array): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function safeFileSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 160)
}
