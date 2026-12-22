import type { Context } from 'koa'
import { createHash } from 'node:crypto'
import mongoose, { Types } from 'mongoose'
import {
  RewardCouponDefinitionModel,
  RewardGrantProgramModel,
  RewardOrganizationModel,
  RewardOwnedCouponModel,
  RewardRuleModel,
  RewardScenePublicationModel,
  RewardSpotModel,
  RewardStaffAssignmentModel,
  RewardStaffModel,
  RewardStoreModel,
} from '@/models/Reward'
import { createStaffInviteToken } from '@/controllers/miniprogram/rewardController'
import {
  RewardError,
  normalizeRewardEventName,
  revokeCoupon,
  settleSceneActivation,
} from '@/services/rewardService'
import { ALL_CHECKINS_COMPLETED_EVENT } from '@harmony/schema/rewardProtocol'

function text(value: unknown, label: string, max = 160): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new RewardError(400, 'invalid_input', `${label}无效`)
  }
  return value.trim()
}

function oid(value: unknown, label: string): Types.ObjectId {
  if (typeof value !== 'string' || !Types.ObjectId.isValid(value)) {
    throw new RewardError(400, 'invalid_input', `${label}无效`)
  }
  return new Types.ObjectId(value)
}

function optionalDate(value: unknown, label: string): Date {
  const date = new Date(String(value ?? ''))
  if (Number.isNaN(date.getTime())) throw new RewardError(400, 'invalid_input', `${label}无效`)
  return date
}

async function handle(ctx: Context, work: () => Promise<unknown>) {
  try {
    ctx.body = await work()
  } catch (error) {
    if (error instanceof RewardError) {
      ctx.status = error.status
      ctx.body = { code: error.status, message: error.message, data: { reason: error.code } }
      return
    }
    throw error
  }
}

function dto(row: any) {
  if (!row) return row
  const source = typeof row.toObject === 'function' ? row.toObject() : row
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source)) {
    const targetKey = key === '_id' ? 'id' : key
    if (value instanceof Types.ObjectId) result[targetKey] = String(value)
    else if (value instanceof Date) result[targetKey] = value.toISOString()
    else if (Array.isArray(value)) result[targetKey] = value.map((item) => (item instanceof Types.ObjectId ? String(item) : dto(item)))
    else if (value && typeof value === 'object') result[targetKey] = dto(value)
    else result[targetKey] = value
  }
  return result
}

async function rows(model: any, query: Record<string, unknown> = {}, sort: any = { createdAt: -1 }) {
  return (await model.find(query).sort(sort).lean()).map(dto)
}

export async function getRewardAdminBootstrap(ctx: Context) {
  await handle(ctx, async () => ({
    organizations: await rows(RewardOrganizationModel),
    spots: await rows(RewardSpotModel),
    stores: await rows(RewardStoreModel),
    couponDefinitions: await rows(RewardCouponDefinitionModel),
    programs: await rows(RewardGrantProgramModel),
    rules: await rows(RewardRuleModel),
    scenes: await rows(RewardScenePublicationModel),
    staff: await rows(RewardStaffModel),
    assignments: await rows(RewardStaffAssignmentModel),
  }))
}

export async function createRewardOrganization(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    return dto(await RewardOrganizationModel.create({
      name: text(body.name, '名称'),
      code: text(body.code, '编码', 48).toLowerCase(),
    }))
  })
}

export async function createRewardStore(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    const organizationId = oid(body.organizationId, '运营主体')
    if (!(await RewardOrganizationModel.exists({ _id: organizationId }))) throw new RewardError(404, 'not_found', '运营主体不存在')
    return dto(await RewardStoreModel.create({ organizationId, name: text(body.name, '门店名称') }))
  })
}

export async function createRewardSpot(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    const organizationId = oid(body.organizationId, '运营主体')
    const poolProgramIds = Array.isArray(body.poolProgramIds) ? body.poolProgramIds.map((entry: unknown) => oid(entry, '券池')) : []
    return dto(await RewardSpotModel.create({ organizationId, name: text(body.name, '景点名称'), poolProgramIds }))
  })
}

export async function setRewardSpotPool(ctx: Context) {
  await handle(ctx, async () => {
    const id = oid((ctx.params as any).id, '景点')
    const ids = Array.isArray(ctx.request.body?.programIds)
      ? ctx.request.body.programIds.map((entry: unknown) => oid(entry, '券'))
      : []
    const spot = await RewardSpotModel.findByIdAndUpdate(id, { $set: { poolProgramIds: ids } }, { new: true }).lean()
    if (!spot) throw new RewardError(404, 'not_found', '景点不存在')
    return dto(spot)
  })
}

export async function createRewardCouponDefinitionVersion(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    let organizationId: Types.ObjectId
    let familyId: Types.ObjectId
    let version = 1
    if (body.familyId) {
      familyId = oid(body.familyId, '券种')
      const latest = await RewardCouponDefinitionModel.findOne({ familyId }).sort({ version: -1 }).lean()
      if (!latest) throw new RewardError(404, 'not_found', '券种不存在')
      organizationId = latest.organizationId
      version = latest.version + 1
    } else {
      organizationId = oid(body.organizationId, '运营主体')
      familyId = new Types.ObjectId()
    }
    return dto(await RewardCouponDefinitionModel.create({
      organizationId,
      familyId,
      version,
      title: text(body.title, '券名称', 80),
      description: text(body.description, '说明', 1000),
      conditions: typeof body.conditions === 'string' ? body.conditions.trim() : '',
      iconUrl: typeof body.iconUrl === 'string' && body.iconUrl.trim() ? body.iconUrl.trim() : null,
    }))
  })
}

export async function createRewardProgram(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    const definition = await RewardCouponDefinitionModel.findById(oid(body.couponDefinitionId, '券定义')).lean()
    if (!definition) throw new RewardError(404, 'not_found', '券定义不存在')
    const stockLimit = Number(body.stockLimit)
    const perUserLimit = Number(body.perUserLimit)
    if (!Number.isInteger(stockLimit) || stockLimit < 1 || !Number.isInteger(perUserLimit) || perUserLimit < 1) {
      throw new RewardError(400, 'invalid_input', '库存和个人上限必须是正整数')
    }
    const storeIds = Array.isArray(body.storeIds) ? body.storeIds.map((entry: unknown) => oid(entry, '门店')) : []
    if (!storeIds.length) throw new RewardError(400, 'invalid_input', '至少选择一个适用门店')
    const stores = await RewardStoreModel.countDocuments({
      _id: { $in: storeIds },
      organizationId: definition.organizationId,
      active: true,
    })
    if (stores !== new Set(storeIds.map(String)).size) throw new RewardError(400, 'invalid_input', '适用门店无效')
    const validity = body.validity as any
    const normalizedValidity = validity?.kind === 'fixed'
      ? {
          kind: 'fixed' as const,
          startsAt: optionalDate(validity.startsAt, '开始时间'),
          endsAt: optionalDate(validity.endsAt, '结束时间'),
        }
      : validity?.kind === 'relative'
        ? { kind: 'relative' as const, days: Number(validity.days) }
        : null
    if (!normalizedValidity || (normalizedValidity.kind === 'fixed' && normalizedValidity.endsAt <= normalizedValidity.startsAt)
      || (normalizedValidity.kind === 'relative' && (!Number.isFinite(normalizedValidity.days) || normalizedValidity.days <= 0))) {
      throw new RewardError(400, 'invalid_input', '有效期无效')
    }
    return dto(await RewardGrantProgramModel.create({
      organizationId: definition.organizationId,
      couponDefinitionId: definition._id,
      name: text(body.name, '方案名称'),
      stockLimit,
      perUserLimit,
      storeIds,
      validity: normalizedValidity,
      status: 'draft',
    }))
  })
}

export async function setRewardProgramStatus(ctx: Context) {
  await handle(ctx, async () => {
    const status = String(ctx.request.body?.status)
    if (!['draft', 'active', 'paused'].includes(status)) throw new RewardError(400, 'invalid_input', '状态无效')
    const program = await RewardGrantProgramModel.findByIdAndUpdate(
      oid((ctx.params as any).id, '发放方案'),
      { $set: { status } },
      { new: true },
    ).lean()
    if (!program) throw new RewardError(404, 'not_found', '发放方案不存在')
    return dto(program)
  })
}

export async function createRewardRule(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    const spot = await RewardSpotModel.findById(oid(body.spotId, '景点')).lean()
    const program = await RewardGrantProgramModel.findById(oid(body.programId, '发放方案')).lean()
    if (!spot || !program || String(spot.organizationId) !== String(program.organizationId)) {
      throw new RewardError(400, 'invalid_input', '景点与发放方案不属于同一运营主体')
    }
    const scene = await RewardScenePublicationModel.findOne({ _id: oid(body.sceneVersionId, '场景版本'), spotId: spot._id, status: 'active' }).lean()
    if (!scene) throw new RewardError(400, 'invalid_input', '场景版本不是该景点的当前版本')
    const eventKey = text(body.eventKey, '事件', 128)
    let eventName: string
    if (eventKey === ALL_CHECKINS_COMPLETED_EVENT) {
      eventName = '完成全部打卡'
    } else {
      const declared = scene.namedEvents.find((entry: any) => entry.key === eventKey)
      if (!declared) throw new RewardError(400, 'invalid_input', '当前场景版本没有该事件')
      eventName = declared.name
    }
    const latest = await RewardRuleModel.findOne({ spotId: spot._id, eventKey, programId: program._id }).sort({ version: -1 }).lean()
    const startsAt = optionalDate(body.startsAt, '开始时间')
    const endsAt = optionalDate(body.endsAt, '结束时间')
    if (endsAt <= startsAt) throw new RewardError(400, 'invalid_input', '规则结束时间必须晚于开始时间')
    const quantity = Number(body.quantity ?? 1)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new RewardError(400, 'invalid_input', '发放数量无效')
    return dto(await RewardRuleModel.create({
      organizationId: spot.organizationId,
      spotId: spot._id,
      sceneVersionId: scene._id,
      eventKey,
      eventName,
      programId: program._id,
      quantity,
      startsAt,
      endsAt,
      version: (latest?.version ?? 0) + 1,
      status: 'draft',
    }))
  })
}

export async function setRewardRuleStatus(ctx: Context) {
  await handle(ctx, async () => {
    const status = String(ctx.request.body?.status)
    if (!['draft', 'active', 'paused', 'ended'].includes(status)) throw new RewardError(400, 'invalid_input', '状态无效')
    const rule = await RewardRuleModel.findById(oid((ctx.params as any).id, '规则')).lean()
    if (!rule) throw new RewardError(404, 'not_found', '规则不存在')
    if (status === 'active') {
      await RewardRuleModel.updateMany(
        { spotId: rule.spotId, eventKey: rule.eventKey, programId: rule.programId, status: 'active', _id: { $ne: rule._id } },
        { $set: { status: 'paused' } },
      )
    }
    const updated = await RewardRuleModel.findByIdAndUpdate(rule._id, { $set: { status } }, { new: true }).lean()
    return dto(updated)
  })
}

export async function publishRewardScene(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    const spot = await RewardSpotModel.findById(oid(body.spotId, '景点')).lean()
    if (!spot) throw new RewardError(404, 'not_found', '景点不存在')
    const checkinPointIds = Array.isArray(body.checkinPointIds)
      ? [...new Set(body.checkinPointIds.map((entry: unknown) => text(entry, '打卡点', 160)))]
      : []
    const rawNamed = Array.isArray(body.namedEvents) ? body.namedEvents : []
    const seen = new Set<string>()
    const namedEvents = rawNamed.map((entry: any, index: number) => {
      const name = normalizeRewardEventName(text(entry?.name, `事件 ${index + 1}`, 80))
      const key = name.toLocaleLowerCase()
      if (name === ALL_CHECKINS_COMPLETED_EVENT || seen.has(key)) {
        throw new RewardError(400, 'invalid_input', '事件名称重复或使用了保留名称')
      }
      seen.add(key)
      return { key: text(entry?.key ?? key, '事件标识', 128), name }
    })
    const activatedAt = new Date()
    const activeRuleIds = (await RewardRuleModel.find({
      spotId: spot._id,
      eventKey: ALL_CHECKINS_COMPLETED_EVENT,
      status: 'active',
      startsAt: { $lte: activatedAt },
      endsAt: { $gt: activatedAt },
    }).lean()).map((entry) => entry._id)
    let publication!: any
    const session = await mongoose.startSession()
    try {
      await session.withTransaction(async () => {
        const latest = await RewardScenePublicationModel.findOne({ spotId: spot._id }).sort({ version: -1 }).session(session).lean()
        await RewardScenePublicationModel.updateMany(
          { spotId: spot._id, status: 'active' },
          { $set: { status: 'superseded' } },
          { session },
        )
        publication = (await RewardScenePublicationModel.create(
          [{
            organizationId: spot.organizationId,
            spotId: spot._id,
            version: (latest?.version ?? 0) + 1,
            checkinPointIds,
            namedEvents,
            status: 'active',
            activatedAt,
            settlementRuleIds: activeRuleIds,
            settlementStatus: checkinPointIds.length ? 'pending' : 'not-needed',
          }],
          { session },
        ))[0]
        await RewardSpotModel.updateOne(
          { _id: spot._id },
          { $set: { activeSceneVersionId: publication._id } },
          { session },
        )
      })
    } finally {
      await session.endSession()
    }
    if (checkinPointIds.length) {
      setImmediate(() => {
        void settleSceneActivation(publication._id as Types.ObjectId).catch((error) => {
          console.error('[rewards] scene activation settlement failed', error)
        })
      })
    }
    return dto(publication)
  })
}

export async function retryRewardSceneSettlement(ctx: Context) {
  await handle(ctx, async () => {
    const scene = await RewardScenePublicationModel.findOneAndUpdate(
      {
        _id: oid((ctx.params as any).id, '场景版本'),
        status: 'active',
        settlementStatus: { $in: ['failed', 'pending'] },
      },
      { $set: { settlementStatus: 'pending', settlementFailure: null } },
      { new: true },
    )
    if (!scene) throw new RewardError(409, 'not_retryable', '该版本当前不需要重试结算')
    setImmediate(() => void settleSceneActivation(scene._id as Types.ObjectId))
    return dto(scene)
  })
}

export async function createRewardStaff(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    const token = createStaffInviteToken()
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    const staff = await RewardStaffModel.create({
      name: text(body.name, '员工姓名'),
      status: 'invited',
      inviteTokenHash: createHash('sha256').update(token).digest('hex'),
      inviteExpiresAt: expiresAt,
    })
    return {
      ...dto(staff),
      inviteToken: token,
      inviteExpiresAt: expiresAt.toISOString(),
      notice: '邀请令牌只显示一次，请在 tour 的商家绑定页使用。',
    }
  })
}

export async function setRewardStaffAssignment(ctx: Context) {
  await handle(ctx, async () => {
    const staffId = oid((ctx.params as any).id, '员工')
    if (!(await RewardStaffModel.exists({ _id: staffId }))) throw new RewardError(404, 'not_found', '员工不存在')
    const organizationId = oid(ctx.request.body?.organizationId, '运营主体')
    const storeIds = Array.isArray(ctx.request.body?.storeIds)
      ? ctx.request.body.storeIds.map((entry: unknown) => oid(entry, '门店'))
      : []
    const validStores = await RewardStoreModel.countDocuments({
      _id: { $in: storeIds },
      organizationId,
      active: true,
    })
    if (!storeIds.length || validStores !== new Set(storeIds.map(String)).size) {
      throw new RewardError(400, 'invalid_input', '门店授权无效')
    }
    const assignment = await RewardStaffAssignmentModel.findOneAndUpdate(
      { staffId, organizationId },
      { $set: { storeIds, active: true } },
      { new: true, upsert: true },
    ).lean()
    return dto(assignment)
  })
}

export async function setRewardStaffStatus(ctx: Context) {
  await handle(ctx, async () => {
    const status = String(ctx.request.body?.status)
    if (!['active', 'disabled'].includes(status)) throw new RewardError(400, 'invalid_input', '状态无效')
    const staff = await RewardStaffModel.findByIdAndUpdate(
      oid((ctx.params as any).id, '员工'),
      { $set: { status } },
      { new: true },
    ).lean()
    if (!staff) throw new RewardError(404, 'not_found', '员工不存在')
    return dto(staff)
  })
}

export async function listRewardOwnedCoupons(ctx: Context) {
  await handle(ctx, async () => {
    const query: Record<string, unknown> = {}
    if (typeof ctx.query.programId === 'string') query.programId = oid(ctx.query.programId, '方案')
    return (await Promise.all((await RewardOwnedCouponModel.find(query).sort({ grantedAt: -1 }).limit(500).lean())
      .map(async (row) => {
        const redemption = row.status === 'redeemed'
          ? await import('@/models/Reward').then(({ RewardRedemptionModel }) => RewardRedemptionModel.findOne({ ownedCouponId: row._id }).lean())
          : null
        return { ...dto(row), redeemedAt: redemption?.redeemedAt ?? null, redeemedStoreId: redemption?.storeId ?? null }
      })))
  })
}

export async function revokeRewardOwnedCoupon(ctx: Context) {
  await handle(ctx, async () => {
    const adminId = Types.ObjectId.isValid(String(ctx.state.adminAuthUser?.id ?? ''))
      ? new Types.ObjectId(String(ctx.state.adminAuthUser?.id))
      : new Types.ObjectId()
    return revokeCoupon(adminId, (ctx.params as any).id, String(ctx.request.body?.reason ?? ''))
  })
}
