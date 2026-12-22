import type {
  RewardAwardFailure,
  RewardAwardView,
  RewardReportFailure,
  RewardReportResult,
} from '@harmony/schema/rewardProtocol'
import { MiniApiError, miniRequest } from '@harmony/utils'
import { ensureMiniAuth } from './session'

export type WalletCoupon = {
  id: string
  title: string
  description: string
  conditions: string
  iconUrl: string | null
  status: 'not-started' | 'unused' | 'expired' | 'redeemed' | 'revoked'
  grantedAt: string
  expiresAt: string
  redeemedAt: string | null
  revokedAt: string | null
  revokeReason: string | null
  storeIds: string[]
}

export type CodePresentation = {
  sessionId: string
  token: string
  scanUrl: string
  expiresAt: string
  status: WalletCoupon['status']
}

export type StaffContext = {
  eligible: boolean
  staffId?: string
  name?: string
  stores: Array<{ id: string; organizationId: string; name: string }>
}

export type RedemptionPreview = {
  proofCode: string
  expiresAt: string
  coupon: Pick<WalletCoupon, 'id' | 'title' | 'description' | 'conditions' | 'expiresAt'>
  allowedStores: Array<{ id: string; name: string }>
}

export type RedemptionResult = {
  operationId: string
  redeemed: boolean
  couponId: string
  redeemedAt: string
  storeName: string
}

export async function listRewardWallet(status?: WalletCoupon['status']): Promise<WalletCoupon[]> {
  await ensureMiniAuth()
  const response = await miniRequest<{ coupons: WalletCoupon[] }>('/rewards/wallet', {
    query: status ? { status } : undefined,
  })
  return response.coupons ?? []
}

export type RewardRuntimeContext = {
  spotId: string
  sceneVersionId: string
  version: number
  checkinPointIds: string[]
  namedEvents: Array<{ key: string; name: string }>
}

export function getRewardRuntimeContext(spotId: string): Promise<RewardRuntimeContext | null> {
  return ensureMiniAuth().then(() =>
    miniRequest<RewardRuntimeContext | null>('/rewards/context', { query: { spotId } }),
  )
}

export function getRewardWalletCoupon(id: string): Promise<WalletCoupon> {
  return ensureMiniAuth().then(() => miniRequest<WalletCoupon>(`/rewards/wallet/${encodeURIComponent(id)}`))
}

export function presentRewardCode(id: string, sessionId?: string): Promise<CodePresentation> {
  return ensureMiniAuth().then(() =>
    miniRequest<CodePresentation>(`/rewards/wallet/${encodeURIComponent(id)}/code`, {
      method: 'POST',
      body: sessionId ? { sessionId } : {},
    }),
  )
}

export function closeRewardCode(id: string): Promise<void> {
  return ensureMiniAuth().then(() =>
    miniRequest<void>(`/rewards/wallet/${encodeURIComponent(id)}/code`, { method: 'DELETE' }),
  )
}

export function reportRewardCheckin(body: Record<string, unknown>): Promise<RewardReportResult> {
  return ensureMiniAuth().then(() =>
    miniRequest<RewardReportResult>('/rewards/events/checkins', { method: 'POST', body }),
  )
}

export function reportNamedRewardEvent(body: Record<string, unknown>): Promise<RewardReportResult> {
  return ensureMiniAuth().then(() =>
    miniRequest<RewardReportResult>('/rewards/events/named', { method: 'POST', body }),
  )
}

export function getRewardStaffContext(): Promise<StaffContext> {
  return ensureMiniAuth().then(() => miniRequest<StaffContext>('/rewards/staff/me'))
}

export function bindRewardStaff(inviteToken: string): Promise<{ bound: true; staffId: string; name: string }> {
  return ensureMiniAuth().then(() =>
    miniRequest('/rewards/staff/bind', { method: 'POST', body: { inviteToken } }),
  )
}

export function exchangeRewardScanToken(token: string) {
  return ensureMiniAuth().then(() =>
    miniRequest<{ staff: StaffContext; proofCode: string; expiresAt: string }>('/rewards/scan/exchange', {
      method: 'POST',
      body: { token },
    }),
  )
}

export function resolveRewardScan(proofCode: string): Promise<RedemptionPreview> {
  return ensureMiniAuth().then(() =>
    miniRequest<RedemptionPreview>('/rewards/scan/resolve', { method: 'POST', body: { proofCode } }),
  )
}

export function redeemRewardCoupon(body: {
  operationId: string
  proofCode: string
  storeId: string
}): Promise<RedemptionResult> {
  return ensureMiniAuth().then(() =>
    miniRequest<RedemptionResult>('/rewards/redemptions', { method: 'POST', body }),
  )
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

export type { RewardAwardFailure, RewardAwardView }
