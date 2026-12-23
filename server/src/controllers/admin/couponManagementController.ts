import type { Context } from 'koa'
import { Types } from 'mongoose'
import { CouponModel } from '@/models/Coupon'
import { CouponTypeModel } from '@/models/CouponType'
import { SceneSpotModel } from '@/models/SceneSpot'
import { SpotCouponConfigModel, SpotCouponRedemptionModel } from '@/models/SpotCoupon'
import { UserCouponModel } from '@/models/UserCoupon'
import {
  SpotCouponError,
  catalogEventViews,
  readPublishedRewardCatalog,
} from '@/services/spotCouponService'
import { SceneModel } from '@/models/Scene'
import { ensureBuiltinCouponTypes } from '@/controllers/admin/couponTypeController'
import { currentSpotCouponEventBindings } from '@/utils/spotCouponConfig'
import {
  couponAvailableAtSpot,
  normalizeCouponSpotId,
} from '@/utils/couponScope'

function oid(value: unknown, label: string): Types.ObjectId {
  if (typeof value !== 'string' || !Types.ObjectId.isValid(value)) {
    throw new SpotCouponError(400, 'invalid_input', `${label}无效`)
  }
  return new Types.ObjectId(value)
}

function text(value: unknown, label: string, max = 500): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new SpotCouponError(400, 'invalid_input', `${label}无效`)
  }
  return value.trim()
}

function date(value: unknown, label: string): Date {
  const parsed = new Date(String(value ?? ''))
  if (Number.isNaN(parsed.getTime())) throw new SpotCouponError(400, 'invalid_input', `${label}无效`)
  return parsed
}

function dto(value: any): any {
  if (!value) return value
  const source = typeof value.toObject === 'function' ? value.toObject() : value
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source)) {
    const target = key === '_id' ? 'id' : key
    if (item instanceof Types.ObjectId) result[target] = String(item)
    else if (item instanceof Date) result[target] = item.toISOString()
    else if (Array.isArray(item)) result[target] = item.map(dto)
    else if (item && typeof item === 'object') result[target] = dto(item)
    else result[target] = item
  }
  return result
}

type CouponScopeLock = {
  scopeLocked: boolean
  scopeLockedReason: 'issued' | 'referenced' | null
}

function managedCouponView(row: any, lock?: CouponScopeLock) {
  const populatedType = row.typeId && !(row.typeId instanceof Types.ObjectId) ? row.typeId : null
  const populatedSpot = row.spotId && !(row.spotId instanceof Types.ObjectId) ? row.spotId : null
  const rawTypeId = populatedType?._id ?? row.typeId
  const rawSpotId = populatedSpot?._id ?? row.spotId ?? null
  return {
    ...dto({ ...row, typeId: rawTypeId, spotId: rawSpotId }),
    ...(populatedType ? { type: dto(populatedType) } : {}),
    spotId: rawSpotId ? String(rawSpotId) : null,
    spotName: populatedSpot?.title ?? null,
    ...(lock ?? { scopeLocked: false, scopeLockedReason: null }),
  }
}

async function loadCouponScopeLocks(rows: any[]): Promise<Map<string, CouponScopeLock>> {
  const ids = rows.map((row) => new Types.ObjectId(String(row._id)))
  const locks = new Map<string, CouponScopeLock>()
  if (!ids.length) return locks
  const [issuedIds, referencedConfigs] = await Promise.all([
    UserCouponModel.distinct('couponId', { couponId: { $in: ids } }),
    SpotCouponConfigModel.find({
      $or: [
        { directCouponIds: { $in: ids } },
        { 'eventBindings.couponIds': { $in: ids } },
      ],
    }).select({ directCouponIds: 1, eventBindings: 1 }).lean(),
  ])
  const issued = new Set(issuedIds.map(String))
  const referenced = new Set<string>()
  for (const config of referencedConfigs) {
    for (const couponId of config.directCouponIds ?? []) referenced.add(String(couponId))
    for (const binding of config.eventBindings ?? []) {
      for (const couponId of binding.couponIds ?? []) referenced.add(String(couponId))
    }
  }
  for (const row of rows) {
    const id = String(row._id)
    const hasIssuedCoupon = Number(row.grantedCount) > 0 || issued.has(id)
    locks.set(id, {
      scopeLocked: hasIssuedCoupon || referenced.has(id),
      scopeLockedReason: hasIssuedCoupon ? 'issued' : referenced.has(id) ? 'referenced' : null,
    })
  }
  return locks
}

async function handle(ctx: Context, work: () => Promise<unknown>) {
  try {
    ctx.body = await work()
  } catch (error) {
    if (error instanceof SpotCouponError) {
      ctx.status = error.status
      ctx.body = { code: error.status, message: error.message, data: { reason: error.code } }
      return
    }
    const candidate = error as { code?: number; message?: string }
    if (candidate?.code === 11000) {
      ctx.status = 409
      ctx.body = { code: 409, message: '名称或编码已存在', data: { reason: 'duplicate' } }
      return
    }
    throw error
  }
}

function couponPayload(body: any, creating: boolean) {
  const payload: Record<string, unknown> = {}
  if (creating || body.typeId !== undefined) payload.typeId = oid(body.typeId, '卡券类型')
  if (creating || body.title !== undefined) payload.title = text(body.title, '卡券名称', 120)
  if (creating || body.description !== undefined) payload.description = text(body.description, '卡券说明', 2000)
  if (creating || body.validUntil !== undefined) payload.validUntil = date(body.validUntil, '有效期')
  if (creating || body.stockLimit !== undefined) {
    const stock = Number(body.stockLimit)
    if (!Number.isInteger(stock) || stock < 1) throw new SpotCouponError(400, 'invalid_input', '库存必须是正整数')
    payload.stockLimit = stock
  }
  if (body.isVisible !== undefined) payload.isVisible = Boolean(body.isVisible)
  if (creating || body.spotId !== undefined) {
    payload.spotId = body.spotId === undefined || body.spotId === null || body.spotId === ''
      ? null
      : oid(body.spotId, '景点')
  }
  if (body.productId !== undefined) payload.productId = body.productId ? oid(body.productId, '商品') : null
  if (body.usageRules !== undefined) payload.usageRules = body.usageRules ?? null
  if (body.metadata !== undefined) payload.metadata = body.metadata ?? null
  return payload
}

async function ensureCouponSpotExists(spotId: unknown) {
  if (spotId && !await SceneSpotModel.exists({ _id: spotId })) {
    throw new SpotCouponError(400, 'invalid_input', '关联景点不存在')
  }
}

export async function listCouponTypes(ctx: Context) {
  await handle(ctx, async () => {
    await ensureBuiltinCouponTypes()
    return (await CouponTypeModel.find().sort({ sort: 1, createdAt: -1 }).lean()).map(dto)
  })
}

export async function createCouponType(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    return dto(await CouponTypeModel.create({
      name: text(body.name, '类型名称', 80),
      code: text(body.code, '类型编码', 48).toLowerCase(),
      iconUrl: typeof body.iconUrl === 'string' ? body.iconUrl.trim() : '',
      sort: Number.isFinite(Number(body.sort)) ? Number(body.sort) : 0,
      enabled: body.enabled !== false,
    }))
  })
}

export async function updateCouponType(ctx: Context) {
  await handle(ctx, async () => {
    const body = ctx.request.body as any
    const update: Record<string, unknown> = {}
    if (body.name !== undefined) update.name = text(body.name, '类型名称', 80)
    if (body.code !== undefined) update.code = text(body.code, '类型编码', 48).toLowerCase()
    if (body.iconUrl !== undefined) update.iconUrl = typeof body.iconUrl === 'string' ? body.iconUrl.trim() : ''
    if (body.sort !== undefined) update.sort = Number(body.sort) || 0
    if (body.enabled !== undefined) update.enabled = Boolean(body.enabled)
    const row = await CouponTypeModel.findByIdAndUpdate(oid((ctx.params as any).id, '类型'), update, { new: true }).lean()
    if (!row) throw new SpotCouponError(404, 'not_found', '卡券类型不存在')
    return dto(row)
  })
}

export async function deleteCouponType(ctx: Context) {
  await handle(ctx, async () => {
    const id = oid((ctx.params as any).id, '类型')
    if (await CouponModel.exists({ typeId: id, deletedAt: null })) {
      throw new SpotCouponError(409, 'type_in_use', '仍有卡券使用该类型，不能删除')
    }
    const row = await CouponTypeModel.findByIdAndDelete(id).lean()
    if (!row) throw new SpotCouponError(404, 'not_found', '卡券类型不存在')
    return { deleted: true }
  })
}

export async function listManagedCoupons(ctx: Context) {
  await handle(ctx, async () => {
    const query = ctx.query as Record<string, string>
    const filter: Record<string, unknown> = {}
    if (query.includeDeleted !== 'true') filter.deletedAt = null
    if (query.scope === 'public') filter.spotId = null
    else if (query.scope === 'spot') filter.spotId = { $exists: true, $ne: null }
    if (query.spotId) filter.spotId = oid(query.spotId, '景点')
    if (query.keyword?.trim()) {
      const escaped = query.keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      filter.$or = [{ title: new RegExp(escaped, 'i') }, { description: new RegExp(escaped, 'i') }]
    }
    const rows = await CouponModel.find(filter)
      .populate('typeId')
      .populate('spotId')
      .sort({ createdAt: -1 })
      .lean()
    const locks = await loadCouponScopeLocks(rows)
    return rows.map((row) => managedCouponView(row, locks.get(String(row._id))))
  })
}

export async function listCouponOptions(ctx: Context) {
  await handle(ctx, async () => {
    const query = ctx.query as Record<string, string>
    const spotId = oid(query.spotId, '景点')
    const spot = await SceneSpotModel.findById(spotId).select({ title: 1 }).lean()
    if (!spot) throw new SpotCouponError(404, 'spot_not_found', '景点不存在')
    const conditions: Record<string, unknown>[] = [{ spotId: { $in: [null, spotId] } }]
    const keyword = query.keyword?.trim()
    if (keyword) {
      const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      conditions.push({
        $or: [{ title: new RegExp(escaped, 'i') }, { description: new RegExp(escaped, 'i') }],
      })
    }
    const filter: Record<string, unknown> = { $and: conditions }
    if (query.typeId) filter.typeId = oid(query.typeId, '卡券类型')
    const selectedIds = typeof query.ids === 'string'
      ? [...new Set(query.ids.split(',').map((id) => id.trim()).filter(Boolean))]
      : []
    if (selectedIds.length) filter._id = { $in: selectedIds.map((id) => oid(id, '卡券')) }

    const page = Math.max(1, Math.floor(Number(query.page) || 1))
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(query.pageSize) || 20)))
    const [rows, total] = await Promise.all([
      CouponModel.find(filter)
        .populate('typeId')
        .sort({ createdAt: -1 })
        .skip(selectedIds.length ? 0 : (page - 1) * pageSize)
        .limit(selectedIds.length ? selectedIds.length : pageSize)
        .lean(),
      CouponModel.countDocuments(filter),
    ])
    const now = Date.now()
    const items = rows.map((row) => {
      const remaining = Math.max(0, row.stockLimit - row.grantedCount)
      const expired = new Date(row.validUntil).getTime() <= now
      const type = row.typeId as any
      return {
        id: String(row._id),
        typeId: type?._id ? String(type._id) : String(row.typeId),
        typeName: type?.name ?? '',
        typeCode: type?.code ?? '',
        title: row.title,
        description: row.description,
        validUntil: row.validUntil.toISOString(),
        spotId: normalizeCouponSpotId(row.spotId),
        spotName: row.spotId ? spot.title : null,
        stockLimit: row.stockLimit,
        grantedCount: row.grantedCount,
        remaining,
        status: expired ? 'expired' : remaining <= 0 ? 'sold-out' : 'available',
        selectable: !expired,
      }
    })
    return { items, total, page, pageSize }
  })
}

export async function createManagedCoupon(ctx: Context) {
  await handle(ctx, async () => {
    const payload = couponPayload(ctx.request.body, true)
    const type = await CouponTypeModel.findOne({ _id: payload.typeId, enabled: true }).lean()
    if (!type) throw new SpotCouponError(400, 'invalid_input', '卡券类型不存在或已停用')
    await ensureCouponSpotExists(payload.spotId)
    const created = await CouponModel.create(payload)
    const row = await CouponModel.findById(created._id).populate('typeId').populate('spotId').lean()
    return managedCouponView(row)
  })
}

export async function updateManagedCoupon(ctx: Context) {
  await handle(ctx, async () => {
    const id = oid((ctx.params as any).id, '卡券')
    const update = couponPayload(ctx.request.body, false)
    const current = await CouponModel.findById(id).lean()
    if (!current || current.deletedAt) throw new SpotCouponError(404, 'not_found', '卡券不存在')
    if (update.stockLimit !== undefined && Number(update.stockLimit) < current.grantedCount) {
      throw new SpotCouponError(409, 'stock_below_granted', `库存不能小于已经发放的 ${current.grantedCount} 张`)
    }
    if (update.spotId !== undefined) {
      const currentSpotId = normalizeCouponSpotId(current.spotId)
      const nextSpotId = normalizeCouponSpotId(update.spotId as Types.ObjectId | null)
      if (currentSpotId !== nextSpotId) {
        await ensureCouponSpotExists(update.spotId)
        if (current.grantedCount > 0 || await UserCouponModel.exists({ couponId: id })) {
          throw new SpotCouponError(409, 'coupon_scope_locked', '卡券已发放，不能修改公共或景点归属')
        }
        const referenced = await SpotCouponConfigModel.exists({
          $or: [
            { directCouponIds: id },
            { 'eventBindings.couponIds': id },
          ],
        })
        if (referenced) {
          throw new SpotCouponError(409, 'coupon_scope_locked', '请先从景点卡券配置中解除该卡券，再修改适用范围')
        }
      }
    }
    await CouponModel.findByIdAndUpdate(id, { $set: update }, { new: true })
    const row = await CouponModel.findById(id).populate('typeId').populate('spotId').lean()
    const locks = await loadCouponScopeLocks([row])
    return managedCouponView(row, locks.get(String(id)))
  })
}

export async function deleteManagedCoupon(ctx: Context) {
  await handle(ctx, async () => {
    const id = oid((ctx.params as any).id, '卡券')
    const current = await CouponModel.findById(id).lean()
    if (!current || current.deletedAt) throw new SpotCouponError(404, 'not_found', '卡券不存在')
    const issued = await UserCouponModel.exists({ couponId: id })
    if (issued) {
      await CouponModel.updateOne({ _id: id }, { $set: { deletedAt: new Date(), isVisible: false } })
    } else {
      await CouponModel.deleteOne({ _id: id })
    }
    await SpotCouponConfigModel.updateMany({ directCouponIds: id }, { $pull: { directCouponIds: id } })
    const boundConfigs = await SpotCouponConfigModel.find({ 'eventBindings.couponIds': id }).lean()
    for (const config of boundConfigs) {
      await SpotCouponConfigModel.updateOne(
        { _id: config._id },
        {
          $set: {
            eventBindings: config.eventBindings.map((entry) => ({
              ...entry,
              couponIds: entry.couponIds.filter((couponId) => String(couponId) !== String(id)),
            })),
          },
        },
      )
    }
    return { deleted: true, retainedIssuedCoupons: Boolean(issued) }
  })
}

export async function listIssuedCoupons(ctx: Context) {
  await handle(ctx, async () => {
    const query = ctx.query as Record<string, string>
    const filter: Record<string, unknown> = { snapshot: { $exists: true } }
    if (query.couponId) filter.couponId = oid(query.couponId, '卡券')
    if (query.status) filter.status = query.status
    const rows = await UserCouponModel.find(filter).sort({ claimedAt: -1 }).limit(1000).lean()
    const couponIds = rows.map((row) => row._id)
    const redemptions = await SpotCouponRedemptionModel.find({ userCouponId: { $in: couponIds } }).lean()
    const redemptionMap = new Map(redemptions.map((row) => [String(row.userCouponId), row]))
    return rows.map((row) => ({
      ...dto(row),
      status: row.status === 'unused' && new Date(row.snapshot?.validUntil ?? row.expiresAt ?? 0).getTime() <= Date.now()
        ? 'expired'
        : row.status,
      redeemedAt: redemptionMap.get(String(row._id))?.redeemedAt ?? null,
      redeemerUserId: redemptionMap.get(String(row._id))?.redeemerUserId ?? null,
    }))
  })
}

async function buildSpotRewardView(spotId: Types.ObjectId) {
  const spot = await SceneSpotModel.findById(spotId).lean()
  if (!spot) throw new SpotCouponError(404, 'spot_not_found', '景点不存在')
  const packageId = new Types.ObjectId(String(spot.sceneId))
  const scenePackage = await SceneModel.findById(packageId).lean()
  if (!scenePackage) throw new SpotCouponError(404, 'package_not_found', '景点关联的发布包不存在')
  const catalog = readPublishedRewardCatalog(scenePackage.metadata)
  if (!catalog) throw new SpotCouponError(409, 'package_metadata_missing', '发布包尚未包含卡券事件目录，请先从 Editor 重新发布')
  const stored = await SpotCouponConfigModel.findOne({ spotId }).lean()
  const events = catalogEventViews(catalog)
  const bindings = currentSpotCouponEventBindings(events, stored?.eventBindings ?? [])
  return {
    spot: dto(spot),
    package: {
      id: String(scenePackage._id),
      name: scenePackage.name,
      version: catalog.packageVersion,
    },
    directCouponIds: (stored?.directCouponIds ?? []).map(String),
    eventBindings: bindings,
  }
}

export async function getSpotCouponConfig(ctx: Context) {
  await handle(ctx, () => buildSpotRewardView(oid((ctx.params as any).id, '景点')))
}

export async function saveSpotCouponConfig(ctx: Context) {
  await handle(ctx, async () => {
    const spotId = oid((ctx.params as any).id, '景点')
    const view = await buildSpotRewardView(spotId)
    const body = ctx.request.body as any
    const directSet = new Set<string>()
    if (Array.isArray(body.directCouponIds)) {
      for (const id of body.directCouponIds) directSet.add(String(oid(id, '卡券')))
    }
    const direct = Array.from(directSet)
    const supplied = new Map<string, string[]>()
    const currentEventIds = new Set(view.eventBindings.map((entry) => entry.eventId))
    if (Array.isArray(body.eventBindings)) {
      for (const entry of body.eventBindings) {
        if (!entry || typeof entry.eventId !== 'string' || !currentEventIds.has(entry.eventId)) continue
        const idSet = new Set<string>()
        if (Array.isArray(entry.couponIds)) {
          for (const id of entry.couponIds) idSet.add(String(oid(id, '卡券')))
        }
        const ids = Array.from(idSet)
        supplied.set(entry.eventId, ids)
      }
    }
    const eventBindings = view.eventBindings.map((entry) => ({
      ...entry,
      couponIds: supplied.get(entry.eventId) ?? entry.couponIds,
    }))
    const couponIds = new Set<string>([
      ...direct,
      ...eventBindings.flatMap((entry) => entry.couponIds),
    ])
    if (couponIds.size) {
      const rows = await CouponModel.find({
        _id: { $in: [...couponIds].map((id) => new Types.ObjectId(id)) },
        deletedAt: null,
      }).select({ title: 1, spotId: 1 }).lean()
      if (rows.length !== couponIds.size) {
        throw new SpotCouponError(400, 'invalid_coupon', '配置中包含不存在或已删除的卡券')
      }
      const incompatible = rows.find((row) => !couponAvailableAtSpot(row.spotId, spotId))
      if (incompatible) {
        throw new SpotCouponError(
          400,
          'coupon_spot_mismatch',
          `卡券「${incompatible.title}」属于其他景点，不能用于当前景点`,
        )
      }
    }
    const config = await SpotCouponConfigModel.findOneAndUpdate(
      { spotId },
      {
        $set: {
          packageId: new Types.ObjectId(view.package.id),
          catalogVersion: view.package.version,
          directCouponIds: direct,
          eventBindings,
        },
      },
      { new: true, upsert: true },
    ).lean()
    return dto(config)
  })
}
