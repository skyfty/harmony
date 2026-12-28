import { Types } from 'mongoose'
import { ControllableAssetModel } from '@/models/ControllableAsset'
import { ProductModel } from '@/models/Product'
import { SkinDefaultModel } from '@/models/SkinDefault'
import { SkinModel } from '@/models/Skin'
import { SkinCategoryModel } from '@/models/SkinCategory'
import { UserControllableSelectionModel } from '@/models/UserControllableSelection'
import { UserProductModel } from '@/models/UserProduct'
import { UserSkinSelectionModel } from '@/models/UserSkinSelection'
import { getSkinEligibility, isCharacterGender } from '@/services/skinCompatibility'
import type { CharacterGender } from '@/types/models'

export interface CurrentCharacter {
  id: string
  gender: CharacterGender
}

export type SavedSkinStatus =
  | 'not-selected'
  | 'compatible'
  | 'gender-mismatch'
  | 'not-owned'
  | 'inactive'
  | 'unavailable'

export type EffectiveSkinSource = 'manual' | 'default' | 'built-in'

export interface EffectiveSkinEntry {
  categoryId: string
  categoryName: string
  slotKey: string
  sortOrder: number
  skin: any | null
  source: EffectiveSkinSource
  savedSkin: any | null
  savedStatus: SavedSkinStatus
}

export interface ResolvedSkinWardrobe {
  character: CurrentCharacter | null
  entries: EffectiveSkinEntry[]
}

export async function getCurrentCharacter(userId: Types.ObjectId | string): Promise<CurrentCharacter | null> {
  const selection = await UserControllableSelectionModel.findOne({
    userId,
    controllableType: 'character',
  })
    .select({ controllableAssetId: 1 })
    .lean()
    .exec()
  if (!selection?.controllableAssetId) {
    return null
  }
  const asset = await ControllableAssetModel.findOne({
    _id: selection.controllableAssetId,
    type: 'character',
    isActive: true,
  })
    .select({ _id: 1, productId: 1 })
    .lean()
    .exec()
  if (!asset?.productId) {
    return null
  }
  const product = await ProductModel.findOne({
    _id: asset.productId,
    isDeleted: { $ne: true },
    controllableType: 'character',
  })
    .select({ characterGender: 1 })
    .lean()
    .exec()
  if (!product || !isCharacterGender(product.characterGender)) {
    return null
  }
  return { id: asset._id.toString(), gender: product.characterGender }
}

function getSavedSkinStatus(
  saved: any,
  character: CurrentCharacter,
  categoryId: string,
  isOwned: (skin: any) => boolean,
): SavedSkinStatus {
  if (!saved) {
    return 'not-selected'
  }
  if (
    saved.isActive === false
    || saved.categoryId?.toString?.() !== categoryId
    || !saved.prefabUrl
  ) {
    return 'inactive'
  }
  const eligibility = getSkinEligibility(saved.gender, character.gender)
  if (!eligibility.compatible) {
    return 'gender-mismatch'
  }
  if (!isOwned(saved)) {
    return 'not-owned'
  }
  return 'compatible'
}

export function resolveSkinSlot(input: {
  categoryId: string
  characterGender: CharacterGender
  savedSkin: any | null
  defaultSkin: any | null
  isOwned: (skin: any) => boolean
}): {
  skin: any | null
  source: EffectiveSkinSource
  savedStatus: SavedSkinStatus
} {
  const savedStatus = getSavedSkinStatus(
    input.savedSkin,
    { id: '', gender: input.characterGender },
    input.categoryId,
    input.isOwned,
  )
  if (savedStatus === 'compatible') {
    return { skin: input.savedSkin, source: 'manual', savedStatus }
  }
  const defaultSkin = input.defaultSkin
  if (
    defaultSkin
    && defaultSkin.isActive !== false
    && defaultSkin.isSystemProvided === true
    && defaultSkin.categoryId?.toString?.() === input.categoryId
    && defaultSkin.prefabUrl
    && getSkinEligibility(defaultSkin.gender, input.characterGender).compatible
  ) {
    return { skin: defaultSkin, source: 'default', savedStatus }
  }
  return { skin: null, source: 'built-in', savedStatus }
}

export async function resolveSkinWardrobe(
  userId: Types.ObjectId | string,
  suppliedCharacter?: CurrentCharacter | null,
): Promise<ResolvedSkinWardrobe> {
  const character = suppliedCharacter === undefined ? await getCurrentCharacter(userId) : suppliedCharacter
  if (!character) {
    return { character: null, entries: [] }
  }

  const [categories, savedRows, defaultRows] = await Promise.all([
    SkinCategoryModel.find({ enabled: { $ne: false } })
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean()
      .exec(),
    UserSkinSelectionModel.find({
      userId,
      controllableAssetId: new Types.ObjectId(character.id),
    })
      .lean()
      .exec(),
    SkinDefaultModel.find({ characterGender: character.gender }).lean().exec(),
  ])

  const savedByCategory = new Map(
    savedRows.map((row: any) => [row.skinCategoryId.toString(), row.skinId]),
  )
  const defaultByCategory = new Map(
    defaultRows.map((row: any) => [row.skinCategoryId.toString(), row.skinId]),
  )
  const skinIds = Array.from(new Set([
    ...Array.from(savedByCategory.values()),
    ...Array.from(defaultByCategory.values()),
  ]))
  const skins = skinIds.length
    ? await SkinModel.find({ _id: { $in: skinIds } }).lean().exec()
    : []
  const skinsById = new Map(skins.map((skin: any) => [skin._id.toString(), skin]))
  const productIds = skins.map((skin: any) => skin.productId).filter(Boolean)
  const ownedRows = productIds.length
    ? await UserProductModel.find({
        userId,
        productId: { $in: productIds },
        state: 'unused',
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
      })
        .select({ productId: 1 })
        .lean()
        .exec()
    : []
  const ownedProductIds = new Set(ownedRows.map((row: any) => row.productId.toString()))
  const isOwned = (skin: any) =>
    skin.isSystemProvided === true || ownedProductIds.has(skin.productId?.toString?.() ?? '')

  const entries = categories.map((category: any): EffectiveSkinEntry => {
    const categoryId = category._id.toString()
    const savedSkin = skinsById.get(savedByCategory.get(categoryId)?.toString?.() ?? '') ?? null
    const defaultSkin = skinsById.get(defaultByCategory.get(categoryId)?.toString?.() ?? '') ?? null
    const resolved = resolveSkinSlot({
      categoryId,
      characterGender: character.gender,
      savedSkin,
      defaultSkin,
      isOwned,
    })

    return {
      categoryId,
      categoryName: category.name,
      slotKey: category.slotKey,
      sortOrder: Number(category.sortOrder) || 0,
      skin: resolved.skin,
      source: resolved.source,
      savedSkin,
      savedStatus: resolved.savedStatus,
    }
  })

  return { character, entries }
}

export function getEffectiveSkins(wardrobe: ResolvedSkinWardrobe): EffectiveSkinEntry[] {
  return wardrobe.entries.filter((entry) => Boolean(entry.skin))
}
