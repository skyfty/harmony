import Router from 'koa-router'
import { requireAdminAuth, requireMiniAuth } from '@/middleware/authDomains'
import {
  bindRewardStaffHandler,
  closeRewardCodeHandler,
  exchangeRewardScanTokenHandler,
  getRewardStaffHandler,
  getRewardRuntimeContextHandler,
  getRewardWalletCouponHandler,
  listRewardWalletHandler,
  presentRewardCodeHandler,
  redeemRewardCouponHandler,
  reportCheckinHandler,
  reportNamedEventHandler,
  resolveRewardScanHandler,
} from '@/controllers/miniprogram/rewardController'
import {
  createRewardCouponDefinitionVersion,
  createRewardOrganization,
  createRewardProgram,
  createRewardRule,
  createRewardSpot,
  createRewardStaff,
  createRewardStore,
  getRewardAdminBootstrap,
  listRewardOwnedCoupons,
  publishRewardScene,
  retryRewardSceneSettlement,
  revokeRewardOwnedCoupon,
  setRewardProgramStatus,
  setRewardRuleStatus,
  setRewardSpotPool,
  setRewardStaffAssignment,
  setRewardStaffStatus,
} from '@/controllers/admin/rewardController'

const miniRewards = new Router({ prefix: '/api/mini/rewards' })
miniRewards.use(requireMiniAuth)
miniRewards.post('/events/checkins', reportCheckinHandler)
miniRewards.post('/events/named', reportNamedEventHandler)
miniRewards.get('/wallet', listRewardWalletHandler)
miniRewards.get('/wallet/:id', getRewardWalletCouponHandler)
miniRewards.post('/wallet/:id/code', presentRewardCodeHandler)
miniRewards.delete('/wallet/:id/code', closeRewardCodeHandler)
miniRewards.get('/staff/me', getRewardStaffHandler)
miniRewards.get('/context', getRewardRuntimeContextHandler)
miniRewards.post('/staff/bind', bindRewardStaffHandler)
miniRewards.post('/scan/exchange', exchangeRewardScanTokenHandler)
miniRewards.post('/scan/resolve', resolveRewardScanHandler)
miniRewards.post('/redemptions', redeemRewardCouponHandler)

const adminRewards = new Router({ prefix: '/api/admin/rewards' })
adminRewards.use(requireAdminAuth)
adminRewards.get('/bootstrap', getRewardAdminBootstrap)
adminRewards.post('/organizations', createRewardOrganization)
adminRewards.post('/spots', createRewardSpot)
adminRewards.put('/spots/:id/pool', setRewardSpotPool)
adminRewards.post('/stores', createRewardStore)
adminRewards.post('/coupon-definitions/versions', createRewardCouponDefinitionVersion)
adminRewards.post('/programs', createRewardProgram)
adminRewards.post('/programs/:id/status', setRewardProgramStatus)
adminRewards.post('/rules', createRewardRule)
adminRewards.post('/rules/:id/status', setRewardRuleStatus)
adminRewards.post('/scenes/publish', publishRewardScene)
adminRewards.post('/scenes/:id/settle', retryRewardSceneSettlement)
adminRewards.post('/staff', createRewardStaff)
adminRewards.put('/staff/:id/assignment', setRewardStaffAssignment)
adminRewards.post('/staff/:id/status', setRewardStaffStatus)
adminRewards.get('/coupons', listRewardOwnedCoupons)
adminRewards.post('/coupons/:id/revoke', revokeRewardOwnedCoupon)

export { miniRewards, adminRewards }
