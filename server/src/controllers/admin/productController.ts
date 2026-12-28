import type { Context } from 'koa'
import { Types } from 'mongoose'
import { ProductModel } from '@/models/Product'
import { ProductCategoryModel } from '@/models/ProductCategory'
import { VehicleModel } from '@/models/Vehicle'
import { ControllableAssetModel } from '@/models/ControllableAsset'
import { SkinModel } from '@/models/Skin'
import type { CharacterGender } from '@/types/models'
import { invalidateSkinOutfits } from '@/services/skinOutfitRevision'

type ProductPayload = {
  name?: string
  slug?: string
  categoryId?: string | null
  characterGender?: CharacterGender | null
  validityDays?: number | null
  applicableSceneTags?: string[]
  description?: string | null
  coverUrl?: string | null
  price?: number
  metadata?: Record<string, unknown> | null
}

function resolveCharacterGender(value: unknown): CharacterGender | null {
  return value === 'male' || value === 'female' ? value : null
}

function toStringValue(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length ? trimmed : null
}

function toNumberValue(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(parsed) ? parsed : null
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter((item) => item.length > 0)
}

function mapProduct(row: any) {
  return {
    id: row._id.toString(),
    name: row.name,
    slug: row.slug,
    categoryId: row.categoryId?.toString?.() ?? null,
    controllableType: row.controllableType ?? null,
    characterGender: row.characterGender ?? null,
    skinId: row.skinId?.toString?.() ?? null,
    coverUrl: row.coverUrl ?? null,
    validityDays: row.validityDays ?? null,
    applicableSceneTags: Array.isArray(row.applicableSceneTags) ? row.applicableSceneTags : [],
    description: row.description ?? null,
    price: row.price,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt?.toISOString?.() ?? new Date(row.createdAt).toISOString(),
    updatedAt: row.updatedAt?.toISOString?.() ?? new Date(row.updatedAt).toISOString(),
  }
}

async function resolveCategoryPayload(payload: ProductPayload, fallback: { categoryId?: Types.ObjectId | null }) {
  const categoryIdText = toStringValue(payload.categoryId)
  if (categoryIdText) {
    if (!Types.ObjectId.isValid(categoryIdText)) {
      throw new Error('Invalid category id')
    }
    const categoryRow = await ProductCategoryModel.findById(categoryIdText).lean().exec()
    if (!categoryRow || categoryRow.enabled === false) {
      throw new Error('Category not found or disabled')
    }
    return {
      categoryId: categoryRow._id as Types.ObjectId,
    }
  }

  return {
    categoryId: fallback.categoryId ?? null,
  }
}

export async function listProducts(ctx: Context): Promise<void> {
  const { page = '1', pageSize = '10', keyword, categoryId } = ctx.query as Record<string, string>
  const pageNumber = Math.max(Number(page) || 1, 1)
  const limit = Math.min(Math.max(Number(pageSize) || 10, 1), 100)
  const skip = (pageNumber - 1) * limit
  const filter: Record<string, unknown> = {
    isDeleted: { $ne: true },
    controllableType: { $ne: 'character' },
  }

  if (keyword && keyword.trim()) {
    const pattern = new RegExp(keyword.trim(), 'i')
    filter.$or = [{ name: pattern }, { slug: pattern }, { description: pattern }, { tags: pattern }]
  }

  if (categoryId && Types.ObjectId.isValid(categoryId)) {
    filter.categoryId = new Types.ObjectId(categoryId)
  }
  const [rows, total] = await Promise.all([
    ProductModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean().exec(),
    ProductModel.countDocuments(filter),
  ])

  ctx.body = {
    data: rows.map(mapProduct),
    page: pageNumber,
    pageSize: limit,
    total,
  }
}

export async function getProduct(ctx: Context): Promise<void> {
  const { id } = ctx.params
  if (!Types.ObjectId.isValid(id)) {
    ctx.throw(400, 'Invalid product id')
  }
  const row = await ProductModel.findOne({ _id: id, isDeleted: { $ne: true } }).lean().exec()
  if (!row) {
    ctx.throw(404, 'Product not found')
  }
  ctx.body = mapProduct(row)
}

export async function createProduct(ctx: Context): Promise<void> {
  const body = (ctx.request.body ?? {}) as ProductPayload
  if (body.characterGender !== undefined && body.characterGender !== null) {
    ctx.throw(400, '角色请通过可控资产自动配置')
    return
  }
  const name = toStringValue(body.name)
  const slug = toStringValue(body.slug)?.toLowerCase()
  let categoryPayload: { categoryId: Types.ObjectId | null }
  try {
    categoryPayload = await resolveCategoryPayload(body, {})
  } catch (error) {
    ctx.throw(400, (error as Error).message)
    return
  }
  const validityDays = body.validityDays === null || body.validityDays === undefined ? null : toNumberValue(body.validityDays)
  const price = toNumberValue(body.price) ?? 0

  if (!name || !slug || !categoryPayload.categoryId) {
    ctx.throw(400, 'name, slug and categoryId are required')
  }
  if (validityDays !== null && validityDays < 1) {
    ctx.throw(400, 'validityDays must be greater than 0')
  }
  if (price < 0) {
    ctx.throw(400, 'price must be greater than or equal to 0')
  }

  const exists = await ProductModel.findOne({ slug }).lean().exec()
  if (exists) {
    ctx.throw(409, 'slug already exists')
  }

  const created = await ProductModel.create({
    name,
    slug,
    categoryId: categoryPayload.categoryId,
    validityDays,
    applicableSceneTags: toStringArray(body.applicableSceneTags),
    description: toStringValue(body.description) ?? '',
    coverUrl: toStringValue(body.coverUrl) ?? undefined,
    price,
    metadata: body.metadata ?? null,
  })
  const row = await ProductModel.findById(created._id).lean().exec()
  ctx.status = 201
  ctx.body = mapProduct(row)
}

export async function updateProduct(ctx: Context): Promise<void> {
  const { id } = ctx.params
  if (!Types.ObjectId.isValid(id)) {
    ctx.throw(400, 'Invalid product id')
  }
  const current = await ProductModel.findOne({ _id: id, isDeleted: { $ne: true } }).lean().exec()
  if (!current) {
    ctx.throw(404, 'Product not found')
  }

  const body = (ctx.request.body ?? {}) as ProductPayload
  const nextName = toStringValue(body.name) ?? current.name
  const nextSlug = toStringValue(body.slug)?.toLowerCase() ?? current.slug
  const isCharacter = current.controllableType === 'character'
  let nextCategory: { categoryId: Types.ObjectId | null } = {
    categoryId: current.categoryId ?? null,
  }
  if (!isCharacter) {
    try {
      nextCategory = await resolveCategoryPayload(body, {
        categoryId: current.categoryId ?? null,
      })
    } catch (error) {
      ctx.throw(400, (error as Error).message)
      return
    }
    if (!nextCategory.categoryId) {
      ctx.throw(400, 'categoryId is required')
      return
    }
  }
  const nextCharacterGender = isCharacter
    ? resolveCharacterGender(body.characterGender === undefined ? current.characterGender : body.characterGender)
    : null
  if (isCharacter && !nextCharacterGender) {
    ctx.throw(400, 'characterGender is required for character products')
    return
  }
  const nextValidityDays =
    body.validityDays === undefined
      ? current.validityDays ?? null
      : body.validityDays === null
        ? null
        : toNumberValue(body.validityDays)
  const nextPrice = body.price === undefined ? current.price : toNumberValue(body.price)

  if (nextValidityDays !== null && nextValidityDays < 1) {
    ctx.throw(400, 'validityDays must be greater than 0')
  }
  if (nextPrice === null || nextPrice < 0) {
    ctx.throw(400, 'price must be greater than or equal to 0')
  }
  if (nextPrice > 0 && await SkinModel.exists({ productId: id, isSystemProvided: true })) {
    ctx.throw(409, '系统提供的皮肤不能同时作为收费商品', { code: 'SKIN_SYSTEM_PROVIDED_PRICE_CONFLICT' })
  }
  if (nextSlug !== current.slug) {
    const exists = await ProductModel.findOne({ slug: nextSlug, _id: { $ne: id } }).lean().exec()
    if (exists) {
      ctx.throw(409, 'slug already exists')
    }
  }
  if (isCharacter && nextCharacterGender) {
    const duplicateCharacter = await ProductModel.exists({
      _id: { $ne: id },
      controllableType: 'character',
      characterGender: nextCharacterGender,
      isDeleted: { $ne: true },
    })
    if (duplicateCharacter) {
      ctx.throw(409, '该性别角色已存在')
      return
    }
  }

  const update: Record<string, unknown> = {
    $set: {
      name: nextName,
      slug: nextSlug,
      categoryId: isCharacter ? null : nextCategory.categoryId ?? null,
      validityDays: nextValidityDays,
      applicableSceneTags:
        body.applicableSceneTags === undefined ? current.applicableSceneTags : toStringArray(body.applicableSceneTags),
      description: body.description === undefined ? current.description : toStringValue(body.description) ?? '',
      coverUrl: body.coverUrl === undefined ? current.coverUrl : (toStringValue(body.coverUrl) ?? ''),
      price: nextPrice,
      metadata: body.metadata === undefined ? current.metadata : body.metadata,
      ...(isCharacter ? { characterGender: nextCharacterGender, price: 0, validityDays: null } : {}),
    },
  }
  if (!isCharacter) {
    update.$unset = { characterGender: 1 }
  }
  let updated
  try {
    updated = await ProductModel.findByIdAndUpdate(id, update, { new: true }).lean().exec()
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      ctx.throw(409, '该性别角色已存在')
    }
    throw error
  }
  invalidateSkinOutfits()
  ctx.body = mapProduct(updated)
}

export async function deleteProduct(ctx: Context): Promise<void> {
  const { id } = ctx.params
  if (!Types.ObjectId.isValid(id)) {
    ctx.throw(400, 'Invalid product id')
  }

  const vehicle = await VehicleModel.findOne({ productId: id }).select({ _id: 1, name: 1 }).lean().exec()
  if (vehicle) {
    ctx.throw(409, `该商品已关联车辆“${vehicle.name ?? '未知'}”，请先删除车辆`)
  }

  const controllableAsset = await ControllableAssetModel.findOne({ productId: id }).select({ _id: 1, name: 1 }).lean().exec()
  if (controllableAsset) {
    ctx.throw(409, `该商品已关联可控资产“${controllableAsset.name ?? '未知'}”，请先删除可控资产`)
  }

  const skin = await SkinModel.findOne({ productId: id }).select({ _id: 1, name: 1 }).lean().exec()
  if (skin) {
    ctx.throw(409, `该商品已关联皮肤“${skin.name ?? '未知'}”，请先删除皮肤`)
  }

  await ProductModel.findByIdAndUpdate(
    id,
    {
      $set: { isDeleted: true, deletedAt: new Date(), categoryId: null },
      $unset: { characterGender: 1 },
    },
  ).exec()
  ctx.status = 200
  ctx.body = {}
}
