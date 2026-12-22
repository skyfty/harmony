import Router from 'koa-router'
import { requireAdminAuth, requireMiniAuth } from '@/middleware/authDomains'
import {
  createCouponType,
  createManagedCoupon,
  deleteCouponType,
  deleteManagedCoupon,
  getSpotCouponConfig,
  listCouponTypes,
  listIssuedCoupons,
  listCouponOptions,
  listManagedCoupons,
  saveSpotCouponConfig,
  updateCouponType,
  updateManagedCoupon,
} from '@/controllers/admin/couponManagementController'
import {
  closeSpotCouponCodeHandler,
  exchangeSpotCouponScanHandler,
  getSpotCouponContextHandler,
  getSpotCouponWalletItemHandler,
  listSpotCouponWalletHandler,
  presentSpotCouponCodeHandler,
  redeemSpotCouponHandler,
  reportPointCheckinHandler,
  reportSceneEntryHandler,
  reportScriptEventHandler,
  resolveSpotCouponScanHandler,
} from '@/controllers/miniprogram/spotCouponController'

const adminCoupons = new Router({ prefix: '/api/admin' })
adminCoupons.use(requireAdminAuth)
adminCoupons.get('/coupon-types', listCouponTypes)
adminCoupons.post('/coupon-types', createCouponType)
adminCoupons.put('/coupon-types/:id', updateCouponType)
adminCoupons.delete('/coupon-types/:id', deleteCouponType)
adminCoupons.get('/coupons', listManagedCoupons)
adminCoupons.get('/coupons/options', listCouponOptions)
adminCoupons.get('/coupons/issued', listIssuedCoupons)
adminCoupons.post('/coupons', createManagedCoupon)
adminCoupons.put('/coupons/:id', updateManagedCoupon)
adminCoupons.delete('/coupons/:id', deleteManagedCoupon)
adminCoupons.get('/scene-spots/:id/rewards', getSpotCouponConfig)
adminCoupons.put('/scene-spots/:id/rewards', saveSpotCouponConfig)

const miniSpotCoupons = new Router({ prefix: '/api/mini/rewards' })
miniSpotCoupons.use(requireMiniAuth)
miniSpotCoupons.get('/context', getSpotCouponContextHandler)
miniSpotCoupons.post('/events/entry', reportSceneEntryHandler)
miniSpotCoupons.post('/events/points', reportPointCheckinHandler)
miniSpotCoupons.post('/events/named', reportScriptEventHandler)
miniSpotCoupons.get('/wallet', listSpotCouponWalletHandler)
miniSpotCoupons.get('/wallet/:id', getSpotCouponWalletItemHandler)
miniSpotCoupons.post('/wallet/:id/code', presentSpotCouponCodeHandler)
miniSpotCoupons.delete('/wallet/:id/code', closeSpotCouponCodeHandler)
miniSpotCoupons.post('/scan/exchange', exchangeSpotCouponScanHandler)
miniSpotCoupons.post('/scan/resolve', resolveSpotCouponScanHandler)
miniSpotCoupons.post('/redemptions', redeemSpotCouponHandler)

export { adminCoupons, miniSpotCoupons }
