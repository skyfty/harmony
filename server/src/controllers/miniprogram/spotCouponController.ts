import type { Context } from 'koa'
import { Types } from 'mongoose'
import {
  SpotCouponError,
  closeCouponCode,
  exchangeScanToken,
  getRewardContext,
  getWalletCoupon,
  listWallet,
  presentCouponCode,
  redeemCoupon,
  reportPointCheckin,
  reportSceneEntry,
  reportScriptEvent,
  resolveScanProof,
} from '@/services/spotCouponService'

function userId(ctx: Context): Types.ObjectId {
  const value = ctx.state.user?.id
  if (!value || !Types.ObjectId.isValid(value)) ctx.throw(401, 'Unauthorized')
  return new Types.ObjectId(value)
}

async function handle(ctx: Context, work: () => Promise<unknown>): Promise<void> {
  try {
    ctx.body = await work()
  } catch (error) {
    if (error instanceof SpotCouponError) {
      ctx.status = error.status
      ctx.body = { code: error.status, message: error.message, data: { reason: error.code } }
      return
    }
    throw error
  }
}

export async function getSpotCouponContextHandler(ctx: Context) {
  await handle(ctx, () => getRewardContext(String(ctx.query.spotId ?? '')))
}

export async function reportSceneEntryHandler(ctx: Context) {
  await handle(ctx, () => reportSceneEntry(userId(ctx), ctx.request.body as any))
}

export async function reportPointCheckinHandler(ctx: Context) {
  await handle(ctx, () => reportPointCheckin(userId(ctx), ctx.request.body as any))
}

export async function reportScriptEventHandler(ctx: Context) {
  await handle(ctx, () => reportScriptEvent(userId(ctx), ctx.request.body as any))
}

export async function listSpotCouponWalletHandler(ctx: Context) {
  await handle(ctx, async () => ({
    coupons: await listWallet(userId(ctx), typeof ctx.query.status === 'string' ? ctx.query.status : undefined),
  }))
}

export async function getSpotCouponWalletItemHandler(ctx: Context) {
  await handle(ctx, () => getWalletCoupon(userId(ctx), (ctx.params as any).id))
}

export async function presentSpotCouponCodeHandler(ctx: Context) {
  await handle(ctx, () =>
    presentCouponCode(
      userId(ctx),
      (ctx.params as any).id,
      typeof ctx.request.body?.sessionId === 'string' ? ctx.request.body.sessionId : undefined,
    ),
  )
}

export async function closeSpotCouponCodeHandler(ctx: Context) {
  await handle(ctx, async () => {
    await closeCouponCode(userId(ctx), (ctx.params as any).id)
    return { closed: true }
  })
}

export async function exchangeSpotCouponScanHandler(ctx: Context) {
  await handle(ctx, () => exchangeScanToken(userId(ctx), String(ctx.request.body?.token ?? '')))
}

export async function resolveSpotCouponScanHandler(ctx: Context) {
  await handle(ctx, () => resolveScanProof(userId(ctx), String(ctx.request.body?.proofCode ?? '')))
}

export async function redeemSpotCouponHandler(ctx: Context) {
  await handle(ctx, () => redeemCoupon(userId(ctx), ctx.request.body as any))
}
