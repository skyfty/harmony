import crypto from 'node:crypto'
import fs from 'fs-extra'
import type { Context } from 'koa'
import { appConfig } from '@/config/env'
import { StreamedTerrainAssetModel } from '@/models/StreamedTerrainAsset'
import { AssetModel } from '@/models/Asset'
import { AssetCategoryModel } from '@/models/AssetCategory'
import {
  cancelTerrainBuild,
  createTerrainAssetId,
  queueTerrainBuild,
  serializeTerrainAsset,
} from '@/services/streamedTerrain/manager'
import { inspectTerrainSourceArchive } from '@/services/streamedTerrain/builder'
import {
  type TerrainReadableObjectStore,
  createTerrainObjectStore,
  currentDescriptorKey,
} from '@/services/streamedTerrain/objectStore'

let sharedStore: TerrainReadableObjectStore | null = null

export function getTerrainObjectStore(): TerrainReadableObjectStore {
  sharedStore ??= createTerrainObjectStore(
    appConfig.assetStoragePath,
    appConfig.assetPublicUrl,
  )
  return sharedStore
}

interface UploadedFileLike {
  filepath: string
  originalFilename?: string
  newFilename?: string
}

export async function listStreamedTerrainAssets(ctx: Context): Promise<void> {
  const query = ctx.query as Record<string, string | undefined>
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20))
  const filter: Record<string, unknown> = {}
  if (query.status) filter.status = query.status
  if (query.q) {
    filter.$or = [
      { name: { $regex: escapeRegex(query.q), $options: 'i' } },
      { assetId: { $regex: escapeRegex(query.q), $options: 'i' } },
    ]
  }
  const [items, total] = await Promise.all([
    StreamedTerrainAssetModel.find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    StreamedTerrainAssetModel.countDocuments(filter),
  ])
  ctx.body = {
    data: items.map((item) => serializeTerrainAsset(item as never)),
    page,
    pageSize,
    total,
  }
}

export async function getStreamedTerrainAsset(ctx: Context): Promise<void> {
  const asset = await StreamedTerrainAssetModel.findOne({ assetId: ctx.params.id }).lean()
  if (!asset) {
    ctx.status = 404
    return
  }
  ctx.body = serializeTerrainAsset(asset as never)
}

export async function uploadStreamedTerrainAsset(ctx: Context): Promise<void> {
  const files = ctx.request.files as Record<string, unknown> | undefined
  const uploaded = extractUploadedFile(files, 'source') ?? extractUploadedFile(files, 'file')
  if (!uploaded) {
    ctx.throw(400, '需要上传流式地形源 ZIP')
  }
  let buffer: Buffer
  try {
    buffer = await fs.readFile(uploaded.filepath)
  } finally {
    await fs.remove(uploaded.filepath).catch(() => undefined)
  }
  let source
  try {
    source = inspectTerrainSourceArchive(new Uint8Array(buffer))
  } catch (error) {
    ctx.throw(422, error instanceof Error ? error.message : '地形源包预检失败')
  }
  const rawBody = (ctx.request.body ?? {}) as Record<string, unknown>
  const name = typeof rawBody.name === 'string' && rawBody.name.trim()
    ? rawBody.name.trim().slice(0, 120)
    : source.manifest.name.trim().slice(0, 120)
  if (!name) {
    ctx.throw(400, '地形名称不能为空')
  }
  const store = getTerrainObjectStore()
  const sourceKey = `streamed-terrain/sources/${source.sourceSha256}.zip`
  const stored = await store.put(sourceKey, new Uint8Array(buffer), 'application/zip')
  const requestedAssetId = typeof rawBody.assetId === 'string' ? rawBody.assetId.trim() : ''
  let assetId = requestedAssetId || createTerrainAssetId()
  if (requestedAssetId) {
    const existing = await StreamedTerrainAssetModel.findOne({ assetId: requestedAssetId })
    if (!existing) {
      ctx.throw(404, '找不到要更新的地形资产')
    }
    if (existing.status === 'disabled') {
      ctx.throw(409, '已停用的地形资产不能上传新版本')
    }
    if (existing.jobs.some((job) => (
      ['queued', 'preflighting', 'building', 'validating', 'publishing'].includes(job.status)
    ))) {
      ctx.throw(409, '该地形已有构建任务，请等待完成或先取消')
    }
    existing.sourceKey = sourceKey
    existing.sourceFilename = uploaded.originalFilename ?? uploaded.newFilename ?? null
    existing.sourceSha256 = source.sourceSha256
    if (typeof rawBody.description === 'string' && rawBody.description.trim()) {
      existing.description = rawBody.description.trim().slice(0, 2000)
    }
    await existing.save()
  } else {
    await StreamedTerrainAssetModel.create({
      assetId,
      name,
      description: typeof rawBody.description === 'string' ? rawBody.description.trim().slice(0, 2000) : '',
      currentRevision: null,
      sourceKey,
      sourceFilename: uploaded.originalFilename ?? uploaded.newFilename ?? null,
      sourceSha256: source.sourceSha256,
      status: 'ready',
      references: 0,
      revisions: [],
      jobs: [],
    })
  }
  const jobId = queueTerrainBuild(assetId, new Uint8Array(buffer), store)
  ctx.status = 201
  ctx.body = {
    assetId,
    jobId,
    sourceSha256: stored.sha256,
    status: 'queued',
  }
}

export async function publishStreamedTerrainAsset(ctx: Context): Promise<void> {
  const rawRevision = (ctx.request.body as Record<string, unknown> | undefined)?.revision
  const revision = typeof rawRevision === 'string' ? rawRevision.trim() : ''
  if (!revision) {
    ctx.throw(400, '缺少要发布的 revision')
  }
  const asset = await StreamedTerrainAssetModel.findOne({ assetId: ctx.params.id })
  if (!asset) {
    ctx.status = 404
    return
  }
  if (asset.status === 'disabled') {
    ctx.throw(409, '已停用的地形资产不能发布')
  }
  const record = asset.revisions.find((candidate) => candidate.revision === revision)
  if (!record) {
    ctx.throw(404, '找不到指定构建版本')
  }
  const store = getTerrainObjectStore()
  const descriptor = await store.getText(record.descriptorKey)
  const current = await store.putCurrentDescriptor(asset.assetId, descriptor)
  const now = new Date()
  for (const candidate of asset.revisions) {
    if (candidate.revision === revision) {
      candidate.publishedAt = now
    }
  }
  asset.currentRevision = revision
  await asset.save()
  const catalogAsset = await syncStreamedTerrainCatalogAsset({
    assetId: asset.assetId,
    name: asset.name,
    description: asset.description,
    revision,
    descriptor,
    descriptorKey: currentDescriptorKey(asset.assetId),
    descriptorUrl: current.url,
    contentHash: current.sha256,
  })
  ctx.body = {
    assetId: asset.assetId,
    revision,
    descriptorUrl: store.publicUrl(currentDescriptorKey(asset.assetId)),
    publishedAt: now,
    catalogAssetId: String(catalogAsset._id),
  }
}

export async function cancelStreamedTerrainJob(ctx: Context): Promise<void> {
  const cancelled = cancelTerrainBuild(ctx.params.id, ctx.params.jobId)
  ctx.body = { cancelled }
}

export async function disableStreamedTerrainAsset(ctx: Context): Promise<void> {
  const asset = await StreamedTerrainAssetModel.findOne({ assetId: ctx.params.id })
  if (!asset) {
    ctx.status = 404
    return
  }
  asset.status = 'disabled'
  await asset.save()
  await AssetModel.updateMany(
    { 'metadata.streamedTerrain.assetId': asset.assetId },
    { $set: { isDeleted: true, deletedAt: new Date() } },
  )
  ctx.body = serializeTerrainAsset(asset.toObject() as never)
}

export async function enableStreamedTerrainAsset(ctx: Context): Promise<void> {
  const asset = await StreamedTerrainAssetModel.findOne({ assetId: ctx.params.id })
  if (!asset) {
    ctx.status = 404
    return
  }
  if (!asset.currentRevision) {
    ctx.throw(409, '地形尚未发布任何版本')
  }
  asset.status = 'ready'
  await asset.save()
  await AssetModel.updateMany(
    { 'metadata.streamedTerrain.assetId': asset.assetId },
    { $set: { isDeleted: false, deletedAt: null } },
  )
  ctx.body = serializeTerrainAsset(asset.toObject() as never)
}

export async function deleteStreamedTerrainAsset(ctx: Context): Promise<void> {
  const asset = await StreamedTerrainAssetModel.findOne({ assetId: ctx.params.id })
  if (!asset) {
    ctx.status = 404
    return
  }
  if (asset.references > 0 || asset.currentRevision) {
    ctx.throw(
      409,
      asset.references > 0
        ? `地形仍被 ${asset.references} 个场景或发布包引用，不能删除`
        : '已发布的地形配置仍可能被场景使用，请先停用而不要删除',
    )
  }
  await AssetModel.updateMany(
    { 'metadata.streamedTerrain.assetId': asset.assetId },
    { $set: { isDeleted: true, deletedAt: new Date() } },
  )
  await asset.deleteOne()
  ctx.status = 204
}

export async function listPublicStreamedTerrains(ctx: Context): Promise<void> {
  const assets = await StreamedTerrainAssetModel.find({
    status: 'ready',
    currentRevision: { $ne: null },
  }).sort({ name: 1 }).lean()
  const store = getTerrainObjectStore()
  ctx.body = {
    items: assets.map((asset) => ({
      assetId: asset.assetId,
      name: asset.name,
      description: asset.description,
      revision: asset.currentRevision,
      descriptorUrl: store.publicUrl(currentDescriptorKey(asset.assetId)),
      updatedAt: asset.updatedAt,
    })),
  }
}

function extractUploadedFile(
  files: Record<string, unknown> | undefined,
  field: string,
): UploadedFileLike | null {
  const value = files?.[field]
  const candidate = Array.isArray(value) ? value[0] : value
  return candidate && typeof candidate === 'object' && 'filepath' in candidate
    ? candidate as UploadedFileLike
    : null
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function syncStreamedTerrainCatalogAsset(input: {
  assetId: string
  name: string
  description: string
  revision: string
  descriptor: string
  descriptorKey: string
  descriptorUrl: string
  contentHash: string
}) {
  const normalizedName = '流式地形'
  let category = await AssetCategoryModel.findOne({
    parentId: null,
    normalizedName,
  })
  if (!category) {
    category = await AssetCategoryModel.create({
      name: normalizedName,
      normalizedName,
      description: '可在线流式加载的地形解析配置',
      parentId: null,
      depth: 0,
      pathIds: [],
      pathNames: [],
      rootId: undefined,
    })
    category.pathIds = [category._id]
    category.pathNames = [category.name]
    category.rootId = category._id
    await category.save()
  }
  const metadata = {
    streamedTerrain: {
      assetId: input.assetId,
      revision: input.revision,
      descriptorUrl: input.descriptorUrl,
      schemaVersion: JSON.parse(input.descriptor).schemaVersion,
    },
  }
  const existing = await AssetModel.findOne({
    'metadata.streamedTerrain.assetId': input.assetId,
  })
  if (existing) {
    existing.name = input.name
    existing.categoryId = category._id
    existing.description = input.description
    existing.url = input.descriptorUrl
    existing.fileKey = input.descriptorKey
    existing.contentHash = input.contentHash
    existing.contentHashAlgorithm = 'sha256'
    existing.mimeType = 'application/json'
    existing.originalFilename = `${input.name}.hterrain`
    existing.metadata = metadata
    existing.isDeleted = false
    existing.deletedAt = null
    await existing.save()
    return existing
  }
  return AssetModel.create({
    name: input.name,
    categoryId: category._id,
    type: 'streamedTerrain',
    size: Buffer.byteLength(input.descriptor),
    color: null,
    url: input.descriptorUrl,
    fileKey: input.descriptorKey,
    previewUrl: undefined,
    thumbnailUrl: undefined,
    contentHash: input.contentHash,
    contentHashAlgorithm: 'sha256',
    assetRole: 'master',
    bundleRole: null,
    bundlePrimaryAssetId: null,
    description: input.description,
    originalFilename: `${input.name}.hterrain`,
    mimeType: 'application/json',
    metadata,
    isDeleted: false,
    deletedAt: null,
  })
}

export function createTerrainDescriptorEtag(assetId: string, revision: string): string {
  return crypto.createHash('sha256').update(`${assetId}:${revision}`).digest('base64url')
}
