import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

const fixturePath = process.env.HARMONY_RAD_HEADER_FIXTURE
if (!fixturePath) throw new Error('HARMONY_RAD_HEADER_FIXTURE is required')
const storage = await mkdtemp(path.join(os.tmpdir(), 'harmony-gaussian-splat-smoke-'))
process.env.ASSET_STORAGE_PATH = storage
process.env.ASSET_PUBLIC_URL = 'http://localhost:4000/uploads'
process.env.JWT_SECRET = 'gaussian-splat-smoke-secret'
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const controller = await import('../src/controllers/gaussianSplatController')
const { AssetModel } = await import('../src/models/Asset')

function context(input: {
  body?: Record<string, unknown>
  params?: Record<string, string>
  owner?: boolean
  permissions?: string[]
  query?: Record<string, string>
  bytes?: Buffer
}) {
  const state: Record<string, unknown> = { adminAuthUser: input.owner ? { id: 'smoke-admin' } : undefined }
  if (input.permissions) state.user = { permissions: input.permissions }
  return {
    request: { body: input.body },
    params: input.params ?? {},
    state,
    req: input.bytes ? Readable.from([input.bytes]) : Readable.from([]),
    status: 200,
    body: undefined as unknown,
    get(name: string) {
      if (name.toLowerCase() === 'content-length') return String(input.bytes?.length ?? 0)
      return ''
    },
    set() {},
    throw(status: number, message: string): never {
      throw Object.assign(new Error(message), { status })
    },
  }
}

try {
  const bytes = await readFile(fixturePath)
  const created = context({
    owner: true,
    body: {
      name: 'Smoke Splat',
      filename: 'smoke.rad',
      byteLength: bytes.length,
    },
  })
  await controller.createGaussianSplatUpload(created as never)
  const uploadId = (created.body as { uploadId: string }).uploadId
  await controller.uploadGaussianSplatChunk(context({
    owner: true,
    params: { id: uploadId, index: '0' },
    bytes,
  }) as never)
  const completed = context({ owner: true, params: { id: uploadId } })
  await controller.completeGaussianSplatUpload(completed as never)
  const result = completed.body as { assetId: string; sourceAssetId: string; manifestUrl: string }
  assert.equal(result.manifestUrl, `/api/resources/gaussian-splats/${result.assetId}/manifest`)
  const configAsset = await AssetModel.findById(result.assetId).lean().exec()
  assert.equal(configAsset?.type, 'gaussian-splat-config')
  assert.equal(configAsset?.assetRole, 'master')
  const metadata = configAsset?.metadata as { gaussianSplat: { fileKey: string; contentRevision: string } }
  assert.ok(metadata.gaussianSplat.fileKey.endsWith('/source.rad'))
  assert.equal(metadata.gaussianSplat.contentRevision.length, 24)
  const sourceAsset = await AssetModel.findById(result.sourceAssetId).lean().exec()
  assert.equal(sourceAsset?.type, 'gaussian-splat')
  assert.equal(sourceAsset?.assetRole, 'dependant')

  const privateManifest = context({ params: { id: result.assetId } })
  await assert.rejects(() => controller.getGaussianSplatManifest(privateManifest as never), /尚未公开/)
  const signedManifest = context({ params: { id: result.assetId }, permissions: ['resource:read'] })
  await controller.getGaussianSplatManifest(signedManifest as never)
  const manifest = signedManifest.body as { contentUrl: string }
  const contentUrl = new URL(manifest.contentUrl)
  assert.equal(await controller.authorizeGaussianSplatBlobRequest(
    metadata.gaussianSplat.fileKey,
    contentUrl.searchParams,
  ), true)

  await controller.markGaussianSplatPublic(result.assetId)
  const publicManifest = context({ params: { id: result.assetId } })
  await controller.getGaussianSplatManifest(publicManifest as never)
  assert.doesNotMatch((publicManifest.body as { contentUrl: string }).contentUrl, /signature=/)
  assert.equal(await controller.authorizeGaussianSplatBlobRequest(
    metadata.gaussianSplat.fileKey,
    new URLSearchParams(),
  ), true)

  const replacement = context({
    owner: true,
    body: {
      name: 'Smoke Splat Replaced',
      filename: 'smoke-replaced.rad',
      byteLength: bytes.length,
      replaceConfigAssetId: result.assetId,
    },
  })
  await controller.createGaussianSplatUpload(replacement as never)
  const replaceUploadId = (replacement.body as { uploadId: string }).uploadId
  await controller.uploadGaussianSplatChunk(context({
    owner: true,
    params: { id: replaceUploadId, index: '0' },
    bytes,
  }) as never)
  const replaceCompleted = context({ owner: true, params: { id: replaceUploadId } })
  await controller.completeGaussianSplatUpload(replaceCompleted as never)
  assert.equal((replaceCompleted.body as { assetId: string }).assetId, result.assetId)
  const replaced = await AssetModel.findById(result.assetId).lean().exec()
  assert.equal(replaced?.name, 'Smoke Splat Replaced')
  assert.equal((replaced?.metadata as { gaussianSplat: { public: boolean } }).gaussianSplat.public, true)
  console.log('gaussian splat controller smoke passed')
} finally {
  await mongoose.disconnect()
  await mongo.stop()
  await rm(storage, { recursive: true, force: true })
}
