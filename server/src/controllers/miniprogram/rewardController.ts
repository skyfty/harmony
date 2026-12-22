import type { Context } from 'koa'
import { createHash, randomBytes } from 'node:crypto'
import { Types } from 'mongoose'
import { RewardStaffModel } from '@/models/Reward'
import {
  RewardError,
  closeCodeSession,
  exchangeScanToken,
  getActiveRewardContext,
  getStaffContext,
  getWalletCoupon,
  listWallet,
  presentCouponCode,
  redeemCoupon,
  reportCheckIn,
  reportNamedEvent,
  resolveScanProof,
} from '@/services/rewardService'

function userId(ctx: Context): Types.ObjectId {
  const value = ctx.state.user?.id
  if (!value || !Types.ObjectId.isValid(value)) ctx.throw(401, 'Unauthorized')
  return new Types.ObjectId(value)
}

async function handle(ctx: Context, work: () => Promise<unknown>): Promise<void> {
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

export async function reportCheckinHandler(ctx: Context) {
  await handle(ctx, () => reportCheckIn(userId(ctx), ctx.request.body as any))
}

export async function reportNamedEventHandler(ctx: Context) {
  await handle(ctx, () => reportNamedEvent(userId(ctx), ctx.request.body as any))
}

export async function listRewardWalletHandler(ctx: Context) {
  await handle(ctx, async () => ({
    coupons: await listWallet(userId(ctx), typeof ctx.query.status === 'string' ? ctx.query.status : undefined),
  }))
}

export async function getRewardWalletCouponHandler(ctx: Context) {
  await handle(ctx, () => getWalletCoupon(userId(ctx), (ctx.params as any).id))
}

export async function presentRewardCodeHandler(ctx: Context) {
  await handle(ctx, () =>
    presentCouponCode(
      userId(ctx),
      (ctx.params as any).id,
      typeof ctx.request.body?.sessionId === 'string' ? ctx.request.body.sessionId : undefined,
    ),
  )
}

export async function closeRewardCodeHandler(ctx: Context) {
  await handle(ctx, async () => {
    await closeCodeSession(userId(ctx), (ctx.params as any).id)
    return { closed: true }
  })
}

export async function getRewardStaffHandler(ctx: Context) {
  await handle(ctx, () => getStaffContext(userId(ctx)))
}

export async function getRewardRuntimeContextHandler(ctx: Context) {
  await handle(ctx, () => getActiveRewardContext(String(ctx.query.spotId ?? '')))
}

export async function exchangeRewardScanTokenHandler(ctx: Context) {
  await handle(ctx, () => exchangeScanToken(userId(ctx), String(ctx.request.body?.token ?? '')))
}

export async function resolveRewardScanHandler(ctx: Context) {
  await handle(ctx, () => resolveScanProof(userId(ctx), String(ctx.request.body?.proofCode ?? '')))
}

export async function redeemRewardCouponHandler(ctx: Context) {
  await handle(ctx, () => redeemCoupon(userId(ctx), ctx.request.body as any))
}

export async function bindRewardStaffHandler(ctx: Context) {
  await handle(ctx, async () => {
    const uid = userId(ctx)
    const raw = typeof ctx.request.body?.inviteToken === 'string' ? ctx.request.body.inviteToken.trim() : ''
    if (!raw) throw new RewardError(400, 'invalid_invite', '邀请码不能为空')
    const tokenHash = createHash('sha256').update(raw).digest('hex')
    const staff = await RewardStaffModel.findOne({
      inviteTokenHash: tokenHash,
      status: 'invited',
      inviteExpiresAt: { $gt: new Date() },
    })
    if (!staff) throw new RewardError(400, 'invalid_invite', '邀请已失效')
    await RewardStaffModel.updateOne(
      { _id: staff._id, status: 'invited' },
      {
        $set: { boundUserId: uid, status: 'active' },
        $unset: { inviteTokenHash: 1, inviteExpiresAt: 1 },
      },
    )
    return { bound: true, staffId: String(staff._id), name: staff.name }
  })
}

export function createStaffInviteToken(): string {
  return randomBytes(24).toString('base64url')
}
