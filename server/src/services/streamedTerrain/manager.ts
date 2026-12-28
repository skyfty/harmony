import crypto from 'node:crypto'
import { nanoid } from 'nanoid'
import {
  buildTerrainRevision,
  inspectTerrainSourceArchive,
} from './builder'
import {
  StreamedTerrainAssetModel,
  type StreamedTerrainAssetRecord,
} from '@/models/StreamedTerrainAsset'
import type { TerrainBuildJob, TerrainBuildStatus } from '@harmony/schema'
import { parseTerrainDescriptor } from '@harmony/schema'

const runningJobs = new Map<string, AbortController>()

export function listActiveTerrainBuilds(): TerrainBuildJob[] {
  return [...runningJobs.keys()].map((id) => ({
    id,
    assetId: id.split(':')[0] ?? '',
    revision: null,
    status: 'building',
    progress: 0,
    phase: '构建中',
    message: null,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date().toISOString(),
  }))
}

export function queueTerrainBuild(
  assetId: string,
  sourceArchive: Uint8Array,
  objectStore: Parameters<typeof buildTerrainRevision>[0]['objectStore'],
): string {
  const jobId = `${assetId}:${nanoid(12)}`
  const controller = new AbortController()
  runningJobs.set(jobId, controller)
  const now = new Date()
  const jobInsert = StreamedTerrainAssetModel.updateOne(
    { assetId },
    {
      $push: {
        jobs: {
          id: jobId,
          revision: null,
          status: 'queued',
          progress: 0,
          phase: '等待构建',
          message: null,
          createdAt: now,
          updatedAt: now,
        },
      },
    },
  )
  void (async () => {
    await jobInsert
    try {
      const archive = inspectTerrainSourceArchive(sourceArchive)
      let lastProgressWrite = 0
      const result = await buildTerrainRevision({
        assetId,
        archive,
        objectStore,
        onProgress: (progress) => {
          if (controller.signal.aborted) {
            throw new DOMException('构建已取消', 'AbortError')
          }
          const now = Date.now()
          if (now - lastProgressWrite < 250 && progress.progress < 1) {
            return
          }
          lastProgressWrite = now
          void updateJob(assetId, jobId, {
            status: progress.status,
            progress: progress.progress,
            phase: progress.phase,
            message: progress.message,
            revision: null,
          })
        },
      })
      if (controller.signal.aborted) {
        return
      }
      const existing = await StreamedTerrainAssetModel.findOne({ assetId }).lean()
      let coverageWarning: string | null = null
      if (existing?.currentRevision) {
        const currentRecord = existing.revisions.find((item) => item.revision === existing.currentRevision)
        if (currentRecord) {
          const currentDescriptor = parseTerrainDescriptor(
            await objectStore.getText(currentRecord.descriptorKey),
          )
          coverageWarning = assertCompatibleTerrainOrigin(currentDescriptor, result.descriptor)
        }
      }
      const createdAt = new Date()
      await StreamedTerrainAssetModel.updateOne(
        { assetId, 'revisions.revision': { $ne: result.revision } },
        {
          $push: {
            revisions: {
              revision: result.revision,
              descriptorUrl: objectStore.publicUrl(
                `streamed-terrain/revisions/${encodeURIComponent(assetId)}/${result.revision}/terrain.hterrain`,
              ),
              descriptorKey: `streamed-terrain/revisions/${encodeURIComponent(assetId)}/${result.revision}/terrain.hterrain`,
              buildFingerprint: result.buildFingerprint,
              sourceSha256: archive.sourceSha256,
              sourceKey: `streamed-terrain/sources/${archive.sourceSha256}.zip`,
              createdAt,
              publishedAt: null,
              nodeCount: result.nodeCount,
              renderBlockCount: result.renderBlockCount,
              queryBlockCount: result.queryBlockCount,
              textureCount: result.textureCount,
              sourceBytes: result.sourceBytes,
              builtBytes: result.builtBytes,
            },
          },
        },
      )
      await updateJob(assetId, jobId, {
        status: 'ready',
        progress: 1,
        phase: '等待发布',
        message: coverageWarning
          ? `构建与校验完成；${coverageWarning}`
          : '构建与校验完成',
        revision: result.revision,
      })
    } catch (error) {
      const aborted = controller.signal.aborted
        || (error instanceof DOMException && error.name === 'AbortError')
      await updateJob(assetId, jobId, {
        status: aborted ? 'cancelled' : 'failed',
        progress: 1,
        phase: aborted ? '已取消' : '构建失败',
        message: error instanceof Error ? error.message : String(error),
        revision: null,
      })
    } finally {
      runningJobs.delete(jobId)
    }
  })()
  return jobId
}

function assertCompatibleTerrainOrigin(
  current: ReturnType<typeof parseTerrainDescriptor>,
  candidate: ReturnType<typeof parseTerrainDescriptor>,
): string | null {
  const currentOrigin = current.coordinateSystem.origin
  const candidateOrigin = candidate.coordinateSystem.origin
  if (
    current.coordinateSystem.kind !== candidate.coordinateSystem.kind
    || current.coordinateSystem.sourceSrid !== candidate.coordinateSystem.sourceSrid
    || Math.abs(currentOrigin.longitude - candidateOrigin.longitude) > 1e-9
    || Math.abs(currentOrigin.latitude - candidateOrigin.latitude) > 1e-9
    || Math.abs(currentOrigin.ellipsoidHeight - candidateOrigin.ellipsoidHeight) > 0.001
  ) {
    throw new Error('新版本改变了地形局部原点和 CRS；请创建新地形资产，不能覆盖当前资产')
  }
  if (current.coordinateSystem.heightDatum.kind !== candidate.coordinateSystem.heightDatum.kind) {
    throw new Error('新版本改变了高程基准；请先转换源数据或创建新地形资产')
  }
  for (let axis = 0; axis < 3; axis += 1) {
    if (
      candidate.bounds.min[axis]! > current.bounds.min[axis]
      || candidate.bounds.max[axis]! < current.bounds.max[axis]
    ) {
      return '新版本缩小了空间覆盖范围，发布前请确认已有场景不受影响'
    }
  }
  return null
}

export async function resumeInterruptedTerrainBuilds(
  objectStore: Parameters<typeof buildTerrainRevision>[0]['objectStore'] & {
    getBytes(key: string): Promise<Uint8Array>
  },
): Promise<void> {
  const candidates = await StreamedTerrainAssetModel.find({
    'jobs.status': {
      $in: ['queued', 'preflighting', 'building', 'validating', 'publishing'],
    },
  })
  for (const asset of candidates) {
    const activeJob = [...asset.jobs].reverse().find((job) => (
      ['queued', 'preflighting', 'building', 'validating', 'publishing'].includes(job.status)
    ))
    if (!activeJob || runningJobs.has(activeJob.id)) {
      continue
    }
    activeJob.status = 'failed'
    activeJob.phase = '服务重启'
    activeJob.message = '构建因服务重启中断，已自动重新排队'
    activeJob.updatedAt = new Date()
    await asset.save()
    try {
      const archive = await objectStore.getBytes(asset.sourceKey)
      queueTerrainBuild(asset.assetId, archive, objectStore)
    } catch (error) {
      await updateJob(asset.assetId, activeJob.id, {
        status: 'failed',
        progress: 1,
        phase: '恢复构建失败',
        message: error instanceof Error ? error.message : String(error),
        revision: null,
      })
    }
  }
}

export function cancelTerrainBuild(assetId: string, jobId: string): boolean {
  const job = runningJobs.get(jobId)
  if (!job || !jobId.startsWith(`${assetId}:`)) {
    return false
  }
  const controller = job
  controller.abort()
  return true
}

async function updateJob(
  assetId: string,
  jobId: string,
  update: {
    status: TerrainBuildStatus
    progress: number
    phase: string
    message: string | null
    revision: string | null
  },
): Promise<void> {
  await StreamedTerrainAssetModel.updateOne(
    { assetId, 'jobs.id': jobId },
    {
      $set: {
        'jobs.$.status': update.status,
        'jobs.$.progress': update.progress,
        'jobs.$.phase': update.phase,
        'jobs.$.message': update.message,
        'jobs.$.revision': update.revision,
        'jobs.$.updatedAt': new Date(),
      },
    },
  ).catch(() => undefined)
}

export function serializeTerrainAsset(
  value: StreamedTerrainAssetRecord & { _id?: unknown },
): Record<string, unknown> {
  return {
    id: value.assetId,
    assetId: value.assetId,
    name: value.name,
    description: value.description,
    status: value.status,
    currentRevision: value.currentRevision,
    sourceSha256: value.sourceSha256,
    sourceFilename: value.sourceFilename,
    references: value.references,
    revisions: value.revisions,
    jobs: value.jobs.slice(-12).reverse(),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}

export function createTerrainAssetId(): string {
  return `terrain-${nanoid(14)}`
}

export function hashTerrainBytes(value: Uint8Array): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}
