import type { Context } from 'koa'
import { Types } from 'mongoose'
import { SkinModel } from '@/models/Skin'
import { SkinCategoryModel } from '@/models/SkinCategory'
import { UserProductModel } from '@/models/UserProduct'
import { UserSkinSelectionModel } from '@/models/UserSkinSelection'
import { getSkinEligibility } from '@/services/skinCompatibility'
import {
  getCurrentCharacter,
  getEffectiveSkins,
  resolveSkinWardrobe,
} from '@/services/skinOutfitService'
import { ensureUserId } from './utils'
import { invalidateSkinOutfits } from '@/services/skinOutfitRevision'

function mapSkin(row: any, category?: any) {
  return {
    id: row._id.toString(),
    identifier: String(row.identifier ?? ''),
    name: row.name,
    categoryId: row.categoryId?.toString?.() ?? null,
    categoryName: category?.name ?? null,
    slotKey: category?.slotKey ?? null,
    sortOrder: Number(row.sortOrder) || 0,
    description: row.description ?? '',
    prefabUrl: row.prefabUrl ?? '',
    isActive: row.isActive !== false,
    gender: row.gender,
    isSystemProvided: row.isSystemProvided === true,
    productId: row.productId?.toString?.() ?? null,
  }
}

function mapWardrobe(wardrobe: Awaited<ReturnType<typeof resolveSkinWardrobe>>) {
  return {
    character: wardrobe.character,
    selections: getEffectiveSkins(wardrobe).map((entry) => ({
      categoryId: entry.categoryId,
      source: entry.source,
      skin: mapSkin(entry.skin, { name: entry.categoryName, slotKey: entry.slotKey }),
    })),
    slots: wardrobe.entries.map((entry) => ({
      categoryId: entry.categoryId,
      categoryName: entry.categoryName,
      slotKey: entry.slotKey,
      sortOrder: entry.sortOrder,
      source: entry.source,
      effectiveSkin: entry.skin
        ? mapSkin(entry.skin, { name: entry.categoryName, slotKey: entry.slotKey })
        : null,
      savedSkin: entry.savedSkin
        ? mapSkin(entry.savedSkin)
        : null,
      savedStatus: entry.savedStatus,
      builtInFallback: entry.source === 'built-in',
    })),
  }
}

export async function listUserSkinSelections(ctx: Context): Promise<void> {
  const userId = ensureUserId(ctx)
  ctx.body = mapWardrobe(await resolveSkinWardrobe(userId))
}

export async function setCurrentSkin(ctx: Context): Promise<void> {
  const userId = ensureUserId(ctx)
  const id = String(ctx.params.id ?? '')
  if (!Types.ObjectId.isValid(id)) {
    ctx.throw(400, 'Invalid skin id')
  }
  const character = await getCurrentCharacter(userId)
  if (!character) {
    ctx.throw(409, '请先选择角色', { code: 'SKIN_CHARACTER_REQUIRED' })
  }
  const skin = await SkinModel.findById(id).lean().exec()
  if (!skin || skin.isActive === false) {
    ctx.throw(404, 'Skin not found')
  }
  const eligibility = getSkinEligibility(skin.gender, character.gender)
  if (!eligibility.compatible) {
    ctx.throw(409, '该皮肤不适用于当前角色', { code: 'SKIN_GENDER_MISMATCH' })
  }
  if (skin.isSystemProvided !== true) {
    const owned = Boolean(await UserProductModel.exists({
      userId,
      productId: skin.productId,
      state: 'unused',
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
    }))
    if (!owned) {
      ctx.throw(403, 'Skin not owned', { code: 'SKIN_NOT_OWNED' })
    }
  }
  await UserSkinSelectionModel.findOneAndUpdate(
    {
      userId,
      controllableAssetId: new Types.ObjectId(character.id),
      skinCategoryId: skin.categoryId,
    },
    {
      userId,
      controllableAssetId: new Types.ObjectId(character.id),
      skinCategoryId: skin.categoryId,
      skinId: skin._id,
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).exec()
  invalidateSkinOutfits()
  const wardrobe = await resolveSkinWardrobe(userId, character)
  const category = await SkinCategoryModel.findById(skin.categoryId).lean().exec()
  ctx.body = {
    success: true,
    categoryId: skin.categoryId.toString(),
    source: 'manual',
    skin: mapSkin(skin, category),
    wardrobe: mapWardrobe(wardrobe),
  }
}

export async function unsetCurrentSkin(ctx: Context): Promise<void> {
  const userId = ensureUserId(ctx)
  const id = String(ctx.params.id ?? '')
  if (!Types.ObjectId.isValid(id)) {
    ctx.throw(400, 'Invalid skin id')
  }
  const character = await getCurrentCharacter(userId)
  if (!character) {
    ctx.throw(409, '请先选择角色', { code: 'SKIN_CHARACTER_REQUIRED' })
  }
  const skin = await SkinModel.findById(id).select({ categoryId: 1 }).lean().exec()
  if (!skin) {
    ctx.throw(404, 'Skin not found')
  }
  await UserSkinSelectionModel.deleteOne({
    userId,
    controllableAssetId: new Types.ObjectId(character.id),
    skinCategoryId: skin.categoryId,
  }).exec()
  invalidateSkinOutfits()
  const wardrobe = await resolveSkinWardrobe(userId, character)
  const entry = wardrobe.entries.find((item) => item.categoryId === skin.categoryId.toString())
  ctx.body = {
    success: true,
    categoryId: skin.categoryId.toString(),
    skinId: id,
    source: entry?.source ?? 'built-in',
    effectiveSkin: entry?.skin
      ? mapSkin(entry.skin, { name: entry.categoryName, slotKey: entry.slotKey })
      : null,
    wardrobe: mapWardrobe(wardrobe),
  }
}
