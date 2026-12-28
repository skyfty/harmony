import type { Context } from 'koa'
import { Types } from 'mongoose'
import { ProductModel } from '@/models/Product'
import { OrderModel } from '@/models/Order'
import { UserProductModel } from '@/models/UserProduct'
import { UserControllableSelectionModel } from '@/models/UserControllableSelection'
import { ensureMiniCheckoutUser, ensureUserId, getOptionalUserId } from './utils'
import { generateOrderNumber } from '@/utils/orderNumber'
import type { ProductUsageConfig, UserProductState } from '@/types/models'
import { getMiniPlatformPaymentProvider } from '@/services/miniPlatformProviders'
import { ControllableAssetModel } from '@/models/ControllableAsset'
import { SkinModel } from '@/models/Skin'
import { SkinCategoryModel } from '@/models/SkinCategory'
import { ProductCategoryModel } from '@/models/ProductCategory'
import { settleFreeOrder } from '@/services/orderSettlementService'
import { isFreeProductPrice } from '@/utils/commerce'
import {
  buildMiniProductVisibilityFilter,
  isCharacterProduct,
  isProductListable,
  resolveUserCharacterGender,
} from '@/services/characterProductPolicy'
import { ensureDefaultControllableSelections } from '@/services/miniAuthService'
import { getSkinEligibility } from '@/services/skinCompatibility'
import { resolveSkinWardrobe } from '@/services/skinOutfitService'

function computeUserProductState(entry: {
  state?: UserProductState
  expiresAt?: Date | null
  usedAt?: Date | null
} | null, now = new Date()): UserProductState {
  if (!entry) {
    return 'unused'
  }
  const expiresAt = entry.expiresAt ?? null
  if (expiresAt && expiresAt.getTime() <= now.getTime()) {
    return 'expired'
  }
  if (entry.usedAt) {
    return 'used'
  }
  if (entry.state === 'locked' || entry.state === 'used' || entry.state === 'expired') {
    return entry.state
  }
  return 'unused'
}

interface ProductResponse {
  id: string
  slug: string
  categoryId?: string | null
  name: string
  price: number
  coverUrl?: string
  description?: string
  tags?: string[]
  usageConfig?: ProductUsageConfig
  locked?: boolean
  validityDays?: number | null
  applicableSceneTags?: string[]
  purchased: boolean
  purchasedAt?: string
  state?: UserProductState
  expiresAt?: string | null
  usedAt?: string | null
  controllableAsset?: {
    id: string
    identifier: string
    name: string
    type: string
    prefabUrl?: string
    isDefault?: boolean
    selected?: boolean
  } | null
  skin?: {
    id: string
    identifier: string
    name: string
    categoryId: string | null
    categoryName: string | null
    slotKey: string | null
    prefabUrl?: string
    selected?: boolean
    gender?: 'male' | 'female' | 'unisex'
    isSystemProvided?: boolean
    compatible?: boolean
    incompatibleReason?: string | null
    effective?: boolean
    source?: 'manual' | 'default' | 'built-in'
    savedStatus?: string
  } | null
}

interface PurchaseBody {
  paymentMethod?: string
  shippingAddress?: string
  metadata?: Record<string, unknown>
}

interface ProductLean {
  _id: Types.ObjectId
  slug: string
  categoryId?: Types.ObjectId | null
  name: string
  price: number
  coverUrl?: string | null
  description?: string
  tags?: string[]
  usageConfig?: ProductUsageConfig | null
  validityDays?: number | null
  applicableSceneTags?: string[]
  metadata?: Record<string, unknown> | null
  createdAt: Date
  updatedAt: Date
  controllableAssetId?: Types.ObjectId | null
  controllableType?: string | null
  characterGender?: 'male' | 'female' | null
  skinId?: Types.ObjectId | null
}

function buildProductResponse(product: ProductLean, userEntry?: {
  acquiredAt: Date
  state: UserProductState
  expiresAt?: Date | null
  usedAt?: Date | null
} | null, controllableAsset?: any | null, selected = false, skin?: any | null, skinSelected = false): ProductResponse {
  const purchased = Boolean(userEntry)
  const state = computeUserProductState(userEntry ?? null)
  const locked = (product.metadata as any)?.locked === true
  return {
    id: product._id.toString(),
    slug: product.slug,
    categoryId: product.categoryId?.toString?.() ?? null,
    name: product.name,
    price: product.price,
    coverUrl: (product.coverUrl ?? undefined) ?? undefined,
    description: product.description ?? undefined,
    tags: Array.isArray(product.tags) ? product.tags : [],
    usageConfig: product.usageConfig ?? undefined,
    locked: locked ? true : undefined,
    validityDays: product.validityDays ?? null,
    applicableSceneTags: Array.isArray(product.applicableSceneTags) ? product.applicableSceneTags : [],
    purchased,
    purchasedAt: userEntry ? userEntry.acquiredAt.toISOString() : undefined,
    state: userEntry ? state : undefined,
    expiresAt: userEntry?.expiresAt ? userEntry.expiresAt.toISOString() : null,
    usedAt: userEntry?.usedAt ? userEntry.usedAt.toISOString() : null,
    controllableAsset: controllableAsset
      ? {
          id: controllableAsset._id.toString(),
          identifier: String(controllableAsset.identifier ?? ''),
          name: controllableAsset.name ?? '',
          type: controllableAsset.type,
          prefabUrl: controllableAsset.prefabUrl ?? '',
          isDefault: controllableAsset.isDefault === true,
          selected,
        }
      : null,
    skin: skin
      ? {
          id: skin._id.toString(),
          identifier: String(skin.identifier ?? ''),
          name: skin.name ?? '',
          categoryId: skin.categoryId?.toString?.() ?? null,
          categoryName: skin.category?.name ?? null,
          slotKey: skin.category?.slotKey ?? null,
          prefabUrl: skin.prefabUrl ?? '',
          selected: skinSelected,
          gender: skin.gender,
          isSystemProvided: skin.isSystemProvided === true,
          compatible: skin.compatible,
          incompatibleReason: skin.incompatibleReason ?? null,
          effective: skin.effective === true,
          source: skin.wearSource,
          savedStatus: skin.savedStatus,
        }
      : null,
  }
}

async function buildCurrentProductResponse(product: ProductLean, userId?: string): Promise<ProductResponse> {
  const [userEntry, controllableAsset, skin] = await Promise.all([
    userId
      ? UserProductModel.findOne({ userId, productId: product._id }).lean().exec()
      : Promise.resolve(null),
    ControllableAssetModel.findOne({ productId: product._id, isActive: true }).lean().exec(),
    SkinModel.findOne({ productId: product._id, isActive: true }).lean().exec(),
  ])
  const [selectedRow, skinCategory] = await Promise.all([
    userId && controllableAsset
      ? UserControllableSelectionModel.findOne({
          userId,
          controllableType: controllableAsset.type,
          controllableAssetId: controllableAsset._id,
        }).lean().exec()
      : Promise.resolve(null),
    skin?.categoryId ? SkinCategoryModel.findById(skin.categoryId).lean().exec() : Promise.resolve(null),
  ])
  const wardrobe = skin && userId ? await resolveSkinWardrobe(userId) : null
  const slot = skin && wardrobe
    ? wardrobe.entries.find((entry) => entry.categoryId === skin.categoryId.toString())
    : null
  const genderEligibility = skin && wardrobe?.character
    ? getSkinEligibility(skin.gender, wardrobe.character.gender)
    : null
  return buildProductResponse(
    product,
    userEntry
      ? {
          acquiredAt: userEntry.acquiredAt,
          state: userEntry.state,
          expiresAt: userEntry.expiresAt ?? null,
          usedAt: userEntry.usedAt ?? null,
        }
      : null,
    controllableAsset,
    Boolean(selectedRow),
    skin
      ? {
          ...skin,
          category: skinCategory,
          compatible: Boolean(genderEligibility?.compatible),
          incompatibleReason: genderEligibility?.compatible
            ? null
            : genderEligibility?.reason ?? 'invalid-character-gender',
          effective: slot?.skin?._id?.toString?.() === skin._id.toString(),
          wearSource: slot?.source,
          savedStatus: slot?.savedStatus ?? 'not-selected',
        }
      : null,
    slot?.savedSkin?._id?.toString?.() === skin?._id?.toString?.(),
  )
}

export async function listProducts(ctx: Context): Promise<void> {
  const userId = getOptionalUserId(ctx)
  const { keyword, categoryId } = ctx.query as Record<string, string>
  const effectiveGender = await resolveUserCharacterGender(userId)
  if (userId && Types.ObjectId.isValid(userId)) {
    await ensureDefaultControllableSelections(new Types.ObjectId(userId), effectiveGender).catch(() => undefined)
  }
  const visibleCategories = await ProductCategoryModel.find({
    enabled: { $ne: false },
    purchasable: { $ne: false },
  })
    .select({ _id: 1 })
    .lean()
    .exec()
  const populatedCategoryIds = await ProductModel.distinct('categoryId', {
    isDeleted: { $ne: true },
    controllableType: { $ne: 'character' },
    categoryId: { $ne: null },
  }).exec()
  const populatedCategoryIdSet = new Set(
    populatedCategoryIds
      .filter((value) => value != null)
      .map((value) => value.toString()),
  )
  const visibleCategoryIds = visibleCategories
    .filter((row: any) => populatedCategoryIdSet.has(row._id.toString()))
    .map((row: any) => row._id)
  const filter: Record<string, unknown> = {
    isDeleted: { $ne: true },
    $and: [buildMiniProductVisibilityFilter(visibleCategoryIds)],
  }
  if (keyword?.trim()) {
    const pattern = new RegExp(keyword.trim(), 'i')
    ;(filter.$and as Array<Record<string, unknown>>).push({
      $or: [
      { name: pattern },
      { slug: pattern },
      { description: pattern },
      { tags: pattern },
      ],
    })
  }
  if (categoryId && Types.ObjectId.isValid(categoryId)) {
    const selectedCategoryId = new Types.ObjectId(categoryId)
    if (!visibleCategoryIds.some((row) => row.toString() === selectedCategoryId.toString())) {
      ctx.body = {
        total: 0,
        products: [],
      }
      return
    }
    filter.categoryId = selectedCategoryId
  }

  const products = (await ProductModel.find(filter).sort({ createdAt: -1 }).lean().exec()) as ProductLean[]
  const controllableAssets = await ControllableAssetModel.find({ productId: { $in: products.map((product) => product._id) }, isActive: true }).lean().exec()
  const controllableByProductId = new Map(controllableAssets.map((asset: any) => [asset.productId.toString(), asset]))
  const availableProducts = products.filter(isProductListable)
  const skins = await SkinModel.find({ productId: { $in: availableProducts.map((product) => product._id) }, isActive: true }).lean().exec()
  const skinCategoryIds = Array.from(new Set(skins.map((skin: any) => skin.categoryId?.toString?.()).filter(Boolean)))
  const skinCategories = skinCategoryIds.length
    ? await SkinCategoryModel.find({ _id: { $in: skinCategoryIds } }).lean().exec()
    : []
  const skinCategoryById = new Map(skinCategories.map((category: any) => [category._id.toString(), category]))
  const skinByProductId = new Map(skins.map((skin: any) => [skin.productId.toString(), { ...skin, category: skinCategoryById.get(skin.categoryId?.toString?.() ?? '') ?? null }]))

  const entriesByProductId = new Map<string, { acquiredAt: Date; state: UserProductState; expiresAt?: Date | null; usedAt?: Date | null }>()
  const selectedProductIds = new Set<string>()
  const skinWardrobe = userId && skins.length
    ? await resolveSkinWardrobe(userId)
    : { character: null, entries: [] }
  const skinWardrobeEntries = skinWardrobe.entries
  const skinWardrobeByCategory = new Map(
    skinWardrobeEntries.map((entry) => [entry.categoryId, entry]),
  )
  if (userId && availableProducts.length) {
    const [entries, selectedRows] = await Promise.all([
      UserProductModel.find({ userId, productId: { $in: availableProducts.map((product) => product._id) } }).lean().exec(),
      UserControllableSelectionModel.find({
        userId,
        controllableType: { $in: Array.from(new Set(controllableAssets.map((asset: any) => asset.type))) },
      })
        .select({ controllableType: 1, controllableAssetId: 1 })
        .lean()
        .exec(),
    ])
    for (const entry of entries as any[]) {
      entriesByProductId.set(entry.productId.toString(), {
        acquiredAt: entry.acquiredAt,
        state: entry.state,
        expiresAt: entry.expiresAt ?? null,
        usedAt: entry.usedAt ?? null,
      })
    }
    const selectedAssetIds = new Set(selectedRows.map((entry: any) => entry.controllableAssetId?.toString?.()).filter(Boolean))
    for (const asset of controllableAssets as any[]) {
      if (selectedAssetIds.has(asset._id.toString())) {
        selectedProductIds.add(asset.productId.toString())
      }
    }
  }
  ctx.body = {
    total: availableProducts.length,
    products: availableProducts.map((product: ProductLean) => {
      const productId = product._id.toString()
      const rawSkin = skinByProductId.get(productId) ?? null
      const slot = rawSkin
        ? skinWardrobeByCategory.get(rawSkin.categoryId?.toString?.() ?? '')
        : null
      const skinEligibility = rawSkin
        ? getSkinEligibility(rawSkin.gender, skinWardrobe.character?.gender)
        : null
      const skin = rawSkin
        ? {
            ...rawSkin,
            compatible: Boolean(skinEligibility?.compatible),
            incompatibleReason: skinEligibility?.compatible ? null : skinEligibility?.reason,
            effective: slot?.skin?._id?.toString?.() === rawSkin._id.toString(),
            wearSource: slot?.source,
            savedStatus: slot?.savedStatus ?? 'not-selected',
          }
        : null
      return buildProductResponse(
        product,
        entriesByProductId.get(productId) ?? null,
        controllableByProductId.get(productId) ?? null,
        selectedProductIds.has(productId),
        skin,
        Boolean(slot?.savedSkin?._id?.toString?.() === rawSkin?._id?.toString?.()),
      )
    }),
  }
}

export async function getProduct(ctx: Context): Promise<void> {
  const userId = getOptionalUserId(ctx)
  const { id } = ctx.params as { id: string }
  const product = (await ProductModel.findOne({ _id: id, isDeleted: { $ne: true } }).lean().exec()) as ProductLean | null
  if (!product) {
    ctx.throw(404, 'Product not found')
    return
  }
  if (!isProductListable(product)) {
    ctx.throw(404, 'Product not found')
    return
  }

  ctx.body = await buildCurrentProductResponse(product, userId ?? undefined)
}

export async function listProductCategories(ctx: Context): Promise<void> {
  const populatedCategoryIds = await ProductModel.distinct('categoryId', {
    isDeleted: { $ne: true },
    controllableType: { $ne: 'character' },
    categoryId: { $ne: null },
  }).exec()
  const rows = await ProductCategoryModel.find({
    _id: { $in: populatedCategoryIds },
    enabled: { $ne: false },
    purchasable: { $ne: false },
  })
    .sort({ sortOrder: 1, createdAt: -1 })
    .lean()
    .exec()
  ctx.body = {
    categories: (rows as any[]).map((row) => ({
      id: row._id.toString(),
      name: row.name,
      description: row.description ?? null,
      sortOrder: Number(row.sortOrder) || 0,
      enabled: row.enabled !== false,
      purchasable: row.purchasable !== false,
      isBuiltin: row.isBuiltin === true,
      createdAt: row.createdAt?.toISOString?.() ?? null,
      updatedAt: row.updatedAt?.toISOString?.() ?? null,
    })),
  }
}

export async function purchaseProduct(ctx: Context): Promise<void> {
  const userId = ensureUserId(ctx)
  const { id } = ctx.params as { id: string }
  const { paymentMethod, shippingAddress, metadata } = ctx.request.body as PurchaseBody
  if (!Types.ObjectId.isValid(id)) {
    ctx.throw(400, 'Invalid product id')
  }
  const product = await ProductModel.findOne({ _id: id, isDeleted: { $ne: true } }).exec()
  if (!product) {
    ctx.throw(404, 'Product not found')
    return
  }
  if (isCharacterProduct(product.toObject())) {
    ctx.throw(409, '角色由玩家性别自动配置，不能购买')
    return
  }
  if (await SkinModel.exists({ productId: product._id, isSystemProvided: true })) {
    ctx.throw(409, '该皮肤由系统提供，无需购买', { code: 'SKIN_SYSTEM_PROVIDED' })
    return
  }

  const orderMetadata: Record<string, unknown> = metadata ? { ...metadata } : {}
  orderMetadata.source = 'product-purchase'
  if (isFreeProductPrice(product.price)) {
    const existingEntry = await UserProductModel.findOne({ userId, productId: product._id }).lean().exec()
    if (existingEntry) {
      const existingOrder = existingEntry.orderId
        ? await OrderModel.findOne({ _id: existingEntry.orderId, userId }).lean().exec()
        : null
      ctx.status = 200
      ctx.body = {
        order: existingOrder
          ? {
              id: existingOrder._id.toString(),
              orderNumber: existingOrder.orderNumber,
              status: existingOrder.orderStatus ?? existingOrder.status,
              paymentStatus: existingOrder.paymentStatus,
            }
          : undefined,
        payParams: undefined,
        product: await buildCurrentProductResponse(product.toObject() as ProductLean, userId),
      }
      return
    }

    let freeOrder = await OrderModel.findOne({
      userId,
      totalAmount: 0,
      'items.productId': product._id,
      orderStatus: { $in: ['pending', 'paid'] },
      paymentStatus: { $in: ['unpaid', 'processing', 'failed', 'closed'] },
    })
      .sort({ createdAt: -1 })
      .exec()
    if (!freeOrder) {
      freeOrder = await OrderModel.create({
        userId,
        orderNumber: generateOrderNumber(),
        status: 'pending',
        orderStatus: 'pending',
        paymentStatus: 'unpaid',
        totalAmount: 0,
        paymentMethod: 'free',
        paymentProvider: 'free',
        shippingAddress,
        items: [
          {
            productId: product._id,
            itemType: 'product',
            name: product.name,
            price: 0,
            quantity: 1,
          },
        ],
        metadata: {
          ...orderMetadata,
          source: 'product-purchase-free',
        },
      })
    }

    await settleFreeOrder({
      orderId: freeOrder._id.toString(),
      userId,
      source: 'free-purchase',
    })
    const settledOrder = await OrderModel.findById(freeOrder._id).lean().exec()
    if (!settledOrder) {
      ctx.throw(500, 'Failed to load free product order')
      return
    }
    ctx.status = 201
    ctx.body = {
      order: {
        id: settledOrder._id.toString(),
        orderNumber: settledOrder.orderNumber,
        status: settledOrder.orderStatus ?? settledOrder.status,
        paymentStatus: settledOrder.paymentStatus,
      },
      payParams: undefined,
      product: await buildCurrentProductResponse(product.toObject() as ProductLean, userId),
    }
    return
  }

  const checkoutUser = await ensureMiniCheckoutUser(ctx)
  const orderNumber = generateOrderNumber()
  const order = await OrderModel.create({
    userId,
    orderNumber,
    status: 'pending',
    orderStatus: 'pending',
    paymentStatus: 'unpaid',
    totalAmount: product.price,
    paymentMethod: paymentMethod ?? checkoutUser.platform ?? 'wechat',
    shippingAddress,
    items: [
      {
        productId: product._id,
        itemType: 'product',
        name: product.name,
        price: product.price,
        quantity: 1,
      },
    ],
    metadata: orderMetadata,
  })

  const paymentPlatform = checkoutUser.platform ?? 'wechat'
  const paymentResult = await getMiniPlatformPaymentProvider(paymentPlatform).createPayment({
    appKey: checkoutUser.appKey,
    orderNumber,
    description: product.name,
    amount: product.price,
    openId: checkoutUser.openId,
    attach: JSON.stringify({ orderId: order._id.toString(), userId, productId: product._id.toString() }),
  })

  order.paymentProvider = paymentResult.provider
  order.paymentStatus = paymentResult.status === 'pending' ? 'processing' : 'failed'
  order.prepayId = paymentResult.prepayId
  order.paymentResult = {
    ...(order.paymentResult ?? {}),
    prepay: paymentResult.raw ?? null,
    requestedAt: new Date().toISOString(),
  }
  await order.save()

  ctx.status = 201
  ctx.body = {
    order: {
      id: order._id.toString(),
      orderNumber: order.orderNumber,
      status: order.orderStatus,
      paymentStatus: order.paymentStatus,
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod ?? undefined,
      shippingAddress: order.shippingAddress ?? undefined,
      createdAt: order.createdAt.toISOString(),
    },
    payParams: paymentResult.payParams,
    product: buildProductResponse(product.toObject() as ProductLean, null),
  }
}
