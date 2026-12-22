import { createHash, randomBytes } from 'node:crypto'
import mongoose, { Types, type ClientSession } from 'mongoose'
import type {
  PublishedRewardCatalog,
  RewardCatalogPoint,
  RewardCatalogScript,
} from '@harmony/schema/rewardCatalog'
import { ALL_CHECKINS_EVENT_ID, scriptEventId } from '@harmony/schema/rewardCatalog'
import type {
  RewardAwardFailure,
  RewardAwardView,
  RewardReportResult,
} from '@harmony/schema/rewardProtocol'
import { CouponModel } from '@/models/Coupon'
import { CouponTypeModel } from '@/models/CouponType'
import { SceneModel } from '@/models/Scene'
import { SceneSpotModel } from '@/models/SceneSpot'
import {
  SpotCompletionFactModel,
  SpotCouponCodeSessionModel,
  SpotCouponConfigModel,
  SpotCouponRedemptionModel,
  SpotCouponScanProofModel,
  SpotPointFactModel,
  SpotRewardGrantRecordModel,
  SpotRewardOperationModel,
} from '@/models/SpotCoupon'
import { UserCouponModel } from '@/models/UserCoupon'

const CODE_LIFETIME_MS = 30_000
const SCAN_PROOF_LIFETIME_MS = 60_000
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/
const OPERATION_PATTERN = /^[A-Za-z0-9_-]{8,128}$/

export class SpotCouponError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

type OperationContext = {
  operationId: string
  userId: Types.ObjectId
  spotId: Types.ObjectId
  eventId: string
  eventKind: 'entry' | 'point' | 'all-checkins' | 'script'
  acceptedAt: Date
}

type AwardCollector = {
  awarded: RewardAwardView[]
  failed: RewardAwardFailure[]
  seenCouponIds: Set<string>
}

function oid(value: unknown, field: string): Types.ObjectId {
  if (typeof value !== 'string' || !Types.ObjectId.isValid(value)) {
    throw new SpotCouponError(400, 'invalid_input', `${field} 无效`)
  }
  return new Types.ObjectId(value)
}

function operationId(value: unknown): string {
  if (typeof value !== 'string' || !OPERATION_PATTERN.test(value)) {
    throw new SpotCouponError(400, 'invalid_input', 'operationId 格式无效')
  }
  return value
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function payloadHash(value: unknown): string {
  return hash(stableStringify(value))
}

function isTransient(error: unknown): boolean {
  const candidate = error as { code?: number; hasErrorLabel?: (label: string) => boolean; errorLabels?: string[] }
  return Boolean(
    candidate?.hasErrorLabel?.('TransientTransactionError')
    || candidate?.errorLabels?.includes('TransientTransactionError')
    || [6, 7, 89, 91, 112].includes(Number(candidate?.code)),
  )
}

async function inTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession()
  try {
    let lastError: unknown
    for (let attempt = 0; attempt < 5; attempt += 1) {
      let result!: T
      try {
        await session.withTransaction(async () => {
          result = await work(session)
        })
        return result
      } catch (error) {
        lastError = error
        if (!isTransient(error) || attempt === 4) throw error
      }
    }
    throw lastError
  } finally {
    await session.endSession()
  }
}

export function readPublishedRewardCatalog(metadata: unknown): PublishedRewardCatalog | null {
  if (!metadata || typeof metadata !== 'object') return null
  const value = (metadata as Record<string, unknown>).rewardCatalog
  if (!value || typeof value !== 'object') return null
  const catalog = value as Partial<PublishedRewardCatalog>
  if (catalog.version !== 1 || !Array.isArray(catalog.scenes)) return null
  return catalog as PublishedRewardCatalog
}

export type CatalogEventView = {
  eventId: string
  kind: 'point' | 'all-checkins' | 'script'
  displayName: string
  sceneId: string
  sceneName: string
  nodeId: string
  nodeName: string
  active: boolean
}

export function catalogEventViews(catalog: PublishedRewardCatalog): CatalogEventView[] {
  const views: CatalogEventView[] = []
  const allPoints = catalog.scenes.flatMap((scene) =>
    scene.points.map((point) => ({ ...point, scene })))
  for (const point of allPoints) {
    const displayName = point.nodeName && point.nodeName !== point.nodeId
      ? `${point.scene.sceneName} · ${point.nodeName}`
      : `${point.scene.sceneName} · ${point.nodeId}`
    views.push({
      eventId: point.eventId,
      kind: 'point',
      displayName,
      sceneId: point.scene.sceneId,
      sceneName: point.scene.sceneName,
      nodeId: point.nodeId,
      nodeName: point.nodeName,
      active: true,
    })
  }
  views.push({
    eventId: ALL_CHECKINS_EVENT_ID,
    kind: 'all-checkins',
    displayName: `全部打卡完成（包内 ${allPoints.length} 个打卡点）`,
    sceneId: '',
    sceneName: '',
    nodeId: '',
    nodeName: '',
    active: allPoints.length > 0,
  })
  for (const scene of catalog.scenes) {
    for (const script of scene.scripts) {
      views.push({
        eventId: script.eventId,
        kind: 'script',
        displayName: script.name || script.nodeName || script.behaviorId,
        sceneId: scene.sceneId,
        sceneName: scene.sceneName,
        nodeId: script.nodeId,
        nodeName: script.nodeName,
        active: true,
      })
    }
  }
  return views
}

async function loadSpotPackage(spotId: Types.ObjectId, session?: ClientSession) {
  const query = SceneSpotModel.findById(spotId)
  if (session) query.session(session)
  const spot = await query.lean()
  if (!spot) throw new SpotCouponError(404, 'spot_not_found', '景点不存在')
  const packageId = new Types.ObjectId(String(spot.sceneId))
  const sceneQuery = SceneModel.findById(packageId)
  if (session) sceneQuery.session(session)
  const scenePackage = await sceneQuery.lean()
  if (!scenePackage) throw new SpotCouponError(404, 'package_not_found', '景点关联的发布包不存在')
  const catalog = readPublishedRewardCatalog(scenePackage.metadata)
  if (!catalog) throw new SpotCouponError(409, 'package_metadata_missing', '发布包缺少卡券事件目录')
  return { spot, packageId, scenePackage, catalog }
}

export async function getRewardContext(spotIdValue: string) {
  const spotId = oid(spotIdValue, 'spotId')
  const context = await loadSpotPackage(spotId)
  const config = await SpotCouponConfigModel.findOne({ spotId }).lean()
  if (!config) return null
  return {
    spotId: String(spotId),
    packageId: String(context.packageId),
    packageVersion: context.catalog.packageVersion,
    catalogVersion: config.catalogVersion,
    events: catalogEventViews(context.catalog),
  }
}

async function existingReceipt(
  userId: Types.ObjectId,
  operation: string,
  requestHash: string,
  session: ClientSession,
): Promise<RewardReportResult | null> {
  const existing = await SpotRewardOperationModel.findOne({ userId, operationId: operation })
    .session(session)
    .lean()
  if (!existing) return null
  if (existing.payloadHash !== requestHash) {
    throw new SpotCouponError(409, 'operation_conflict', '同一操作 ID 不能提交不同内容')
  }
  return existing.result as RewardReportResult
}

async function saveReceipt(
  userId: Types.ObjectId,
  operation: string,
  requestHash: string,
  result: RewardReportResult,
  session: ClientSession,
): Promise<RewardReportResult> {
  await SpotRewardOperationModel.create([{
    userId,
    operationId: operation,
    payloadHash: requestHash,
    result,
  }], { session })
  return result
}

async function findCouponBindings(
  spotId: Types.ObjectId,
  packageId: Types.ObjectId,
  eventId: string,
  session: ClientSession,
): Promise<Types.ObjectId[]> {
  const config = await SpotCouponConfigModel.findOne({
    spotId,
    packageId,
    'eventBindings.eventId': eventId,
  }).session(session).lean()
  const binding = config?.eventBindings.find((entry) => entry.eventId === eventId && entry.activeInCurrentPackage)
  return (binding?.couponIds ?? []).map((couponId) => new Types.ObjectId(String(couponId)))
}

async function grantConfiguredCoupons(
  context: OperationContext,
  couponIds: Types.ObjectId[],
  session: ClientSession,
  collector: AwardCollector,
): Promise<void> {
  for (const couponId of couponIds) {
    const couponKey = String(couponId)
    if (collector.seenCouponIds.has(couponKey)) continue
    collector.seenCouponIds.add(couponKey)
    const coupon = await CouponModel.findById(couponId).session(session).lean()
    if (!coupon || coupon.deletedAt) {
      collector.failed.push({
        couponId: couponKey,
        title: coupon?.title ?? '卡券',
        reason: 'unavailable',
      })
      await SpotRewardGrantRecordModel.create([{
        ...context,
        couponId,
        userCouponId: null,
        outcome: 'unavailable',
      }], { session })
      continue
    }
    const owned = await UserCouponModel.findOne({ userId: context.userId, couponId })
      .session(session)
      .lean()
    if (owned) {
      await SpotRewardGrantRecordModel.create([{
        ...context,
        couponId,
        userCouponId: owned._id,
        outcome: 'owned',
      }], { session })
      continue
    }
    if (!coupon.validUntil || coupon.validUntil.getTime() <= context.acceptedAt.getTime()) {
      collector.failed.push({ couponId: couponKey, title: coupon.title, reason: 'expired' })
      await SpotRewardGrantRecordModel.create([{
        ...context,
        couponId,
        userCouponId: null,
        outcome: 'expired',
      }], { session })
      continue
    }
    const reserved = await CouponModel.findOneAndUpdate(
      {
        _id: coupon._id,
        deletedAt: null,
        $expr: { $lt: ['$grantedCount', '$stockLimit'] },
      },
      { $inc: { grantedCount: 1 } },
      { new: true, session },
    ).lean()
    if (!reserved) {
      collector.failed.push({ couponId: couponKey, title: coupon.title, reason: 'sold-out' })
      await SpotRewardGrantRecordModel.create([{
        ...context,
        couponId,
        userCouponId: null,
        outcome: 'sold-out',
      }], { session })
      continue
    }
    const type = coupon.typeId
      ? await CouponTypeModel.findById(coupon.typeId).session(session).lean()
      : null
    const created = await UserCouponModel.create([{
      userId: context.userId,
      couponId: coupon._id,
      status: 'unused',
      claimedAt: context.acceptedAt,
      expiresAt: coupon.validUntil,
      usedAt: null,
      usedByUserId: null,
      snapshot: {
        couponId: coupon._id,
        typeId: coupon.typeId ?? null,
        typeName: type?.name ?? '',
        typeCode: type?.code ?? '',
        typeIconUrl: type?.iconUrl ?? '',
        title: coupon.title,
        description: coupon.description,
        validUntil: coupon.validUntil,
        usageRules: coupon.usageRules ?? null,
        metadata: coupon.metadata ?? null,
      },
      metadata: {
        spotId: context.spotId,
        eventId: context.eventId,
        source: context.eventKind,
      },
    }], { session })
    const userCoupon = created[0]
    await SpotRewardGrantRecordModel.create([{
      ...context,
      couponId,
      userCouponId: userCoupon._id,
      outcome: 'awarded',
    }], { session })
    collector.awarded.push({
      userCouponId: String(userCoupon._id),
      couponId: couponKey,
      title: coupon.title,
      description: coupon.description,
      expiresAt: coupon.validUntil.toISOString(),
    })
  }
}

function emptyCollector(): AwardCollector {
  return { awarded: [], failed: [], seenCouponIds: new Set() }
}

function resultOf(operation: string, collector: AwardCollector, checkin?: RewardReportResult['checkin']): RewardReportResult {
  return {
    operationId: operation,
    accepted: true,
    awarded: collector.awarded,
    failed: collector.failed,
    ...(checkin ? { checkin } : {}),
  }
}

export async function reportSceneEntry(
  userId: Types.ObjectId,
  raw: { spotId: string; packageId: string; operationId: string },
): Promise<RewardReportResult> {
  const spotId = oid(raw.spotId, 'spotId')
  const packageId = oid(raw.packageId, 'packageId')
  const operation = operationId(raw.operationId)
  const requestHash = payloadHash({ kind: 'entry', spotId, packageId })
  return inTransaction(async (session) => {
    const previous = await existingReceipt(userId, operation, requestHash, session)
    if (previous) return previous
    const loaded = await loadSpotPackage(spotId, session)
    if (String(loaded.packageId) !== String(packageId)) {
      throw new SpotCouponError(409, 'package_stale', '景点发布包已更新，请重新进入')
    }
    const config = await SpotCouponConfigModel.findOne({ spotId, packageId }).session(session).lean()
    const collector = emptyCollector()
    if (config?.directCouponIds?.length) {
      await grantConfiguredCoupons({
        operationId: operation,
        userId,
        spotId,
        eventId: 'entry',
        eventKind: 'entry',
        acceptedAt: new Date(),
      }, config.directCouponIds.map((id) => new Types.ObjectId(String(id))), session, collector)
    }
    return saveReceipt(userId, operation, requestHash, resultOf(operation, collector), session)
  })
}

async function checkinProgress(
  userId: Types.ObjectId,
  spotId: Types.ObjectId,
  catalog: PublishedRewardCatalog,
  session: ClientSession,
) {
  const allPoints = catalog.scenes.flatMap((scene) => scene.points)
  const validIds = allPoints.map((point) => point.eventId)
  const facts = await SpotPointFactModel.find({
    userId,
    spotId,
    pointEventId: { $in: validIds },
  }).session(session).lean()
  const done = new Set(facts.map((fact) => fact.pointEventId))
  return {
    completedNodeIds: allPoints.filter((point) => done.has(point.eventId)).map((point) => point.nodeId),
    totalNodeIds: allPoints.map((point) => point.nodeId),
    allPointEventIds: allPoints.map((point) => point.eventId),
  }
}

export async function reportPointCheckin(
  userId: Types.ObjectId,
  raw: { spotId: string; packageId: string; eventId: string; nodeId: string; operationId: string },
): Promise<RewardReportResult> {
  const spotId = oid(raw.spotId, 'spotId')
  const packageId = oid(raw.packageId, 'packageId')
  const eventId = typeof raw.eventId === 'string' ? raw.eventId.trim() : ''
  const nodeId = typeof raw.nodeId === 'string' ? raw.nodeId.trim() : ''
  const operation = operationId(raw.operationId)
  const requestHash = payloadHash({ kind: 'point', spotId, packageId, eventId, nodeId })
  return inTransaction(async (session) => {
    const previous = await existingReceipt(userId, operation, requestHash, session)
    if (previous) return previous
    const loaded = await loadSpotPackage(spotId, session)
    if (String(loaded.packageId) !== String(packageId)) {
      throw new SpotCouponError(409, 'package_stale', '景点发布包已更新，请刷新场景')
    }
    const point = loaded.catalog.scenes.flatMap((scene) => scene.points)
      .find((entry) => entry.eventId === eventId && entry.nodeId === nodeId)
    if (!point) throw new SpotCouponError(400, 'invalid_event', '当前发布包没有该打卡点')
    const collector = emptyCollector()
    const acceptedAt = new Date()
    let firstPointCompletion = false
    const existing = await SpotPointFactModel.findOne({ userId, spotId, pointEventId: eventId })
      .session(session)
      .lean()
    if (!existing) {
      await SpotPointFactModel.create([{
        userId,
        spotId,
        pointEventId: eventId,
        acceptedAt,
      }], { session })
      firstPointCompletion = true
    }
    if (firstPointCompletion) {
      const couponIds = await findCouponBindings(spotId, packageId, eventId, session)
      await grantConfiguredCoupons({
        operationId: operation,
        userId,
        spotId,
        eventId,
        eventKind: 'point',
        acceptedAt,
      }, couponIds, session, collector)
    }
    const progress = await checkinProgress(userId, spotId, loaded.catalog, session)
    const currentIds = new Set((await SpotPointFactModel.find({
      userId,
      spotId,
      pointEventId: { $in: progress.allPointEventIds },
    }).session(session).select({ pointEventId: 1 }).lean()).map((fact) => fact.pointEventId))
    const completedAll = progress.allPointEventIds.length > 0
      && progress.allPointEventIds.every((id) => currentIds.has(id))
    if (completedAll) {
      const completion = await SpotCompletionFactModel.findOne({ userId, spotId }).session(session).lean()
      if (!completion) {
        await SpotCompletionFactModel.create([{ userId, spotId, acceptedAt }], { session })
        const couponIds = await findCouponBindings(spotId, packageId, ALL_CHECKINS_EVENT_ID, session)
        await grantConfiguredCoupons({
          operationId: operation,
          userId,
          spotId,
          eventId: ALL_CHECKINS_EVENT_ID,
          eventKind: 'all-checkins',
          acceptedAt,
        }, couponIds, session, collector)
      }
    }
    return saveReceipt(userId, operation, requestHash, resultOf(operation, collector, {
      nodeId,
      completedNodeIds: progress.completedNodeIds,
      totalNodeIds: progress.totalNodeIds,
    }), session)
  })
}

export async function reportScriptEvent(
  userId: Types.ObjectId,
  raw: { spotId: string; packageId: string; eventId: string; eventName?: string; operationId: string },
): Promise<RewardReportResult> {
  const spotId = oid(raw.spotId, 'spotId')
  const packageId = oid(raw.packageId, 'packageId')
  const eventId = scriptEventId(typeof raw.eventId === 'string' ? raw.eventId : '')
  if (eventId === 'script:') throw new SpotCouponError(400, 'invalid_event', '缺少事件 ID')
  const operation = operationId(raw.operationId)
  const requestHash = payloadHash({ kind: 'script', spotId, packageId, eventId })
  return inTransaction(async (session) => {
    const previous = await existingReceipt(userId, operation, requestHash, session)
    if (previous) return previous
    const loaded = await loadSpotPackage(spotId, session)
    if (String(loaded.packageId) !== String(packageId)) {
      throw new SpotCouponError(409, 'package_stale', '景点发布包已更新，请刷新场景')
    }
    const declared = loaded.catalog.scenes.flatMap((scene) => scene.scripts)
      .some((script) => script.eventId === eventId)
    if (!declared) throw new SpotCouponError(400, 'invalid_event', '当前发布包没有该 Coupon 事件')
    const collector = emptyCollector()
    const couponIds = await findCouponBindings(spotId, packageId, eventId, session)
    await grantConfiguredCoupons({
      operationId: operation,
      userId,
      spotId,
      eventId,
      eventKind: 'script',
      acceptedAt: new Date(),
    }, couponIds, session, collector)
    return saveReceipt(userId, operation, requestHash, resultOf(operation, collector), session)
  })
}

export type WalletCouponView = {
  id: string
  couponId: string
  title: string
  description: string
  type: { id: string; name: string; code: string; iconUrl: string } | null
  usageRules: Record<string, unknown> | null
  status: 'unused' | 'expired' | 'used'
  claimedAt: string
  expiresAt: string
  usedAt: string | null
}

function walletView(row: any, now = Date.now()): WalletCouponView {
  const snapshot = row.snapshot
  const status = row.status === 'unused' && new Date(snapshot.validUntil).getTime() <= now
    ? 'expired'
    : row.status
  return {
    id: String(row._id),
    couponId: String(row.couponId),
    title: snapshot.title,
    description: snapshot.description,
    type: snapshot.typeId
      ? {
          id: String(snapshot.typeId),
          name: snapshot.typeName ?? '',
          code: snapshot.typeCode ?? '',
          iconUrl: snapshot.typeIconUrl ?? '',
        }
      : null,
    usageRules: snapshot.usageRules ?? null,
    status,
    claimedAt: row.claimedAt.toISOString(),
    expiresAt: new Date(snapshot.validUntil).toISOString(),
    usedAt: row.usedAt?.toISOString?.() ?? null,
  }
}

export async function listWallet(userId: Types.ObjectId, status?: string): Promise<WalletCouponView[]> {
  const views = (await UserCouponModel.find({ userId, snapshot: { $exists: true } }).sort({ claimedAt: -1 }).lean())
    .map((row) => walletView(row))
  return status ? views.filter((item) => item.status === status) : views
}

export async function getWalletCoupon(userId: Types.ObjectId, id: string): Promise<WalletCouponView> {
  const row = await UserCouponModel.findOne({ _id: oid(id, 'couponId'), userId, snapshot: { $exists: true } }).lean()
  if (!row) throw new SpotCouponError(404, 'coupon_not_found', '卡券不存在')
  return walletView(row)
}

export type CodePresentation = {
  sessionId: string
  token: string
  scanUrl: string
  expiresAt: string
  status: WalletCouponView['status']
}

function scanBridgeUrl(): string {
  return (process.env.REWARD_SCAN_BRIDGE_URL || 'http://localhost:8092/#/pages/rewards/scan-bridge').replace(/\/+$/, '')
}

export async function presentCouponCode(
  userId: Types.ObjectId,
  id: string,
  previousSessionId?: string,
): Promise<CodePresentation> {
  const userCouponId = oid(id, 'couponId')
  return inTransaction(async (session) => {
    const coupon = await UserCouponModel.findOne({ _id: userCouponId, userId, snapshot: { $exists: true } })
      .session(session)
      .lean()
    if (!coupon) throw new SpotCouponError(404, 'coupon_not_found', '卡券不存在')
    const status = walletView(coupon).status
    const now = new Date()
    if (status !== 'unused') {
      await SpotCouponCodeSessionModel.updateMany(
        { userCouponId, userId, closedAt: null },
        { closedAt: now },
        { session },
      )
      return {
        sessionId: '',
        token: '',
        scanUrl: '',
        expiresAt: new Date(coupon.snapshot?.validUntil ?? coupon.expiresAt ?? 0).toISOString(),
        status,
      }
    }
    await SpotCouponCodeSessionModel.updateMany(
      {
        userCouponId,
        userId,
        closedAt: null,
        ...(previousSessionId && Types.ObjectId.isValid(previousSessionId)
          ? { _id: { $ne: new Types.ObjectId(previousSessionId) } }
          : {}),
      },
      { closedAt: now },
      { session },
    )
    let display = previousSessionId && Types.ObjectId.isValid(previousSessionId)
      ? await SpotCouponCodeSessionModel.findOne({
          _id: previousSessionId,
          userCouponId,
          userId,
          closedAt: null,
        }).session(session)
      : null
    if (display && display.expiresAt.getTime() > now.getTime() + 2_000) {
      return {
        sessionId: String(display._id),
        token: '',
        scanUrl: '',
        expiresAt: display.expiresAt.toISOString(),
        status,
      }
    }
    const token = randomBytes(24).toString('base64url')
    const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS)
    if (display) {
      display.tokenHash = hash(token)
      display.sequence += 1
      display.expiresAt = expiresAt
      await display.save({ session })
    } else {
      const created = await SpotCouponCodeSessionModel.create([{
        userId,
        userCouponId,
        tokenHash: hash(token),
        sequence: 1,
        expiresAt,
      }], { session })
      display = created[0]
    }
    return {
      sessionId: String(display._id),
      token,
      scanUrl: `${scanBridgeUrl()}?code=${encodeURIComponent(token)}`,
      expiresAt: expiresAt.toISOString(),
      status,
    }
  })
}

export async function closeCouponCode(userId: Types.ObjectId, id: string): Promise<void> {
  await SpotCouponCodeSessionModel.updateMany(
    { userId, userCouponId: oid(id, 'couponId'), closedAt: null },
    { closedAt: new Date() },
  )
}

export async function exchangeScanToken(redeemerUserId: Types.ObjectId, token: string) {
  if (!TOKEN_PATTERN.test(token)) throw new SpotCouponError(400, 'invalid_code', '券码无效')
  const now = new Date()
  const display = await SpotCouponCodeSessionModel.findOne({
    tokenHash: hash(token),
    closedAt: null,
    expiresAt: { $gt: new Date(now.getTime() - 2_000) },
  }).lean()
  if (!display) throw new SpotCouponError(400, 'code_expired', '券码已更新，请重新扫描')
  if (String(display.userId) === String(redeemerUserId)) {
    throw new SpotCouponError(403, 'self_redemption', '不能核销自己的卡券')
  }
  const code = randomBytes(18).toString('base64url')
  const expiresAt = new Date(now.getTime() + SCAN_PROOF_LIFETIME_MS)
  await SpotCouponScanProofModel.create({
    code,
    userCouponId: display.userCouponId,
    ownerUserId: display.userId,
    redeemerUserId,
    expiresAt,
  })
  return { proofCode: code, expiresAt: expiresAt.toISOString() }
}

export async function resolveScanProof(redeemerUserId: Types.ObjectId, proofCode: string) {
  const proof = await SpotCouponScanProofModel.findOne({
    code: proofCode,
    redeemerUserId,
    expiresAt: { $gt: new Date() },
    usedAt: null,
  }).lean()
  if (!proof) throw new SpotCouponError(400, 'scan_expired', '扫码凭证已过期，请重新扫描')
  const coupon = await UserCouponModel.findById(proof.userCouponId).lean()
  if (!coupon) throw new SpotCouponError(404, 'coupon_not_found', '卡券不存在')
  const status = walletView(coupon).status
  if (status !== 'unused') throw new SpotCouponError(409, `coupon_${status}`, '该卡券当前不可核销')
  if (String(coupon.userId) === String(redeemerUserId)) {
    throw new SpotCouponError(403, 'self_redemption', '不能核销自己的卡券')
  }
  return {
    proofCode,
    expiresAt: proof.expiresAt.toISOString(),
    coupon: {
      id: String(coupon._id),
      title: coupon.snapshot?.title ?? '',
      description: coupon.snapshot?.description ?? '',
      typeName: coupon.snapshot?.typeName ?? '',
      expiresAt: new Date(coupon.snapshot?.validUntil ?? coupon.expiresAt ?? 0).toISOString(),
    },
  }
}

export async function redeemCoupon(
  redeemerUserId: Types.ObjectId,
  raw: { operationId: string; proofCode: string },
) {
  const operation = operationId(raw.operationId)
  const proofCode = typeof raw.proofCode === 'string' ? raw.proofCode.trim() : ''
  return inTransaction(async (session) => {
    const previous = await SpotCouponRedemptionModel.findOne({
      redeemerUserId,
      operationId: operation,
    }).session(session).lean()
    if (previous) {
      return {
        operationId: operation,
        redeemed: true,
        couponId: String(previous.userCouponId),
        redeemedAt: previous.redeemedAt.toISOString(),
      }
    }
    const proof = await SpotCouponScanProofModel.findOne({
      code: proofCode,
      redeemerUserId,
      expiresAt: { $gt: new Date() },
      usedAt: null,
    }).session(session).lean()
    if (!proof) throw new SpotCouponError(400, 'scan_expired', '扫码凭证已过期，请重新扫描')
    const now = new Date()
    const coupon = await UserCouponModel.findOneAndUpdate(
      {
        _id: proof.userCouponId,
        status: 'unused',
        userId: { $ne: redeemerUserId },
        expiresAt: { $gt: now },
        'snapshot.validUntil': { $gt: now },
      },
      { $set: { status: 'used', usedAt: now, usedByUserId: redeemerUserId } },
      { new: true, session },
    ).lean()
    if (!coupon) {
      const current = await UserCouponModel.findById(proof.userCouponId).session(session).lean()
      if (current && String(current.userId) === String(redeemerUserId)) {
        throw new SpotCouponError(403, 'self_redemption', '不能核销自己的卡券')
      }
      if (current?.status === 'used') throw new SpotCouponError(409, 'coupon_used', '该券已经核销')
      if (current && walletView(current, now.getTime()).status === 'expired') {
        throw new SpotCouponError(409, 'coupon_expired', '该券已经过期')
      }
      throw new SpotCouponError(409, 'coupon_unavailable', '该券当前不可核销')
    }
    await SpotCouponRedemptionModel.create([{
      operationId: operation,
      userCouponId: coupon._id,
      ownerUserId: coupon.userId,
      redeemerUserId,
      redeemedAt: now,
    }], { session })
    await SpotCouponScanProofModel.updateMany(
      { userCouponId: coupon._id, usedAt: null },
      { usedAt: now },
      { session },
    )
    await SpotCouponCodeSessionModel.updateMany(
      { userCouponId: coupon._id, closedAt: null },
      { closedAt: now },
      { session },
    )
    return {
      operationId: operation,
      redeemed: true,
      couponId: String(coupon._id),
      redeemedAt: now.toISOString(),
    }
  })
}
