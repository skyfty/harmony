import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import {
  access,
  copyFile,
  readdir,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Context } from 'koa'
import { Types } from 'mongoose'
import {
  createGaussianSplatAssetConfig,
  DEFAULT_GAUSSIAN_SPLAT_RENDER_DEFAULTS,
  GAUSSIAN_SPLAT_CONFIG_ASSET_TYPE,
  GAUSSIAN_SPLAT_SOURCE_ASSET_TYPE,
  type GaussianSplatAssetConfig,
  type GaussianSplatManifest,
  type GaussianSplatNormalization,
} from '@harmony/schema/gaussianSplatConfig'
import { inspectRadHeader } from '@harmony/schema/radMetadata'
import { appConfig } from '@/config/env'
import { AssetModel } from '@/models/Asset'
import { ensureCategoryPath, ensureRootCategory } from '@/services/assetCategoryService'

const GAUSSIAN_SPLAT_ROOT = 'splats'
const GAUSSIAN_SPLAT_ASSETS_ROOT = `${GAUSSIAN_SPLAT_ROOT}/assets`
const GAUSSIAN_SPLAT_SESSIONS_ROOT = `${GAUSSIAN_SPLAT_ROOT}/.staging`
const GAUSSIAN_SPLAT_PUBLIC_ROOT = `${GAUSSIAN_SPLAT_ROOT}/public-assets`
const SESSION_TTL_MS = 24 * 60 * 60 * 1000
const DEFAULT_CHUNK_SIZE = 8 * 1024 * 1024
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024 * 1024
const RAD_HEADER_WINDOW = 1024 * 1024
const SIGNED_URL_BUCKET_MS = 24 * 60 * 60 * 1000

interface GaussianSplatSession {
  id: string
  owner: string
  name: string
  filename: string
  byteLength: number
  chunkSize: number
  receivedBytes: number
  configAssetId: string
  sourceAssetId: string
  replaceConfigAssetId: string | null
  createdAt: string
  updatedAt: string
}

interface GaussianSplatAssetMetadata {
  gaussianSplat: {
    sourceAssetId: string
    contentRevision: string
    configRevision: string
    fileKey: string
    public: boolean
    normalization: GaussianSplatNormalization
    defaults: GaussianSplatAssetConfig['defaults']
  }
}

function storageRoot(): string {
  return path.resolve(appConfig.assetStoragePath)
}

function sessionDirectory(id: string): string {
  return path.join(storageRoot(), GAUSSIAN_SPLAT_SESSIONS_ROOT, id)
}

function sessionFile(id: string): string {
  return path.join(sessionDirectory(id), 'session.json')
}

function stagingFile(id: string): string {
  return path.join(sessionDirectory(id), 'upload.part')
}

function publicAssetUrl(relativeStoragePath: string): string {
  const base = appConfig.assetPublicUrl.replace(/\/+$/, '')
  return `${base}/${relativeStoragePath.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`
}

function numericEnvironment(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

function getMaxBytes(): number {
  return numericEnvironment('GAUSSIAN_SPLAT_MAX_BYTES', DEFAULT_MAX_BYTES)
}

function ownerId(ctx: Context): string {
  return String(ctx.state.adminAuthUser?.id ?? ctx.state.user?.id ?? '')
}

function requireOwner(ctx: Context): string {
  const id = ownerId(ctx)
  if (!id) ctx.throw(401, 'Unauthorized')
  return id
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && Types.ObjectId.isValid(value)
}

function safeFilename(value: unknown): string {
  if (typeof value !== 'string') return ''
  return path.basename(value.trim()).replace(/[\u0000-\u001f\u007f]/g, '')
}

async function readSession(id: string): Promise<GaussianSplatSession> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('上传会话不存在')
  }
  try {
    return JSON.parse(await readFile(sessionFile(id), 'utf8')) as GaussianSplatSession
  } catch {
    throw new Error('上传会话不存在或已过期')
  }
}

async function writeSession(session: GaussianSplatSession): Promise<void> {
  session.updatedAt = new Date().toISOString()
  await writeFile(sessionFile(session.id), JSON.stringify(session), 'utf8')
}

async function removeSession(id: string): Promise<void> {
  await rm(sessionDirectory(id), { recursive: true, force: true }).catch(() => undefined)
}

export async function cleanupExpiredGaussianSplatUploads(): Promise<void> {
  const root = path.join(storageRoot(), GAUSSIAN_SPLAT_SESSIONS_ROOT)
  let entries: string[] = []
  try {
    entries = await readdir(root)
  } catch {
    return
  }
  const cutoff = Date.now() - SESSION_TTL_MS
  await Promise.all(entries.map(async (id) => {
    try {
      const session = await readSession(id)
      if (Date.parse(session.updatedAt) < cutoff) await removeSession(id)
    } catch {
      await removeSession(id)
    }
  }))
}

async function findConfigAsset(configAssetId: string, options: { includeDeleted?: boolean } = {}) {
  if (!isObjectId(configAssetId)) return null
  return AssetModel.findOne({
    _id: configAssetId,
    type: GAUSSIAN_SPLAT_CONFIG_ASSET_TYPE,
    ...(options.includeDeleted ? {} : { isDeleted: false }),
  }).exec()
}

function readAssetMetadata(asset: Awaited<ReturnType<typeof findConfigAsset>>): GaussianSplatAssetMetadata['gaussianSplat'] {
  const metadata = asset?.metadata as Partial<GaussianSplatAssetMetadata> | undefined
  const splat = metadata?.gaussianSplat
  if (!splat || typeof splat !== 'object') {
    throw new Error('高斯泼溅配置资产元数据损坏')
  }
  return splat
}

async function ensureDefaultSplatCategory() {
  const root = await ensureRootCategory()
  return ensureCategoryPath(['高斯泼溅'], {
    parentId: root._id,
    description: '由 Admin 上传并由配置资产驱动的在线高斯泼溅。',
  })
}

async function computeSha256(filePath: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(filePath), hash)
  return hash.digest('hex')
}

async function inspectFileHeader(filePath: string) {
  const handle = await open(filePath, 'r')
  try {
    const length = Math.min(RAD_HEADER_WINDOW, (await handle.stat()).size)
    const bytes = new Uint8Array(length)
    let offset = 0
    while (offset < length) {
      const result = await handle.read(bytes, offset, length - offset, offset)
      if (result.bytesRead <= 0) break
      offset += result.bytesRead
    }
    if (offset !== length) {
      throw new Error('无法完整读取 RAD 文件头')
    }
    return inspectRadHeader(bytes)
  } finally {
    await handle.close()
  }
}

function storageMarker(configAssetId: string): string {
  return path.join(storageRoot(), GAUSSIAN_SPLAT_PUBLIC_ROOT, configAssetId)
}

export async function markGaussianSplatPublic(configAssetId: string): Promise<void> {
  if (!isObjectId(configAssetId)) return
  await mkdir(path.dirname(storageMarker(configAssetId)), { recursive: true })
  await writeFile(storageMarker(configAssetId), new Date().toISOString(), 'utf8')
  const asset = await findConfigAsset(configAssetId, { includeDeleted: true })
  if (!asset) return
  const splat = readAssetMetadata(asset)
  if (!splat.public) {
    splat.public = true
    asset.markModified('metadata')
    await asset.save()
  }
}

function signaturePayload(configAssetId: string, relativeStoragePath: string, expires: number): string {
  return `${configAssetId}\n${relativeStoragePath}\n${expires}`
}

function signStoragePath(configAssetId: string, relativeStoragePath: string, expires: number): string {
  return createHmac('sha256', appConfig.jwtSecret)
    .update(signaturePayload(configAssetId, relativeStoragePath, expires))
    .digest('hex')
}

function signedPublicUrl(configAssetId: string, relativeStoragePath: string, publicAsset: boolean): string {
  const url = publicAssetUrl(relativeStoragePath)
  if (publicAsset) return url
  // Stable within a UTC day so an Editor reload reuses immutable browser
  // range blocks; the URL remains valid for between 24 and 48 hours.
  const expires = Math.floor(Date.now() / SIGNED_URL_BUCKET_MS) * SIGNED_URL_BUCKET_MS
    + SIGNED_URL_BUCKET_MS * 2
  const signature = signStoragePath(configAssetId, relativeStoragePath, expires)
  return `${url}?expires=${expires}&signature=${signature}`
}

/**
 * Called by the static file handler before serving any splat blob. Public
 * assets are permanent; private assets require a path-bound signed URL.
 */
export async function authorizeGaussianSplatBlobRequest(
  relativeStoragePath: string,
  query: URLSearchParams,
): Promise<boolean> {
  const normalized = relativeStoragePath.replace(/\\/g, '/').replace(/^\/+/, '')
  const match = /^splats\/assets\/([0-9a-f]{24})\//i.exec(normalized)
  if (!match) {
    return normalized.startsWith('splats/covers/')
  }
  // Configuration JSON contains no splat payload and is needed by the normal
  // Editor asset/package pipeline. The large source revisions remain guarded.
  if (/\/config\.gsplat\.json$/i.test(normalized)) {
    return true
  }
  const configAssetId = match[1]!
  try {
    await access(storageMarker(configAssetId))
    return true
  } catch {
    // Private assets fall through to signed URL validation.
  }
  const expires = Number(query.get('expires'))
  const supplied = query.get('signature') ?? ''
  if (!Number.isSafeInteger(expires) || expires < Date.now() || !/^[0-9a-f]{64}$/i.test(supplied)) {
    return false
  }
  const expected = signStoragePath(configAssetId, normalized, expires)
  const expectedBytes = Buffer.from(expected, 'hex')
  const suppliedBytes = Buffer.from(supplied, 'hex')
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes)
}

export async function createGaussianSplatUpload(ctx: Context): Promise<void> {
  const owner = requireOwner(ctx)
  const body = (ctx.request.body ?? {}) as Record<string, unknown>
  const filename = safeFilename(body.filename)
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const byteLength = Number(body.byteLength)
  const replaceConfigAssetId = body.replaceConfigAssetId ? String(body.replaceConfigAssetId) : null
  if (!filename.toLowerCase().endsWith('.rad')) {
    ctx.throw(400, '只支持上传 .rad 文件')
  }
  if (!name) ctx.throw(400, '资产名称不能为空')
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0) ctx.throw(400, '文件大小无效')
  if (byteLength > getMaxBytes()) ctx.throw(413, '文件超过服务器允许的高斯泼溅上传上限')

  let sourceAssetId = new Types.ObjectId().toString()
  let configAssetId = new Types.ObjectId().toString()
  if (replaceConfigAssetId) {
    const current = await findConfigAsset(replaceConfigAssetId)
    if (!current) ctx.throw(404, '要替换的高斯泼溅资产不存在')
    sourceAssetId = readAssetMetadata(current).sourceAssetId
    configAssetId = current._id.toString()
  }
  const now = new Date().toISOString()
  const session: GaussianSplatSession = {
    id: randomUUID(),
    owner,
    name,
    filename,
    byteLength,
    chunkSize: Math.min(DEFAULT_CHUNK_SIZE, Math.max(1, byteLength)),
    receivedBytes: 0,
    configAssetId,
    sourceAssetId,
    replaceConfigAssetId,
    createdAt: now,
    updatedAt: now,
  }
  await mkdir(sessionDirectory(session.id), { recursive: true })
  const handle = await open(stagingFile(session.id), 'w')
  try {
    await handle.truncate(byteLength)
  } finally {
    await handle.close()
  }
  await writeSession(session)
  ctx.status = 201
  ctx.body = {
    uploadId: session.id,
    chunkSize: session.chunkSize,
    receivedBytes: 0,
    byteLength,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  }
}

export async function getGaussianSplatUpload(ctx: Context): Promise<void> {
  const session = await readOwnedSession(ctx)
  ctx.body = {
    uploadId: session.id,
    chunkSize: session.chunkSize,
    receivedBytes: session.receivedBytes,
    byteLength: session.byteLength,
    name: session.name,
    filename: session.filename,
  }
}

async function readOwnedSession(ctx: Context): Promise<GaussianSplatSession> {
  const owner = requireOwner(ctx)
  const session = await readSession(ctx.params.id)
  if (session.owner !== owner) ctx.throw(404, '上传会话不存在')
  if (Date.parse(session.updatedAt) + SESSION_TTL_MS < Date.now()) {
    await removeSession(session.id)
    ctx.throw(410, '上传会话已过期')
  }
  return session
}

export async function uploadGaussianSplatChunk(ctx: Context): Promise<void> {
  const session = await readOwnedSession(ctx)
  const index = Number(ctx.params.index)
  if (!Number.isSafeInteger(index) || index < 0) ctx.throw(400, '分片编号无效')
  const offset = index * session.chunkSize
  if (offset >= session.byteLength && !(offset === 0 && session.byteLength === 0)) {
    ctx.throw(416, '分片超出文件范围')
  }
  const expectedLength = Math.min(session.chunkSize, session.byteLength - offset)
  if (offset + expectedLength <= session.receivedBytes) {
    ctx.status = 200
    ctx.body = { receivedBytes: session.receivedBytes, byteLength: session.byteLength }
    return
  }
  if (offset !== session.receivedBytes) {
    ctx.status = 409
    ctx.body = { receivedBytes: session.receivedBytes, byteLength: session.byteLength }
    return
  }
  const declaredLength = Number(ctx.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > 0 && declaredLength !== expectedLength) {
    ctx.throw(400, '分片长度与上传会话不一致')
  }
  const handle = await open(stagingFile(session.id), 'r+')
  let written = 0
  try {
    for await (const chunk of ctx.req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
      if (written + bytes.length > expectedLength) {
        throw new Error('上传分片超过预期长度')
      }
      await handle.write(bytes, 0, bytes.length, offset + written)
      written += bytes.length
    }
  } finally {
    await handle.close()
  }
  if (written !== expectedLength) {
    ctx.throw(400, `分片长度不完整：需要 ${expectedLength} 字节，收到 ${written} 字节`)
  }
  session.receivedBytes += written
  await writeSession(session)
  ctx.body = {
    receivedBytes: session.receivedBytes,
    byteLength: session.byteLength,
    complete: session.receivedBytes === session.byteLength,
  }
}

export async function completeGaussianSplatUpload(ctx: Context): Promise<void> {
  const session = await readOwnedSession(ctx)
  if (session.receivedBytes !== session.byteLength) {
    ctx.status = 409
    ctx.body = {
      receivedBytes: session.receivedBytes,
      byteLength: session.byteLength,
      message: '文件分片尚未上传完整',
    }
    return
  }
  const stagingPath = stagingFile(session.id)
  let sha256 = ''
  let inspected: Awaited<ReturnType<typeof inspectFileHeader>>
  try {
    sha256 = await computeSha256(stagingPath)
    inspected = await inspectFileHeader(stagingPath)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'RAD 文件校验失败'
    ctx.throw(422, `RAD 文件校验失败：${message}`)
  }

  const existing = session.replaceConfigAssetId ? await findConfigAsset(session.replaceConfigAssetId) : null
  const existingSplat = existing ? readAssetMetadata(existing) : null
  const contentRevision = sha256.slice(0, 24)
  const fileKey = `${GAUSSIAN_SPLAT_ASSETS_ROOT}/${session.configAssetId}/revisions/${contentRevision}/source.rad`
  const destination = path.join(storageRoot(), fileKey)
  await mkdir(path.dirname(destination), { recursive: true })
  try {
    await access(destination)
    await unlink(stagingPath)
  } catch {
    try {
      await rename(stagingPath, destination)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      await copyFile(stagingPath, destination)
      await unlink(stagingPath)
    }
  }

  const now = new Date().toISOString()
  const baseConfig = existing
    ? JSON.parse(await readFile(path.join(storageRoot(), existing.fileKey), 'utf8')) as GaussianSplatAssetConfig
    : null
  const config = createGaussianSplatAssetConfig({
    assetId: session.configAssetId,
    source: {
      assetId: session.sourceAssetId,
      contentId: contentRevision,
      filename: session.filename,
      mimeType: 'application/vnd.sparkjs.rad',
      byteLength: session.byteLength,
      sha256,
    },
    technical: {
      formatVersion: inspected.formatVersion,
      gaussianCount: inspected.gaussianCount,
      sourceBounds: null,
      normalizedBounds: { min: [-1, -1, -1], max: [1, 1, 1] },
      lodLevels: inspected.lodLevels,
      chunkCount: inspected.chunkCount,
    },
    normalization: baseConfig?.normalization ?? existingSplat?.normalization,
    defaults: baseConfig?.defaults ?? existingSplat?.defaults ?? DEFAULT_GAUSSIAN_SPLAT_RENDER_DEFAULTS,
    updatedAt: now,
  })
  const configBytes = Buffer.from(JSON.stringify(config, null, 2), 'utf8')
  const configRevision = `cfg-${createHash('sha256').update(configBytes).digest('hex').slice(0, 16)}`
  const configFileKey = `${GAUSSIAN_SPLAT_ASSETS_ROOT}/${session.configAssetId}/revisions/${configRevision}/config.gsplat.json`
  const configPath = path.join(storageRoot(), configFileKey)
  await mkdir(path.dirname(configPath), { recursive: true })
  await writeFile(configPath, configBytes, { flag: 'wx' }).catch(async (error) => {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  })

  const category = await ensureDefaultSplatCategory()
  const isPublic = existingSplat?.public === true
  const metadata: GaussianSplatAssetMetadata = {
    gaussianSplat: {
      sourceAssetId: session.sourceAssetId,
      contentRevision,
      configRevision,
      fileKey,
      public: isPublic,
      normalization: config.normalization,
      defaults: config.defaults,
    },
  }
  let configAsset
  if (existing) {
    existing.name = session.name
    existing.size = session.byteLength
    existing.url = publicAssetUrl(configFileKey)
    existing.fileKey = configFileKey
    existing.originalFilename = `${session.name}.gsplat.json`
    existing.mimeType = 'application/json'
    existing.metadata = metadata as unknown as Record<string, unknown>
    existing.markModified('metadata')
    await existing.save()
    configAsset = existing
    await AssetModel.findOneAndUpdate(
      { _id: session.sourceAssetId },
      {
        $set: {
          name: session.filename,
          size: session.byteLength,
          url: publicAssetUrl(fileKey),
          fileKey,
          originalFilename: session.filename,
          mimeType: 'application/vnd.sparkjs.rad',
          contentHash: sha256,
          contentHashAlgorithm: 'sha256',
        },
      },
    ).exec()
  } else {
    configAsset = await AssetModel.create({
      _id: session.configAssetId,
      name: session.name,
      categoryId: category._id,
      type: GAUSSIAN_SPLAT_CONFIG_ASSET_TYPE,
      assetRole: 'master',
      size: session.byteLength,
      url: publicAssetUrl(configFileKey),
      fileKey: configFileKey,
      description: `由 ${session.filename} 生成的高斯泼溅配置资产`,
      originalFilename: `${session.name}.gsplat.json`,
      mimeType: 'application/json',
      metadata: metadata as unknown as Record<string, unknown>,
      contentHash: createHash('sha256').update(configBytes).digest('hex'),
      contentHashAlgorithm: 'sha256',
      bundleRole: 'primary',
    })
    await AssetModel.create({
      _id: session.sourceAssetId,
      name: session.filename,
      categoryId: category._id,
      type: GAUSSIAN_SPLAT_SOURCE_ASSET_TYPE,
      assetRole: 'dependant',
      bundleRole: 'dependency',
      bundlePrimaryAssetId: configAsset._id,
      size: session.byteLength,
      url: publicAssetUrl(fileKey),
      fileKey,
      originalFilename: session.filename,
      mimeType: 'application/vnd.sparkjs.rad',
      contentHash: sha256,
      contentHashAlgorithm: 'sha256',
    })
  }
  await removeSession(session.id)
  ctx.status = existing ? 200 : 201
  ctx.body = {
    assetId: configAsset._id.toString(),
    sourceAssetId: session.sourceAssetId,
    contentRevision,
    manifestUrl: `/api/resources/gaussian-splats/${configAsset._id.toString()}/manifest`,
  }
}

export async function updateGaussianSplatConfig(ctx: Context): Promise<void> {
  const asset = await findConfigAsset(ctx.params.id)
  if (!asset) ctx.throw(404, '高斯泼溅配置资产不存在')
  const metadata = readAssetMetadata(asset)
  const currentPath = path.join(storageRoot(), asset.fileKey)
  const current = JSON.parse(await readFile(currentPath, 'utf8')) as GaussianSplatAssetConfig
  const body = (ctx.request.body ?? {}) as {
    normalization?: GaussianSplatAssetConfig['normalization']
    defaults?: GaussianSplatAssetConfig['defaults']
  }
  const next = createGaussianSplatAssetConfig({
    assetId: current.assetId,
    source: current.source,
    technical: current.technical,
    normalization: body.normalization ?? current.normalization,
    defaults: body.defaults ?? current.defaults,
  })
  const bytes = Buffer.from(JSON.stringify(next, null, 2), 'utf8')
  const revision = `cfg-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`
  const fileKey = `${GAUSSIAN_SPLAT_ASSETS_ROOT}/${current.assetId}/revisions/${revision}/config.gsplat.json`
  const destination = path.join(storageRoot(), fileKey)
  await mkdir(path.dirname(destination), { recursive: true })
  await writeFile(destination, bytes, { flag: 'wx' }).catch(async (error) => {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  })
  asset.fileKey = fileKey
  asset.url = publicAssetUrl(fileKey)
  asset.metadata = {
    gaussianSplat: {
      ...metadata,
      configRevision: revision,
      normalization: next.normalization,
      defaults: next.defaults,
    },
  }
  asset.markModified('metadata')
  await asset.save()
  ctx.body = next
}

export async function uploadGaussianSplatCover(ctx: Context): Promise<void> {
  const asset = await findConfigAsset(ctx.params.id)
  if (!asset) ctx.throw(404, '高斯泼溅配置资产不存在')
  const files = ctx.request.files as Record<string, unknown> | undefined
  const candidate = files?.cover as { filepath?: string; mimetype?: string } | Array<{ filepath?: string; mimetype?: string }> | undefined
  const file = Array.isArray(candidate) ? candidate[0] : candidate
  if (!file?.filepath) ctx.throw(400, '请选择封面图片')
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype ?? '')) {
    ctx.throw(400, '封面只支持 PNG、JPEG 或 WebP')
  }
  const extension = file.mimetype === 'image/png' ? 'png' : file.mimetype === 'image/webp' ? 'webp' : 'jpg'
  const fileKey = `splats/covers/${asset._id.toString()}/${randomUUID()}.${extension}`
  const destination = path.join(storageRoot(), fileKey)
  await mkdir(path.dirname(destination), { recursive: true })
  await copyFile(file.filepath, destination)
  asset.thumbnailUrl = publicAssetUrl(fileKey)
  asset.previewUrl = asset.thumbnailUrl
  await asset.save()
  ctx.body = { thumbnailUrl: asset.thumbnailUrl }
}

function hasResourceRead(ctx: Context): boolean {
  const permissions = ctx.state.user?.permissions
  return Array.isArray(permissions) && permissions.includes('resource:read')
}

export async function getGaussianSplatManifest(ctx: Context): Promise<void> {
  const asset = await findConfigAsset(ctx.params.id, { includeDeleted: true })
  if (!asset) ctx.throw(404, '高斯泼溅资产不存在')
  const metadata = readAssetMetadata(asset)
  if (asset.isDeleted && !metadata.public) {
    ctx.throw(404, '高斯泼溅资产不存在')
  }
  if (!metadata.public && !hasResourceRead(ctx)) {
    ctx.throw(401, '该高斯泼溅资产尚未公开')
  }
  const configKey = asset.fileKey
  const manifest: GaussianSplatManifest = {
    assetId: asset._id.toString(),
    configAssetId: asset._id.toString(),
    configRevision: metadata.configRevision,
    configUrl: signedPublicUrl(asset._id.toString(), configKey, metadata.public),
    contentUrl: signedPublicUrl(asset._id.toString(), metadata.fileKey, metadata.public),
    contentRevision: metadata.contentRevision,
  }
  ctx.set('Cache-Control', metadata.public ? 'no-cache' : 'private, no-store')
  ctx.body = manifest
}

export async function getGaussianSplatUploadStatusForConfig(ctx: Context): Promise<void> {
  const asset = await findConfigAsset(ctx.params.id)
  if (!asset) ctx.throw(404, '高斯泼溅资产不存在')
  const metadata = readAssetMetadata(asset)
  const config = JSON.parse(
    await readFile(path.join(storageRoot(), asset.fileKey), 'utf8'),
  ) as GaussianSplatAssetConfig
  ctx.body = {
    assetId: asset._id.toString(),
    contentRevision: metadata.contentRevision,
    configRevision: metadata.configRevision,
    public: metadata.public,
    url: asset.url,
    thumbnailUrl: asset.thumbnailUrl ?? null,
    config,
  }
}
