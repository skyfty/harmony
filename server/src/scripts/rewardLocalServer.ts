/**
 * Ephemeral local environment for the simplified spot-coupon flow. It boots
 * the normal server against a real MongoDB replica set so transactions work.
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server'

const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } })
process.env.MONGODB_URI = mongo.getUri('harmony-spot-coupons-local')
process.env.REWARD_SCAN_BRIDGE_URL ||= 'http://localhost:8092/#/pages/rewards/scan-bridge'

await import('../index')
const mongoose = (await import('mongoose')).default
for (let attempt = 0; attempt < 100 && mongoose.connection.readyState !== 1; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 100))
}

const { Types } = await import('mongoose')
const { ALL_CHECKINS_EVENT_ID, REWARD_CATALOG_VERSION, pointEventId } = await import('@harmony/schema/rewardCatalog')
const { CouponModel } = await import('@/models/Coupon')
const { CouponTypeModel } = await import('@/models/CouponType')
const { MiniAppModel } = await import('@/models/MiniApp')
const { MiniAppPlatformConfigModel } = await import('@/models/MiniAppPlatformConfig')
const { SceneModel } = await import('@/models/Scene')
const { SceneSpotModel } = await import('@/models/SceneSpot')
const { SpotCouponConfigModel } = await import('@/models/SpotCoupon')
const { getMiniProgramTestSessionUser } = await import('@/services/miniAuthService')
const { reportPointCheckin, reportSceneEntry } = await import('@/services/spotCouponService')

const LOCAL_TOUR_APP_KEY = 'wxbee5b017bdf26cc1'
if (!(await MiniAppModel.exists({ appKey: LOCAL_TOUR_APP_KEY }))) {
  await MiniAppModel.create({
    appKey: LOCAL_TOUR_APP_KEY,
    appType: 'tour',
    name: '本地 tour 调试',
    enabled: true,
    isDefault: true,
    branding: { appName: 'Harmony Tour 本地调试', logoUrl: '', themeColor: '#1677ff' },
    runtimeConfig: {
      features: { scenery: true, locationPicker: false, albumSave: true, avatarSelection: false },
      values: {},
    },
  })
}
if (!(await MiniAppPlatformConfigModel.exists({ appKey: LOCAL_TOUR_APP_KEY, platform: 'wechat' }))) {
  await MiniAppPlatformConfigModel.create({
    appKey: LOCAL_TOUR_APP_KEY,
    platform: 'wechat',
    enabled: true,
    appId: 'local-test-appid',
    loginConfig: { enabled: true, scopes: [] },
    paymentConfig: { enabled: false, channel: 'wechat' },
    shareConfig: { enabled: true },
    privacyConfig: { enabled: true, requireConsentBeforeUse: false },
    updateConfig: { enabled: false, promptMode: 'none' },
    navigateConfig: { enabled: true },
  })
}

if (!(await CouponTypeModel.exists({ code: 'ticket' }))) {
  const type = await CouponTypeModel.create({ name: '门票', code: 'ticket', sort: 10, enabled: true })
  const makeCoupon = (title: string, description: string, stockLimit: number) => CouponModel.create({
    typeId: type._id,
    title,
    description,
    validUntil: new Date(Date.now() + 30 * 86_400_000),
    stockLimit,
    isVisible: true,
    usageRules: { 每人限用: 1 },
  })
  const entryCoupon = await makeCoupon('进入景点礼', '打开三维场景即可领取，可在任意地点出示动态码核销。', 100)
  const allCoupon = await makeCoupon('全部打卡完成礼', '完成整个发布包全部打卡点后获得。', 20)
  const packageId = new Types.ObjectId()
  await SceneModel.create({
    _id: packageId,
    name: '本地演示发布包',
    fileKey: 'local-demo.zip',
    fileUrl: '/local-demo.zip',
    fileSize: 1,
    publishedByType: 'Admin',
    metadata: {
      rewardCatalog: {
        version: REWARD_CATALOG_VERSION,
        packageVersion: 1,
        generatedAt: new Date().toISOString(),
        allCheckinsEventId: ALL_CHECKINS_EVENT_ID,
        scenes: [{
          sceneId: 'demo-scene',
          sceneName: '演示三维场景',
          points: [
            { eventId: pointEventId('point-1'), nodeId: 'point-1', nodeName: '观景台' },
            { eventId: pointEventId('point-2'), nodeId: 'point-2', nodeName: '山顶' },
          ],
          scripts: [],
        }],
      },
    },
  })
  const spot = await SceneSpotModel.create({
    sceneId: packageId,
    category: new Types.ObjectId(),
    title: '本地演示景点',
    coverImage: 'local-demo',
    description: '用于验证进入赠券、事件发券和扫码核销的本地景点',
  })
  await SpotCouponConfigModel.create({
    spotId: spot._id,
    packageId,
    catalogVersion: 1,
    directCouponIds: [entryCoupon._id],
    eventBindings: [
      { eventId: ALL_CHECKINS_EVENT_ID, kind: 'all-checkins', displayName: '全部打卡完成', couponIds: [allCoupon._id], activeInCurrentPackage: true },
    ],
  })
  let testUser: Awaited<ReturnType<typeof getMiniProgramTestSessionUser>> = null
  for (let attempt = 0; attempt < 50 && !testUser; attempt += 1) {
    testUser = await getMiniProgramTestSessionUser()
    if (!testUser) await new Promise((resolve) => setTimeout(resolve, 100))
  }
  if (testUser) {
    const input = { spotId: String(spot._id), packageId: String(packageId) }
    const testUserId = new Types.ObjectId(testUser.id)
    await reportSceneEntry(testUserId, { ...input, operationId: 'local-dev-entry-0001' })
    await reportPointCheckin(testUserId, {
      ...input,
      eventId: pointEventId('point-1'),
      nodeId: 'point-1',
      operationId: 'local-dev-point-0001',
    })
    await reportPointCheckin(testUserId, {
      ...input,
      eventId: pointEventId('point-2'),
      nodeId: 'point-2',
      operationId: 'local-dev-point-0002',
    })
  }
  console.log('[spot-coupons-dev] seeded local demo', {
    spotId: String(spot._id),
    packageId: String(packageId),
  })
}

const stop = async () => {
  await mongoose.disconnect().catch(() => undefined)
  await new Promise((resolve) => setTimeout(resolve, 300))
  await mongo.stop().catch(() => undefined)
  process.exit(0)
}
process.once('SIGINT', () => void stop())
process.once('SIGTERM', () => void stop())
