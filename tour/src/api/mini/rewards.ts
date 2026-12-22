import type {
  RewardReportFailure,
  RewardReportResult,
} from '@harmony/schema/rewardProtocol'
import { MiniApiError, miniRequest } from '@harmony/utils'
import { ensureMiniAuth } from './session'

export type WalletCoupon = {
  id: string
  couponId: string
  title: string
  description: string
  type: { id: string; name: string; code: string; iconUrl: string } | null
  usageRules: Record<string, unknown> | null
  status: 'unused' | 'expired' | 'used'
  claimedAt: string
  expiresAt: string
  usedAt: string | null
}

export type CodePresentation = {
  sessionId: string
  token: string
  scanUrl: string
  expiresAt: string
  status: WalletCoupon['status']
}

export type RewardRuntimeContext = {
  spotId: string
  packageId: string
  packageVersion: number
  catalogVersion: number
  events: Array<{
    eventId: string
    kind: 'point' | 'all-checkins' | 'script'
    displayName: string
    active: boolean
  }>
}

export type RedemptionPreview = {
  proofCode: string
  expiresAt: string
  coupon: {
    id: string
    title: string
    description: string
    typeName: string
    expiresAt: string
  }
}

export type RedemptionResult = {
  operationId: string
  redeemed: boolean
  couponId: string
  redeemedAt: string
}

export function getRewardRuntimeContext(spotId: string): Promise<RewardRuntimeContext | null> {
  return ensureMiniAuth().then(() => miniRequest('/rewards/context', { query: { spotId } }))
}

export function reportRewardEntry(body: Record<string, unknown>): Promise<RewardReportResult> {
  return ensureMiniAuth().then(() => miniRequest('/rewards/events/entry', { method: 'POST', body }))
}

export function reportRewardPoint(body: Record<string, unknown>): Promise<RewardReportResult> {
  return ensureMiniAuth().then(() => miniRequest('/rewards/events/points', { method: 'POST', body }))
}

export function reportRewardScript(body: Record<string, unknown>): Promise<RewardReportResult> {
  return ensureMiniAuth().then(() => miniRequest('/rewards/events/named', { method: 'POST', body }))
}

export async function listRewardWallet(status?: WalletCoupon['status']): Promise<WalletCoupon[]> {
  await ensureMiniAuth()
  const response = await miniRequest<{ coupons: WalletCoupon[] }>('/rewards/wallet', {
    query: status ? { status } : undefined,
  })
  return response.coupons ?? []
}

export function getRewardWalletCoupon(id: string): Promise<WalletCoupon> {
  return ensureMiniAuth().then(() => miniRequest(`/rewards/wallet/${encodeURIComponent(id)}`))
}

export function presentRewardCode(id: string, sessionId?: string): Promise<CodePresentation> {
  return ensureMiniAuth().then(() =>
    miniRequest(`/rewards/wallet/${encodeURIComponent(id)}/code`, {
      method: 'POST',
      body: sessionId ? { sessionId } : {},
    }),
  )
}

export function closeRewardCode(id: string): Promise<void> {
  return ensureMiniAuth().then(() =>
    miniRequest(`/rewards/wallet/${encodeURIComponent(id)}/code`, { method: 'DELETE' }),
  )
}

export function exchangeRewardScanToken(token: string): Promise<{ proofCode: string; expiresAt: string }> {
  return ensureMiniAuth().then(() =>
    miniRequest('/rewards/scan/exchange', { method: 'POST', body: { token } }),
  )
}

export function resolveRewardScan(proofCode: string): Promise<RedemptionPreview> {
  return ensureMiniAuth().then(() =>
    miniRequest('/rewards/scan/resolve', { method: 'POST', body: { proofCode } }),
  )
}

export function redeemRewardCoupon(body: { operationId: string; proofCode: string }): Promise<RedemptionResult> {
  return ensureMiniAuth().then(() => miniRequest('/rewards/redemptions', { method: 'POST', body }))
}

export function rewardFailureFromError(error: unknown): RewardReportFailure {
  if (error instanceof MiniApiError) {
    return {
      accepted: false,
      reason: error.kind === 'auth' ? 'unauthorized' : error.kind === 'network' ? 'network' : 'server',
      message: error.message,
    }
  }
  return {
    accepted: false,
    reason: 'server',
    message: error instanceof Error ? error.message : '上报失败，请稍后重试',
  }
}
