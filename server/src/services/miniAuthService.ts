import { appConfig } from '@/config/env'
import { AppUserModel } from '@/models/AppUser'
import { MiniPlatformIdentityModel } from '@/models/MiniPlatformIdentity'
import { signMiniAuthToken } from '@/utils/domainJwt'
import { hashPassword, verifyPassword } from '@/utils/password'
import { Types } from 'mongoose'
import { ControllableAssetModel } from '@/models/ControllableAsset'
import { ProductModel } from '@/models/Product'
import { UserControllableSelectionModel } from '@/models/UserControllableSelection'
import {
  isProductAvailableForCharacterGender,
  resolveEffectiveCharacterGender,
} from './characterProductPolicy'
import { invalidateSkinOutfits } from '@/services/skinOutfitRevision'

type AuthProvider = 'wechat-mini-program' | 'password'
type MiniPlatform = 'wechat' | 'douyin' | 'xiaohongshu'

type AppUserLean = {
  _id: { toString(): string }
  appKey?: string
  platform?: MiniPlatform
  miniAppId?: string
  username?: string
  password?: string
  authProvider: AuthProvider
  wxOpenId?: string
  wxUnionId?: string
  displayName?: string
  email?: string
  avatarUrl?: string
  phone?: string
  phoneCountryCode?: string
  phoneBoundAt?: Date
  bio?: string
  gender?: 'male' | 'female' | 'other'
  birthDate?: Date
  lastLoginAt?: Date
  lastLoginSource?: string
  wechatProfileSyncedAt?: Date
  wechatIdentitySyncedAt?: Date
  status: 'active' | 'disabled'
  contractStatus: 'unsigned' | 'signed'
  realSceneCheckinEnabled?: boolean
  workShareCount?: number
  exhibitionShareCount?: number
  createdAt: Date
  updatedAt: Date
}

type ControllableAssetLean = {
  _id: Types.ObjectId
  type: 'vehicle' | 'character' | 'ship' | 'aircraft'
  productId: Types.ObjectId
}

export interface MiniSessionUser {
  id: string
  appKey?: string
  platform?: MiniPlatform
  miniAppId?: string
  username?: string
  authProvider: AuthProvider
  wxOpenId?: string
  wxUnionId?: string
  displayName?: string
  email?: string
  avatarUrl?: string
  phone?: string
  phoneCountryCode?: string
  phoneBoundAt?: string
  hasBoundPhone: boolean
  bio?: string
  gender?: 'male' | 'female' | 'other'
  birthDate?: string
  lastLoginAt?: string
  lastLoginSource?: string
  wechatProfileSyncedAt?: string
  wechatIdentitySyncedAt?: string
  status: 'active' | 'disabled'
  contractStatus: 'unsigned' | 'signed'
  realSceneCheckinEnabled: boolean
  workShareCount: number
  exhibitionShareCount: number
  createdAt: string
  updatedAt: string
}

export async function ensureDefaultControllableSelections(
  userId: Types.ObjectId,
  gender?: 'male' | 'female' | 'other' | null,
): Promise<void> {
  const defaultAssets = await ControllableAssetModel.find({
    isActive: true,
    isDefault: true,
  })
    .sort({ type: 1, sortOrder: 1, createdAt: -1 })
    .select({ _id: 1, type: 1, productId: 1 })
    .lean()
    .exec() as ControllableAssetLean[]

  if (!defaultAssets.length) {
    return
  }

  const products = await ProductModel.find({
    _id: { $in: defaultAssets.map((asset) => asset.productId) },
    isDeleted: { $ne: true },
  })
    .select({ _id: 1, controllableType: 1, characterGender: 1 })
    .lean()
    .exec()
  const productsById = new Map(products.map((product) => [product._id.toString(), product]))
  const effectiveGender = resolveEffectiveCharacterGender(gender)
  const defaultAssetByType = new Map<ControllableAssetLean['type'], ControllableAssetLean>()
  for (const asset of defaultAssets) {
    const product = productsById.get(asset.productId?.toString?.() ?? '')
    if (!product || !isProductAvailableForCharacterGender(product, effectiveGender)) {
      continue
    }
    if (!defaultAssetByType.has(asset.type)) {
      defaultAssetByType.set(asset.type, asset)
    }
  }

  await UserControllableSelectionModel.bulkWrite(
    Array.from(defaultAssetByType.values()).map((asset) => ({
      updateOne: {
        filter: { userId, controllableType: asset.type },
        update: asset.type === 'character'
          ? {
              $set: {
                userId,
                controllableType: asset.type,
                controllableAssetId: asset._id,
              },
            }
          : {
              $setOnInsert: {
                userId,
                controllableType: asset.type,
                controllableAssetId: asset._id,
              },
            },
        upsert: true,
      },
    })),
    { ordered: false },
  )
  invalidateSkinOutfits()
}

export interface MiniSessionResponse {
  token?: string
  user: MiniSessionUser
  shouldPromptProfileCompletion?: boolean
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed || undefined
}

function isMiniProfileComplete(profile: { displayName?: string; avatarUrl?: string }): boolean {
  const displayName = normalizeOptionalString(profile.displayName)
  const avatarUrl = normalizeOptionalString(profile.avatarUrl)
  const defaultDisplayName = normalizeOptionalString(appConfig.miniAuth.defaultDisplayName)
  const hasRealDisplayName = Boolean(displayName) && (!defaultDisplayName || displayName !== defaultDisplayName)
  return hasRealDisplayName && Boolean(avatarUrl)
}

function buildMiniUser(user: AppUserLean): MiniSessionUser {
  return {
    id: user._id.toString(),
    appKey: user.appKey ?? undefined,
    platform: user.platform ?? undefined,
    miniAppId: user.miniAppId ?? undefined,
    username: user.username ?? undefined,
    authProvider: user.authProvider,
    wxOpenId: user.wxOpenId ?? undefined,
    wxUnionId: user.wxUnionId ?? undefined,
    displayName: user.displayName ?? undefined,
    email: user.email ?? undefined,
    avatarUrl: user.avatarUrl ?? undefined,
    phone: user.phone ?? undefined,
    phoneCountryCode: user.phoneCountryCode ?? undefined,
    phoneBoundAt: user.phoneBoundAt?.toISOString(),
    hasBoundPhone: Boolean(user.phone),
    bio: user.bio ?? undefined,
    gender: user.gender ?? undefined,
    birthDate: user.birthDate?.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString(),
    lastLoginSource: user.lastLoginSource ?? undefined,
    wechatProfileSyncedAt: user.wechatProfileSyncedAt?.toISOString(),
    wechatIdentitySyncedAt: user.wechatIdentitySyncedAt?.toISOString(),
    status: user.status,
    contractStatus: user.contractStatus === 'signed' ? 'signed' : 'unsigned',
    realSceneCheckinEnabled: user.realSceneCheckinEnabled !== false,
    workShareCount: user.workShareCount ?? 0,
    exhibitionShareCount: user.exhibitionShareCount ?? 0,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  }
}

function issueMiniToken(user: MiniSessionUser): string {
  return signMiniAuthToken({
    kind: 'user',
    sub: user.id,
    appKey: user.appKey,
    platform: user.platform,
    miniAppId: user.miniAppId,
    username: user.username,
    wxOpenId: user.wxOpenId,
  })
}

function markLogin(user: {
  authProvider: AuthProvider
  lastLoginAt?: Date
  lastLoginSource?: string
}): void {
  user.lastLoginAt = new Date()
  user.lastLoginSource = user.authProvider === 'password' ? 'mini-password-login' : 'mini-wechat-login'
}

function syncWechatProfile(
  user: {
    displayName?: string
    avatarUrl?: string
    wechatProfileSyncedAt?: Date
  },
  displayName?: string,
  avatarUrl?: string,
): void {
  let changed = false
  const nextDisplayName = normalizeOptionalString(displayName)
  const nextAvatarUrl = normalizeOptionalString(avatarUrl)

  if (nextDisplayName && user.displayName !== nextDisplayName) {
    user.displayName = nextDisplayName
    changed = true
  }
  if (nextAvatarUrl && user.avatarUrl !== nextAvatarUrl) {
    user.avatarUrl = nextAvatarUrl
    changed = true
  }

  if (changed) {
    user.wechatProfileSyncedAt = new Date()
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return Boolean((error as { code?: number } | null)?.code === 11000)
}

export async function miniRegisterWithPassword(input: {
  username: string
  password: string
  displayName?: string
  email?: string
  phone?: string
}): Promise<MiniSessionResponse> {
  const username = input.username.trim()
  if (!username) {
    throw new Error('Username is required')
  }

  const existing = await AppUserModel.findOne({ username }).lean().exec()
  if (existing) {
    throw new Error('Username already exists')
  }

  const hashed = await hashPassword(input.password)
  const created = await AppUserModel.create({
    username,
    password: hashed,
    authProvider: 'password',
    displayName: input.displayName ?? username,
    email: input.email,
    phone: input.phone,
    phoneBoundAt: input.phone ? new Date() : undefined,
    lastLoginAt: new Date(),
    lastLoginSource: 'mini-password-register',
    status: 'active',
  })

  await ensureDefaultControllableSelections(created._id, created.gender).catch((error) => {
    console.warn('[mini-auth] failed to ensure default controllable selections after register', {
      userId: created._id.toString(),
      error,
    })
  })

  const user = buildMiniUser(created.toObject() as AppUserLean)
  return {
    token: issueMiniToken(user),
    user,
  }
}

export async function miniLoginWithPassword(username: string, password: string): Promise<MiniSessionResponse> {
  const safeUsername = username.trim()
  const user = await AppUserModel.findOne({ username: safeUsername }).exec()
  if (!user) {
    throw new Error('Invalid credentials')
  }
  if (user.status !== 'active') {
    throw new Error('Account disabled')
  }
  if (!user.password) {
    throw new Error('Password login unavailable')
  }

  // const ok = await verifyPassword(password, user.password)
  // if (!ok) {
  //   throw new Error('Invalid credentials')
  // }

  user.authProvider = 'password'
  markLogin(user)
  await user.save()

  await ensureDefaultControllableSelections(user._id, user.gender).catch((error) => {
    console.warn('[mini-auth] failed to ensure default controllable selections after password login', {
      userId: user._id.toString(),
      error,
    })
  })

  const sessionUser = buildMiniUser(user.toObject() as AppUserLean)
  return {
    token: issueMiniToken(sessionUser),
    user: sessionUser,
  }
}

export async function miniLoginWithOpenId(input: {
  appKey: string
  platform: MiniPlatform
  miniAppId: string
  openId: string
  unionId?: string
  displayName?: string
  avatarUrl?: string
}): Promise<MiniSessionResponse> {
  const appKey = input.appKey.trim()
  if (!appKey) {
    throw new Error('appKey is required')
  }
  const platform = input.platform
  const miniAppId = input.miniAppId.trim()
  if (!miniAppId) {
    throw new Error('miniAppId is required')
  }

  const openId = input.openId.trim()
  if (!openId) {
    throw new Error('openId is required')
  }

  const unionId = normalizeOptionalString(input.unionId)
  const displayName = normalizeOptionalString(input.displayName)
  const avatarUrl = normalizeOptionalString(input.avatarUrl)
  const identityFilters: Array<Record<string, string>> = [{ appKey, platform, openId }]
  if (unionId) {
    identityFilters.push({ appKey, platform, unionId })
  }
  let identity = await MiniPlatformIdentityModel.findOne({ $or: identityFilters }).exec()
  let user = identity ? await AppUserModel.findById(identity.userId).exec() : null
  let shouldPromptProfileCompletion = false

  if (!user) {
    const createdAt = new Date()
    const createdUser = await AppUserModel.create({
      appKey,
      platform,
      miniAppId,
      authProvider: 'wechat-mini-program',
      displayName: displayName ?? appConfig.miniAuth.defaultDisplayName,
      avatarUrl,
      lastLoginAt: createdAt,
      lastLoginSource: 'mini-wechat-login',
      wechatProfileSyncedAt: displayName || avatarUrl ? createdAt : undefined,
      status: 'active',
      contractStatus: 'unsigned',
    })

    try {
      identity = await MiniPlatformIdentityModel.create({
        appKey,
        platform,
        miniAppId,
        openId,
        unionId,
        userId: createdUser._id,
        lastLoginAt: createdAt,
      })
      user = createdUser
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error
      }

      const existingIdentity = await MiniPlatformIdentityModel.findOne({ appKey, platform, openId }).exec()
      if (!existingIdentity) {
        throw error
      }

      const existingUser = await AppUserModel.findById(existingIdentity.userId).exec()
      if (existingUser) {
        await AppUserModel.deleteOne({ _id: createdUser._id }).exec().catch(() => undefined)
        identity = existingIdentity
        user = existingUser
      } else {
        existingIdentity.userId = createdUser._id
        existingIdentity.miniAppId = miniAppId
        existingIdentity.unionId = unionId
        existingIdentity.lastLoginAt = createdAt
        await existingIdentity.save()
        identity = existingIdentity
        user = createdUser

      }
    }

    shouldPromptProfileCompletion = !isMiniProfileComplete({
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    })
  } else {
    user.appKey = appKey
    user.platform = platform
    user.miniAppId = miniAppId
    user.authProvider = 'wechat-mini-program'
    if (!user.displayName) {
      user.displayName = appConfig.miniAuth.defaultDisplayName
    }
    syncWechatProfile(user, displayName, avatarUrl)
    markLogin(user)
    await user.save()
  }

  if (identity) {
    identity.miniAppId = miniAppId
    identity.unionId = unionId
    identity.lastLoginAt = new Date()
    await identity.save()
  }

  if (user.status !== 'active') {
    throw new Error('Account disabled')
  }

  await ensureDefaultControllableSelections(user._id, user.gender).catch((error) => {
    console.warn('[mini-auth] failed to ensure default controllable selections after wechat login', {
      userId: user._id.toString(),
      error,
    })
  })

  const sessionUser = buildMiniUser(user.toObject() as AppUserLean)
  return {
    token: issueMiniToken(sessionUser),
    user: sessionUser,
    shouldPromptProfileCompletion,
  }
}

export async function miniBindPhone(input: {
  userId: string
  code?: string
  phoneNumber?: string
  purePhoneNumber?: string
  countryCode?: string
  appKey?: string
  platform?: MiniPlatform
  miniAppId?: string
}): Promise<MiniSessionResponse> {
  const user = await AppUserModel.findById(input.userId).exec()
  if (!user) {
    throw new Error('User not found')
  }

  const appKey = normalizeOptionalString(input.appKey) ?? normalizeOptionalString(user.appKey)
  const platform = input.platform ?? user.platform ?? 'wechat'
  const miniAppId = normalizeOptionalString(input.miniAppId) ?? normalizeOptionalString(user.miniAppId)
  if (!appKey) {
    throw new Error('appKey is required')
  }
  if (!miniAppId) {
    throw new Error('miniAppId is required')
  }

  let resolvedPhoneNumber = normalizeOptionalString(input.purePhoneNumber) ?? normalizeOptionalString(input.phoneNumber)
  let resolvedCountryCode = input.countryCode
  const phoneNumber = resolvedPhoneNumber
  if (!phoneNumber) {
    throw new Error('Phone number is required')
  }
  user.phone = phoneNumber
  user.phoneCountryCode = resolvedCountryCode
  user.phoneBoundAt = user.phoneBoundAt ?? new Date()
  user.appKey = appKey
  user.platform = platform
  user.miniAppId = miniAppId
  await user.save()

  const sessionUser = buildMiniUser(user.toObject() as AppUserLean)
  return {
    token: issueMiniToken(sessionUser),
    user: sessionUser,
  }
}

export async function miniGetProfile(userId: string): Promise<MiniSessionResponse> {
  const user = await AppUserModel.findById(userId).lean<AppUserLean>().exec()
  if (!user) {
    throw new Error('User not found')
  }

  return {
    user: buildMiniUser(user),
  }
}

export async function ensureMiniProgramTestUserV2(): Promise<void> {
  const appKey = undefined
  const miniAppId = appKey
  const username = appConfig.miniProgramTestUser.username.trim()
  const password = appConfig.miniProgramTestUser.password
  const displayName = appConfig.miniProgramTestUser.displayName

  if (!username || !password) {
    return
  }

  const existing = await AppUserModel.findOne({ username }).exec()
  if (!existing) {
    await AppUserModel.create({
      miniAppId,
      appKey,
      platform: 'wechat',
      username,
      password: await hashPassword(password),
      authProvider: 'password',
      displayName: displayName || username,
      lastLoginSource: 'mini-test-bootstrap',
      status: 'active',
      contractStatus: 'unsigned',
    })
    return
  }

  let shouldSave = false
  if ((existing.appKey ?? undefined) !== appKey) {
    existing.appKey = appKey
    shouldSave = true
  }
  if ((existing.platform ?? undefined) !== 'wechat') {
    existing.platform = 'wechat'
    shouldSave = true
  }
  if ((existing.miniAppId ?? undefined) !== miniAppId) {
    existing.miniAppId = miniAppId
    shouldSave = true
  }

  if (!existing.password) {
    existing.password = await hashPassword(password)
    shouldSave = true
  } else {
    const passwordMatches = await verifyPassword(password, existing.password)
    if (!passwordMatches) {
      existing.password = await hashPassword(password)
      shouldSave = true
    }
  }

  if (existing.authProvider !== 'password') {
    existing.authProvider = 'password'
    shouldSave = true
  }

  if (existing.status !== 'active') {
    existing.status = 'active'
    shouldSave = true
  }

  if (displayName && existing.displayName !== displayName) {
    existing.displayName = displayName
    shouldSave = true
  }

  if (shouldSave) {
    await existing.save()
  }
}

export async function getMiniProgramTestSessionUser(): Promise<MiniSessionUser | null> {
  const username = appConfig.miniProgramTestUser.username.trim()
  if (!username) {
    return null
  }

  const user = await AppUserModel.findOne({ username }).lean<AppUserLean>().exec()
  if (!user || user.status !== 'active') {
    return null
  }

  return buildMiniUser(user)
}
