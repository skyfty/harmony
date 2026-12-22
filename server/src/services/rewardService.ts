import { createHash, randomBytes } from 'node:crypto'
import mongoose, { Types, type ClientSession } from 'mongoose'
import type {
  RewardAwardFailure,
  RewardAwardView,
  RewardReportResult,
} from '@harmony/schema/rewardProtocol'
import { ALL_CHECKINS_COMPLETED_EVENT } from '@harmony/schema/rewardProtocol'
import {
  RewardCheckinFactModel,
  RewardCodeSessionModel,
  RewardCompletionFactModel,
  RewardCouponDefinitionModel,
  RewardEventModel,
  RewardGrantAttemptModel,
  RewardGrantProgramModel,
  RewardOperationModel,
  RewardOwnedCouponModel,
  RewardRedemptionModel,
  RewardRuleModel,
  RewardScanProofModel,
  RewardScenePublicationModel,
  RewardSpotModel,
  RewardStaffAssignmentModel,
  RewardStaffModel,
  RewardStoreModel,
} from '@/models/Reward'

const CODE_LIFETIME_MS = 30_000
const SCAN_PROOF_LIFETIME_MS = 60_000
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/
const OPERATION_PATTERN = /^[A-Za-z0-9_-]{8,128}$/

export class RewardError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

type CheckinEventInput = {
  operationId: string
  spotId: string
  sceneVersionId: string
  nodeId: string
}

type NamedEventInput = {
  operationId: string
  spotId: string
  sceneVersionId: string
  eventName: string
  source: Record<string, string>
}

type EventContext = {
  eventId: Types.ObjectId
  acceptedAt: Date
  organizationId: Types.ObjectId
  spotId: Types.ObjectId
  sceneVersionId: Types.ObjectId
  userId: Types.ObjectId
  key: string
}

type AwardCollector = {
  awarded: Array<RewardAwardView & { _correlation: Types.ObjectId }>
  failed: RewardAwardFailure[]
}

function objectId(value: unknown, label: string): Types.ObjectId {
  if (typeof value !== 'string' || !Types.ObjectId.isValid(value)) {
    throw new RewardError(400, 'invalid_input', `${label} 无效`)
  }
  return new Types.ObjectId(value)
}

function operationId(value: unknown): string {
  if (typeof value !== 'string' || !OPERATION_PATTERN.test(value)) {
    throw new RewardError(400, 'invalid_input', 'operationId 格式无效')
  }
  return value
}

function requiredText(value: unknown, label: string, max = 128): string {
  if (typeof value !== 'string') {
    throw new RewardError(400, 'invalid_input', `${label} 不能为空`)
  }
  const normalized = value.trim()
  if (!normalized || normalized.length > max) {
    throw new RewardError(400, 'invalid_input', `${label} 长度无效`)
  }
  return normalized
}

export function normalizeRewardEventName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ')
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString('base64url')
}

function isTransient(error: unknown): boolean {
  const candidate = error as { code?: number; hasErrorLabel?: (label: string) => boolean; errorLabels?: string[] }
  if (candidate?.hasErrorLabel?.('TransientTransactionError')) {
    return true
  }
  if (candidate?.errorLabels?.includes('TransientTransactionError')) {
    return true
  }
  return [6, 7, 89, 91, 112].includes(Number(candidate?.code))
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
        if (!isTransient(error) || attempt === 4) {
          throw error
        }
      }
    }
    throw lastError
  } finally {
    await session.endSession()
  }
}

async function existingOperation(
  userId: Types.ObjectId,
  operation: string,
  payloadHash: string,
  session: ClientSession,
): Promise<RewardReportResult | null> {
  const row = await RewardOperationModel.findOne({ userId, operationId: operation }).session(session).lean()
  if (!row) return null
  if (row.payloadHash !== payloadHash) {
    throw new RewardError(409, 'operation_conflict', '同一操作 ID 不能提交不同内容')
  }
  return row.result as RewardReportResult
}

async function loadPublishedScene(
  spotId: Types.ObjectId,
  sceneVersionId: Types.ObjectId,
  session: ClientSession,
) {
  const [spot, scene] = await Promise.all([
    RewardSpotModel.findById(spotId).session(session).lean(),
    RewardScenePublicationModel.findOne({
      _id: sceneVersionId,
      spotId,
      status: 'active',
    })
      .session(session)
      .lean(),
  ])
  if (!spot) throw new RewardError(404, 'spot_not_found', '景点不存在')
  if (!scene || String(spot.activeSceneVersionId) !== String(scene._id)) {
    throw new RewardError(409, 'scene_version_stale', '场景版本已更新，请刷新后再试')
  }
  return { spot, scene }
}

async function recordAttempt(
  context: EventContext,
  rule: any,
  session: ClientSession,
  collector: AwardCollector,
): Promise<void> {
  const existing = await RewardGrantAttemptModel.findOne({ eventId: context.eventId, ruleId: rule._id })
    .session(session)
    .lean()
  if (existing) return

  const program = await RewardGrantProgramModel.findOne({ _id: rule.programId, status: 'active' })
    .session(session)
    .lean()
  const definition = program
    ? await RewardCouponDefinitionModel.findById(program.couponDefinitionId).session(session).lean()
    : null
  const title = definition?.title ?? rule.eventName
  const fail = async (reason: RewardAwardFailure['reason']) => {
    await RewardGrantAttemptModel.create(
      [{ eventId: context.eventId, ruleId: rule._id, programId: rule.programId, outcome: reason, ownedCouponIds: [] }],
      { session },
    )
    collector.failed.push({ programId: String(rule.programId), title, reason })
  }

  if (!program || !definition || program.status !== 'active') {
    await fail('inactive')
    return
  }

  const quantity = Math.max(1, Number(rule.quantity ?? 1))
  let expiresAt: Date
  if (program.validity?.kind === 'fixed') {
    if (!program.validity.endsAt || program.validity.endsAt.getTime() <= context.acceptedAt.getTime()) {
      await fail('expired')
      return
    }
    expiresAt = program.validity.endsAt
  } else if (program.validity?.kind === 'relative' && Number.isFinite(program.validity.days)) {
    expiresAt = new Date(context.acceptedAt.getTime() + Number(program.validity.days) * 86_400_000)
  } else {
    await fail('inactive')
    return
  }

  const ownedCount = await RewardOwnedCouponModel.countDocuments({
    programId: program._id,
    userId: context.userId,
  }).session(session)
  if (ownedCount + quantity > program.perUserLimit) {
    await fail('user-limit')
    return
  }

  // Updating the program document serializes concurrent awards and makes the
  // stock condition part of the same transaction as coupon creation.
  const reserved = await RewardGrantProgramModel.findOneAndUpdate(
    {
      _id: program._id,
      status: 'active',
      $expr: { $lte: [{ $add: ['$grantedCount', quantity] }, '$stockLimit'] },
    },
    { $inc: { grantedCount: quantity } },
    { new: true, session },
  ).lean()
  if (!reserved) {
    await fail('sold-out')
    return
  }

  const snapshot = {
    title: definition.title,
    description: definition.description,
    conditions: definition.conditions,
    iconUrl: definition.iconUrl ?? undefined,
    storeIds: program.storeIds,
    validFrom: program.validity?.kind === 'fixed' ? program.validity.startsAt : context.acceptedAt,
  }
  const created = await RewardOwnedCouponModel.create(
    Array.from({ length: quantity }, () => ({
      userId: context.userId,
      organizationId: context.organizationId,
      programId: program._id,
      ruleId: rule._id,
      eventId: context.eventId,
      snapshot,
      grantedAt: context.acceptedAt,
      expiresAt,
      status: 'unused',
    })),
    { session },
  )
  const rows = Array.isArray(created) ? created : [created]
  const ids = rows.map((entry) => entry._id as Types.ObjectId)
  await RewardGrantAttemptModel.create(
    [{ eventId: context.eventId, ruleId: rule._id, programId: program._id, outcome: 'awarded', ownedCouponIds: ids }],
    { session },
  )
  collector.awarded.push({
    userCouponId: String(ids[0]),
    title: definition.title,
    description: definition.description,
    expiresAt: expiresAt.toISOString(),
    quantity,
    _correlation: context.eventId,
  })
}

async function evaluateRules(context: EventContext, session: ClientSession, collector: AwardCollector) {
  const rules = await RewardRuleModel.find({
    spotId: context.spotId,
    sceneVersionId: context.sceneVersionId,
    eventKey: context.key,
    status: 'active',
    startsAt: { $lte: context.acceptedAt },
    endsAt: { $gt: context.acceptedAt },
  })
    .session(session)
    .sort({ version: -1 })
    .lean()

  const seenPrograms = new Set<string>()
  for (const rule of rules) {
    const key = String(rule.programId)
    if (seenPrograms.has(key)) continue
    seenPrograms.add(key)
    await recordAttempt(context, rule, session, collector)
  }
}

async function createRewardEvent(
  context: Omit<EventContext, 'eventId'> & {
    operationId: string
    kind: 'checkin' | 'named'
    payloadHash: string
  },
  session: ClientSession,
): Promise<EventContext> {
  const event = await RewardEventModel.create(
    [
      {
        operationId: context.key === ALL_CHECKINS_COMPLETED_EVENT
          ? `${context.operationId}:completion`
          : context.operationId,
        userId: context.userId,
        spotId: context.spotId,
        sceneVersionId: context.sceneVersionId,
        key: context.key,
        kind: context.kind,
        acceptedAt: context.acceptedAt,
        payloadHash: context.payloadHash,
      },
    ],
    { session },
  )
  return { ...context, eventId: event[0]._id as Types.ObjectId }
}

async function createOperationReceipt(
  userId: Types.ObjectId,
  operation: string,
  payloadHash: string,
  collector: AwardCollector,
  checkin: RewardReportResult['checkin'],
  session: ClientSession,
): Promise<RewardReportResult> {
  const result: RewardReportResult = {
    operationId: operation,
    accepted: true,
    awarded: collector.awarded.map(({ _correlation: _ignored, ...entry }) => entry),
    failed: collector.failed,
    ...(checkin ? { checkin } : {}),
  }
  await RewardOperationModel.create([{ userId, operationId: operation, payloadHash, result }], { session })
  return result
}

async function checkinView(
  userId: Types.ObjectId,
  spotId: Types.ObjectId,
  scene: any,
  session: ClientSession,
): Promise<NonNullable<RewardReportResult['checkin']>> {
  const facts = await RewardCheckinFactModel.find({ userId, spotId }).session(session).lean()
  const completed = new Set(facts.map((entry) => entry.nodeId))
  const totalNodeIds = (scene.checkinPointIds as string[]).filter(Boolean)
  return {
    nodeId: '',
    completedNodeIds: totalNodeIds.filter((nodeId) => completed.has(nodeId)),
    totalNodeIds,
  }
}

export async function reportCheckIn(userId: Types.ObjectId, raw: CheckinEventInput): Promise<RewardReportResult> {
  const operation = operationId(raw.operationId)
  const spotId = objectId(raw.spotId, 'spotId')
  const sceneVersionId = objectId(raw.sceneVersionId, 'sceneVersionId')
  const nodeId = requiredText(raw.nodeId, 'nodeId')
  const payloadHash = hash(stableStringify({ kind: 'checkin', spotId, sceneVersionId, nodeId }))

  return inTransaction(async (session) => {
    const previous = await existingOperation(userId, operation, payloadHash, session)
    if (previous) return previous
    const { spot, scene } = await loadPublishedScene(spotId, sceneVersionId, session)
    if (!scene.checkinPointIds.includes(nodeId)) {
      throw new RewardError(400, 'invalid_event', '该点位不在当前打卡集合中')
    }
    const acceptedAt = new Date()
    const collector: AwardCollector = { awarded: [], failed: [] }
    let isNew = false
    const priorFact = await RewardCheckinFactModel.findOne({ userId, spotId, nodeId }).session(session).lean()
    if (!priorFact) {
      try {
        await RewardCheckinFactModel.create(
          [{ userId, spotId, nodeId, sceneVersionId, acceptedAt }],
          { session },
        )
        isNew = true
      } catch (error: any) {
        if (Number(error?.code) !== 11000) throw error
      }
    }

    if (isNew) {
      const context = await createRewardEvent(
        {
          operationId: operation,
          userId,
          spotId,
          sceneVersionId,
          organizationId: spot.organizationId,
          acceptedAt,
          key: `checkin:${nodeId}`,
          kind: 'checkin',
          payloadHash,
        },
        session,
      )
      await evaluateRules(context, session, collector)

      const completed = await RewardCheckinFactModel.countDocuments({
        userId,
        spotId,
        nodeId: { $in: scene.checkinPointIds },
      }).session(session)
      if (scene.checkinPointIds.length > 0 && completed === scene.checkinPointIds.length) {
        let firstCompletion = false
        const priorCompletion = await RewardCompletionFactModel.findOne({ userId, spotId }).session(session).lean()
        if (!priorCompletion) {
          try {
            await RewardCompletionFactModel.create(
              [{ userId, spotId, sceneVersionId, completedAt: acceptedAt }],
              { session },
            )
            firstCompletion = true
          } catch (error: any) {
            if (Number(error?.code) !== 11000) throw error
          }
        }
        if (firstCompletion) {
          const completion = await createRewardEvent(
            {
              operationId: operation,
              userId,
              spotId,
              sceneVersionId,
              organizationId: spot.organizationId,
              acceptedAt,
              key: ALL_CHECKINS_COMPLETED_EVENT,
              kind: 'checkin',
              payloadHash,
            },
            session,
          )
          await evaluateRules(completion, session, collector)
        }
      }
    }

    const view = await checkinView(userId, spotId, scene, session)
    view.nodeId = nodeId
    return createOperationReceipt(userId, operation, payloadHash, collector, view, session)
  })
}

export async function reportNamedEvent(
  userId: Types.ObjectId,
  raw: NamedEventInput,
): Promise<RewardReportResult> {
  const operation = operationId(raw.operationId)
  const spotId = objectId(raw.spotId, 'spotId')
  const sceneVersionId = objectId(raw.sceneVersionId, 'sceneVersionId')
  const eventName = normalizeRewardEventName(requiredText(raw.eventName, 'eventName'))
  const payloadHash = hash(stableStringify({ kind: 'named', spotId, sceneVersionId, eventName }))
  if (eventName === ALL_CHECKINS_COMPLETED_EVENT) {
    throw new RewardError(400, 'invalid_event', '该系统事件不能由客户端上报')
  }

  return inTransaction(async (session) => {
    const previous = await existingOperation(userId, operation, payloadHash, session)
    if (previous) return previous
    const { spot, scene } = await loadPublishedScene(spotId, sceneVersionId, session)
    const declared = (scene.namedEvents as Array<{ name: string; key: string }>).find(
      (entry) => normalizeRewardEventName(entry.name) === eventName,
    )
    if (!declared) {
      throw new RewardError(400, 'invalid_event', '当前场景版本未声明该事件')
    }
    const acceptedAt = new Date()
    const collector: AwardCollector = { awarded: [], failed: [] }
    const context = await createRewardEvent(
      {
        operationId: operation,
        userId,
        spotId,
        sceneVersionId,
        organizationId: spot.organizationId,
        acceptedAt,
        key: declared.key,
        kind: 'named',
        payloadHash,
      },
      session,
    )
    await evaluateRules(context, session, collector)
    return createOperationReceipt(userId, operation, payloadHash, collector, undefined, session)
  })
}

export type WalletCouponView = {
  id: string
  title: string
  description: string
  conditions: string
  iconUrl: string | null
  status: 'not-started' | 'unused' | 'expired' | 'redeemed' | 'revoked'
  grantedAt: string
  expiresAt: string
  redeemedAt: string | null
  revokedAt: string | null
  revokeReason: string | null
  storeIds: string[]
}

function walletView(row: any, now = Date.now()): WalletCouponView {
  const validFrom = row.snapshot?.validFrom instanceof Date ? row.snapshot.validFrom.getTime() : 0
  const status =
    row.status === 'unused' && validFrom > now
      ? 'not-started'
      : row.status === 'unused' && row.expiresAt.getTime() <= now
        ? 'expired'
        : row.status
  return {
    id: String(row._id),
    title: row.snapshot.title,
    description: row.snapshot.description,
    conditions: row.snapshot.conditions ?? '',
    iconUrl: row.snapshot.iconUrl ?? null,
    status,
    grantedAt: row.grantedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    redeemedAt: row.redeemedAt?.toISOString?.() ?? null,
    revokedAt: row.revokedAt?.toISOString?.() ?? null,
    revokeReason: row.revokeReason ?? null,
    storeIds: (row.snapshot.storeIds ?? []).map(String),
  }
}

export async function listWallet(userId: Types.ObjectId, status?: string): Promise<WalletCouponView[]> {
  const rows = await RewardOwnedCouponModel.find({ userId }).sort({ grantedAt: -1 }).lean()
  const views = rows.map((row) => walletView(row))
  return status ? views.filter((item) => item.status === status) : views
}

export async function getWalletCoupon(userId: Types.ObjectId, couponId: string): Promise<WalletCouponView> {
  const row = await RewardOwnedCouponModel.findOne({
    _id: objectId(couponId, 'couponId'),
    userId,
  }).lean()
  if (!row) throw new RewardError(404, 'coupon_not_found', '卡券不存在')
  return walletView(row)
}

export type CodePresentation = {
  sessionId: string
  token: string
  scanUrl: string
  expiresAt: string
  status: WalletCouponView['status']
}

function scanBaseUrl(): string {
  return (process.env.REWARD_SCAN_BRIDGE_URL || 'http://localhost:8092/#/pages/rewards/scan-bridge').replace(/\/+$/, '')
}

export async function presentCouponCode(
  userId: Types.ObjectId,
  couponId: string,
  previousSessionId?: string,
): Promise<CodePresentation> {
  const ownedId = objectId(couponId, 'couponId')
  return inTransaction(async (session) => {
    const coupon = await RewardOwnedCouponModel.findOne({ _id: ownedId, userId }).session(session).lean()
    if (!coupon) throw new RewardError(404, 'coupon_not_found', '卡券不存在')
    const status = walletView(coupon).status
    if (status !== 'unused') {
      await RewardCodeSessionModel.updateMany(
        { ownedCouponId: coupon._id, userId, closedAt: null },
        { closedAt: new Date() },
        { session },
      )
      return { sessionId: '', token: '', scanUrl: '', expiresAt: coupon.expiresAt.toISOString(), status }
    }
    const now = new Date()
    const token = randomToken()
    const tokenHash = hash(token)
    const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS)
    await RewardCodeSessionModel.updateMany(
      {
        ownedCouponId: coupon._id,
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
      ? await RewardCodeSessionModel.findOne({ _id: previousSessionId, userId, ownedCouponId: ownedId, closedAt: null }).session(session)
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
    if (display) {
      display.currentTokenHash = tokenHash
      display.currentSequence += 1
      display.expiresAt = expiresAt
      await display.save({ session })
    } else {
      const created = await RewardCodeSessionModel.create(
        [{ userId, ownedCouponId: ownedId, currentTokenHash: tokenHash, currentSequence: 1, expiresAt }],
        { session },
      )
      display = created[0] ?? null
    }
    if (!display) throw new RewardError(500, 'code_session_failed', '无法生成券码')
    return {
      sessionId: String(display._id),
      token,
      scanUrl: `${scanBaseUrl()}?code=${encodeURIComponent(token)}`,
      expiresAt: expiresAt.toISOString(),
      status,
    }
  })
}

export async function closeCodeSession(userId: Types.ObjectId, couponId: string): Promise<void> {
  await RewardCodeSessionModel.updateMany(
    { userId, ownedCouponId: objectId(couponId, 'couponId'), closedAt: null },
    { closedAt: new Date() },
  )
}

async function createScanProof(token: string): Promise<{ code: string; expiresAt: Date }> {
  if (!TOKEN_PATTERN.test(token)) throw new RewardError(400, 'invalid_code', '券码无效')
  const now = new Date()
  const display = await RewardCodeSessionModel.findOne({
    currentTokenHash: hash(token),
    closedAt: null,
    expiresAt: { $gt: new Date(now.getTime() - 2_000) },
  }).lean()
  if (!display) throw new RewardError(400, 'code_expired', '券码已更新，请重新扫描')
  const code = randomToken(18)
  const expiresAt = new Date(now.getTime() + SCAN_PROOF_LIFETIME_MS)
  await RewardScanProofModel.create({
    code,
    tokenHash: hash(token),
    ownedCouponId: display.ownedCouponId,
    userId: display.userId,
    expiresAt,
  })
  return { code, expiresAt }
}

export async function exchangeScanToken(userId: Types.ObjectId, token: string) {
  const staff = await requireActiveStaff(userId)
  const proof = await createScanProof(token)
  return {
    staff,
    proofCode: proof.code,
    expiresAt: proof.expiresAt.toISOString(),
  }
}

async function requireActiveStaff(userId: Types.ObjectId) {
  const staff = await RewardStaffModel.findOne({ boundUserId: userId, status: 'active' }).lean()
  if (!staff) throw new RewardError(403, 'staff_required', '仅授权员工可以核销卡券')
  const assignments = await RewardStaffAssignmentModel.find({ staffId: staff._id, active: true }).lean()
  if (!assignments.length) throw new RewardError(403, 'staff_required', '没有有效的门店授权')
  return { id: staff._id, name: staff.name, assignments }
}

export async function getStaffContext(userId: Types.ObjectId) {
  try {
    const staff = await requireActiveStaff(userId)
    const storeIds = [...new Set(staff.assignments.flatMap((entry) => entry.storeIds.map(String)))]
    const stores = await RewardStoreModel.find({ _id: { $in: storeIds }, active: true }).lean()
    return {
      eligible: true,
      staffId: String(staff.id),
      name: staff.name,
      stores: stores.map((store) => ({ id: String(store._id), organizationId: String(store.organizationId), name: store.name })),
    }
  } catch (error) {
    if (error instanceof RewardError && error.status === 403) return { eligible: false, stores: [] }
    throw error
  }
}

export async function getActiveRewardContext(spotIdValue: string) {
  const spotId = objectId(spotIdValue, 'spotId')
  const spot = await RewardSpotModel.findOne({ _id: spotId }).lean()
  if (!spot || !spot.activeSceneVersionId) return null
  const scene = await RewardScenePublicationModel.findOne({
    _id: spot.activeSceneVersionId,
    spotId,
    status: 'active',
  }).lean()
  if (!scene) return null
  return {
    spotId: String(spot._id),
    sceneVersionId: String(scene._id),
    version: scene.version,
    checkinPointIds: scene.checkinPointIds,
    namedEvents: scene.namedEvents.map((entry: any) => ({ key: entry.key, name: entry.name })),
  }
}

export type RedemptionPreview = {
  proofCode: string
  expiresAt: string
  coupon: Pick<WalletCouponView, 'id' | 'title' | 'description' | 'conditions' | 'expiresAt'>
  allowedStores: Array<{ id: string; name: string }>
}

export async function resolveScanProof(userId: Types.ObjectId, proofCode: string): Promise<RedemptionPreview> {
  const staff = await requireActiveStaff(userId)
  const proof = await RewardScanProofModel.findOne({
    code: requiredText(proofCode, 'proofCode', 128),
    expiresAt: { $gt: new Date() },
  }).lean()
  if (!proof) throw new RewardError(400, 'scan_expired', '扫码凭证已过期，请重新扫码')
  const coupon = await RewardOwnedCouponModel.findById(proof.ownedCouponId).lean()
  if (!coupon) throw new RewardError(404, 'coupon_not_found', '卡券不存在')
  const status = walletView(coupon).status
  if (status !== 'unused') throw new RewardError(409, `coupon_${status}`, '该卡券当前不可核销')
  const authorizedStores = new Set(staff.assignments.flatMap((entry) => entry.storeIds.map(String)))
  const allowedIds = (coupon.snapshot?.storeIds ?? []).map(String).filter((storeId: string) => authorizedStores.has(storeId))
  const stores = await RewardStoreModel.find({ _id: { $in: allowedIds }, active: true }).lean()
  if (!stores.length) throw new RewardError(403, 'store_not_eligible', '你的门店无权核销这张券')
  return {
    proofCode,
    expiresAt: proof.expiresAt.toISOString(),
    coupon: {
      id: String(coupon._id),
      title: coupon.snapshot?.title ?? '卡券',
      description: coupon.snapshot?.description ?? '',
      conditions: coupon.snapshot?.conditions ?? '',
      expiresAt: coupon.expiresAt.toISOString(),
    },
    allowedStores: stores.map((store) => ({ id: String(store._id), name: store.name })),
  }
}

export type RedemptionResult = {
  operationId: string
  redeemed: boolean
  alreadyRedeemed?: boolean
  couponId: string
  redeemedAt: string
  storeName: string
}

export async function redeemCoupon(
  userId: Types.ObjectId,
  raw: { operationId: string; proofCode: string; storeId: string },
): Promise<RedemptionResult> {
  const operation = operationId(raw.operationId)
  const proofCode = requiredText(raw.proofCode, 'proofCode', 128)
  const storeId = objectId(raw.storeId, 'storeId')
  const currentStaff = await requireActiveStaff(userId)
  return inTransaction(async (session) => {
    const previous = await RewardRedemptionModel.findOne({ operationId: operation, staffId: currentStaff.id })
      .session(session)
      .lean()
    const store = await RewardStoreModel.findOne({ _id: storeId, active: true }).session(session).lean()
    if (!store) throw new RewardError(400, 'store_unavailable', '门店当前不可核销')
    if (previous) {
      if (String(previous.storeId) !== String(storeId)) {
        throw new RewardError(409, 'operation_conflict', '同一操作 ID 不能提交不同内容')
      }
      return {
        operationId: operation,
        redeemed: true,
        couponId: String(previous.ownedCouponId),
        redeemedAt: previous.redeemedAt.toISOString(),
        storeName: store.name,
      }
    }
    const proof = await RewardScanProofModel.findOne({
      code: proofCode,
      expiresAt: { $gt: new Date() },
    })
      .session(session)
      .lean()
    if (!proof) throw new RewardError(400, 'scan_expired', '扫码凭证已过期，请重新扫码')
    // An assignment and store are re-read inside the transaction so revoking a
    // worker takes effect immediately, including on an already open page.
    const assignment = await RewardStaffAssignmentModel.findOne({
      staffId: currentStaff.id,
      storeIds: storeId,
      active: true,
    })
      .session(session)
      .lean()
    const staff = await RewardStaffModel.findOne({ _id: currentStaff.id, status: 'active', boundUserId: userId })
      .session(session)
      .lean()
    if (!staff || !assignment || String(store.organizationId) !== String(assignment.organizationId)) {
      throw new RewardError(403, 'store_not_eligible', '你的门店无权核销这张券')
    }
    const now = new Date()
    const coupon = await RewardOwnedCouponModel.findOneAndUpdate(
      {
        _id: proof.ownedCouponId,
        status: 'unused',
        expiresAt: { $gt: now },
        $or: [{ 'snapshot.validFrom': { $exists: false } }, { 'snapshot.validFrom': { $lte: now } }],
        userId: { $ne: userId },
        'snapshot.storeIds': storeId,
        organizationId: store.organizationId,
      },
      { $set: { status: 'redeemed' } },
      { new: true, session },
    ).lean()
    if (!coupon) {
      const current = await RewardOwnedCouponModel.findById(proof.ownedCouponId).session(session).lean()
      if (current && String(current.userId) === String(userId)) {
        throw new RewardError(403, 'self_redemption', '员工不能核销自己的卡券')
      }
      if (current?.status === 'redeemed') {
        const existing = await RewardRedemptionModel.findOne({ ownedCouponId: current._id }).session(session).lean()
        throw new RewardError(409, 'coupon_redeemed', existing ? `该券已于 ${existing.redeemedAt.toISOString()} 核销` : '该券已核销')
      }
      if (current && walletView(current, now.getTime()).status === 'expired') {
        throw new RewardError(409, 'coupon_expired', '该券已过期')
      }
      throw new RewardError(409, 'coupon_unavailable', '该券当前不可核销')
    }
    await RewardRedemptionModel.create(
      [{
        operationId: operation,
        ownedCouponId: coupon._id,
        staffId: staff._id,
        storeId,
        organizationId: store.organizationId,
        redeemedAt: now,
      }],
      { session },
    )
    await RewardScanProofModel.updateMany(
      { ownedCouponId: coupon._id, usedAt: null },
      { usedAt: now },
      { session },
    )
    await RewardCodeSessionModel.updateMany(
      { ownedCouponId: coupon._id, closedAt: null },
      { closedAt: now },
      { session },
    )
    return {
      operationId: operation,
      redeemed: true,
      couponId: String(coupon._id),
      redeemedAt: now.toISOString(),
      storeName: store.name,
    }
  })
}

export async function revokeCoupon(adminId: Types.ObjectId, couponId: string, reason: string) {
  const text = requiredText(reason, '撤回原因', 200)
  return inTransaction(async (session) => {
    const now = new Date()
    const coupon = await RewardOwnedCouponModel.findOneAndUpdate(
      { _id: objectId(couponId, 'couponId'), status: 'unused', expiresAt: { $gt: now } },
      { $set: { status: 'revoked', revokedAt: now, revokedBy: adminId, revokeReason: text } },
      { new: true, session },
    ).lean()
    if (!coupon) throw new RewardError(409, 'coupon_unavailable', '只有尚未使用且未过期的卡券可以撤回')
    await RewardCodeSessionModel.updateMany(
      { ownedCouponId: coupon._id, closedAt: null },
      { closedAt: now },
      { session },
    )
    return walletView(coupon)
  })
}

/**
 * Re-evaluates every player who has progress in a newly activated check-in
 * set. Work is idempotent and committed player by player. The publication
 * pins its rules so a later administrative edit cannot change this batch.
 */
export async function settleSceneActivation(sceneVersionId: Types.ObjectId): Promise<void> {
  const scene = await RewardScenePublicationModel.findById(sceneVersionId).lean()
  if (!scene) return
  try {
    const progress = await RewardCheckinFactModel.aggregate<{ _id: Types.ObjectId; nodeIds: string[] }>([
      { $match: { spotId: scene.spotId } },
      { $group: { _id: '$userId', nodeIds: { $addToSet: '$nodeId' } } },
    ])
    const required = new Set(scene.checkinPointIds)
    if (!required.size) {
      await RewardScenePublicationModel.updateOne(
        { _id: scene._id },
        { $set: { settlementStatus: 'not-needed' } },
      )
      return
    }
    for (const candidate of progress) {
      if (![...required].every((nodeId) => candidate.nodeIds.includes(nodeId))) continue
      const userId = candidate._id
      const operation = `activation:${String(scene._id)}:${String(userId)}`
      await inTransaction(async (session) => {
        const completion = await RewardCompletionFactModel.findOne({ userId, spotId: scene.spotId })
          .session(session)
          .lean()
        if (completion) return
        await RewardCompletionFactModel.create(
          [{
            userId,
            spotId: scene.spotId,
            sceneVersionId: scene._id,
            completedAt: scene.activatedAt ?? new Date(),
          }],
          { session },
        )
        const eventRows = await RewardEventModel.create(
          [{
            operationId: operation,
            userId,
            spotId: scene.spotId,
            sceneVersionId: scene._id,
            key: ALL_CHECKINS_COMPLETED_EVENT,
            kind: 'checkin',
            acceptedAt: scene.activatedAt ?? new Date(),
            payloadHash: hash(operation),
          }],
          { session },
        )
        const context: EventContext = {
          eventId: eventRows[0]._id as Types.ObjectId,
          acceptedAt: scene.activatedAt ?? new Date(),
          organizationId: scene.organizationId,
          spotId: scene.spotId,
          sceneVersionId: scene._id,
          userId,
          key: ALL_CHECKINS_COMPLETED_EVENT,
        }
        const collector: AwardCollector = { awarded: [], failed: [] }
        const pinnedRules = await RewardRuleModel.find({ _id: { $in: scene.settlementRuleIds ?? [] } })
          .session(session)
          .lean()
        for (const rule of pinnedRules) {
          await recordAttempt(context, rule, session, collector)
        }
      })
    }
    await RewardScenePublicationModel.updateOne(
      { _id: scene._id },
      { $set: { settlementStatus: 'completed', settlementFailure: null } },
    )
  } catch (error) {
    await RewardScenePublicationModel.updateOne(
      { _id: scene._id },
      {
        $set: {
          settlementStatus: 'failed',
          settlementFailure: error instanceof Error ? error.message : String(error),
        },
      },
    )
    throw error
  }
}

export async function resumePendingRewardSettlements(): Promise<void> {
  const pending = await RewardScenePublicationModel.find({ settlementStatus: 'pending' }).select('_id').lean()
  for (const scene of pending) {
    setImmediate(() => {
      void settleSceneActivation(scene._id as Types.ObjectId).catch((error) => {
        console.error('[rewards] resumed scene settlement failed', error)
      })
    })
  }
}
