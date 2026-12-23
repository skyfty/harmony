import assert from 'node:assert/strict'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import {
  ALL_CHECKINS_EVENT_ID,
  REWARD_CATALOG_VERSION,
  pointEventId,
  scriptEventId,
  type PublishedRewardCatalog,
} from '@harmony/schema/rewardCatalog'
import { CouponModel } from '@/models/Coupon'
import { CouponTypeModel } from '@/models/CouponType'
import { SceneModel } from '@/models/Scene'
import { SceneSpotModel } from '@/models/SceneSpot'
import { SpotCouponConfigModel } from '@/models/SpotCoupon'
import { UserCouponModel } from '@/models/UserCoupon'
import {
  exchangeScanToken,
  getWalletCoupon,
  listWallet,
  presentCouponCode,
  redeemCoupon,
  reportPointCheckin,
  reportSceneEntry,
  reportScriptEvent,
  resolveScanProof,
} from '@/services/spotCouponService'

const mongod = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } })
let stopping = false
process.on('uncaughtException', (error) => {
  if (stopping && error.name === 'MongoNetworkError') return
  throw error
})
process.on('unhandledRejection', (error: any) => {
  if (stopping && error?.name === 'MongoNetworkError') return
  throw error
})

function catalog(version: number, points: Array<[string, string]>): PublishedRewardCatalog {
  return {
    version: REWARD_CATALOG_VERSION,
    packageVersion: version,
    generatedAt: new Date().toISOString(),
    allCheckinsEventId: ALL_CHECKINS_EVENT_ID,
    scenes: [{
      sceneId: 'scene-demo',
      sceneName: '演示场景',
      points: points.map(([nodeId, nodeName]) => ({ eventId: pointEventId(nodeId), nodeId, nodeName })),
      scripts: [{ eventId: scriptEventId('reach-summit'), behaviorId: 'reach-summit', nodeId: 'sign', nodeName: '山顶标识', name: '抵达山顶' }],
    }],
  }
}

try {
  await mongoose.connect(mongod.getUri())
  const type = await CouponTypeModel.create({ name: '体验券', code: 'experience', enabled: true })
  const makeCoupon = (title: string, stockLimit: number, validUntil = new Date(Date.now() + 86_400_000)) =>
    CouponModel.create({ typeId: type._id, title, description: `${title}说明`, validUntil, stockLimit, isVisible: true, usageRules: { 每人限用: 1 } })
  const couponA = await makeCoupon('进入礼', 1)
  const couponB = await makeCoupon('单点礼', 2)
  const couponC = await makeCoupon('全部完成礼', 1)
  const couponD = await makeCoupon('山顶礼一', 1)
  const couponE = await makeCoupon('山顶礼二', 1)
  const couponF = await makeCoupon('新增点礼', 2)
  const packageId = new Types.ObjectId()
  await SceneModel.create({
    _id: packageId,
    name: '演示发布包',
    fileKey: 'demo.zip',
    fileUrl: '/demo.zip',
    fileSize: 1,
    publishedByType: 'Admin',
    metadata: { rewardCatalog: catalog(1, [['p1', '一号点'], ['p2', '二号点']]) },
  })
  const spot = await SceneSpotModel.create({
    sceneId: packageId,
    category: new Types.ObjectId(),
    title: '演示景点',
    coverImage: 'local-demo',
    description: '本地卡券集成测试景点',
  })
  await SpotCouponConfigModel.create({
    spotId: spot._id,
    packageId,
    catalogVersion: 1,
    directCouponIds: [couponA._id],
    eventBindings: [
      { eventId: ALL_CHECKINS_EVENT_ID, kind: 'all-checkins', displayName: '全部打卡完成', couponIds: [couponB._id, couponC._id], activeInCurrentPackage: true },
      { eventId: scriptEventId('reach-summit'), kind: 'script', displayName: '抵达山顶', couponIds: [couponD._id, couponE._id], activeInCurrentPackage: true },
    ],
  })
  const user1 = new Types.ObjectId()
  const user2 = new Types.ObjectId()
  const user3 = new Types.ObjectId()
  const user4 = new Types.ObjectId()
  const user5 = new Types.ObjectId()
  const spotId = String(spot._id)
  const packageKey = String(packageId)

  const entry1 = await reportSceneEntry(user1, { spotId, packageId: packageKey, operationId: 'entry-user1-0001' })
  assert.equal(entry1.awarded[0]?.title, '进入礼')
  const entryReplay = await reportSceneEntry(user1, { spotId, packageId: packageKey, operationId: 'entry-user1-0001' })
  assert.deepEqual(entryReplay, entry1)
  const entryAgain = await reportSceneEntry(user1, { spotId, packageId: packageKey, operationId: 'entry-user1-0002' })
  assert.equal(entryAgain.awarded.length, 0)

  const point1 = await reportPointCheckin(user1, {
    spotId, packageId: packageKey, eventId: pointEventId('p1'), nodeId: 'p1', operationId: 'point-user1-p1-0001',
  })
  assert.equal(point1.awarded.length, 0)
  const repeatedPoint = await reportPointCheckin(user1, {
    spotId, packageId: packageKey, eventId: pointEventId('p1'), nodeId: 'p1', operationId: 'point-user1-p1-0002',
  })
  assert.equal(repeatedPoint.awarded.length, 0)
  const point2 = await reportPointCheckin(user1, {
    spotId, packageId: packageKey, eventId: pointEventId('p2'), nodeId: 'p2', operationId: 'point-user1-p2-0001',
  })
  assert.deepEqual(point2.awarded.map((item) => item.title), ['单点礼', '全部完成礼'])

  const script1 = await reportScriptEvent(user1, {
    spotId, packageId: packageKey, eventId: scriptEventId('reach-summit'), operationId: 'script-user1-0001',
  })
  assert.deepEqual(script1.awarded.map((item) => item.title), ['山顶礼一', '山顶礼二'])
  const scriptAgain = await reportScriptEvent(user1, {
    spotId, packageId: packageKey, eventId: scriptEventId('reach-summit'), operationId: 'script-user1-0002',
  })
  assert.equal(scriptAgain.awarded.length, 0)

  const entry2 = await reportSceneEntry(user2, { spotId, packageId: packageKey, operationId: 'entry-user2-0001' })
  assert.equal(entry2.awarded.length, 0)
  assert.equal(entry2.failed[0]?.reason, 'sold-out')
  await reportPointCheckin(user2, {
    spotId, packageId: packageKey, eventId: pointEventId('p1'), nodeId: 'p1', operationId: 'point-user2-p1-0001',
  })
  const point2User2 = await reportPointCheckin(user2, {
    spotId, packageId: packageKey, eventId: pointEventId('p2'), nodeId: 'p2', operationId: 'point-user2-p2-0001',
  })
  assert.equal(point2User2.awarded.some((item) => item.title === '单点礼'), true)
  assert.equal(point2User2.failed.some((item) => item.title === '全部完成礼' && item.reason === 'sold-out'), true)
  assert.equal((await CouponModel.findById(couponC._id))?.grantedCount, 1)

  // Configurations saved by the broken admin serializer omitted this flag.
  // The reward reader must still honor the configured binding.
  await SpotCouponConfigModel.updateOne(
    { spotId: spot._id },
    { $unset: { 'eventBindings.0.activeInCurrentPackage': 1 } },
  )
  const malformedConfig = await SpotCouponConfigModel.findOne({ spotId: spot._id }).lean()
  assert.equal(malformedConfig?.eventBindings[0]?.activeInCurrentPackage, undefined)
  await CouponModel.updateOne({ _id: couponC._id }, { $inc: { stockLimit: 1 } })
  await reportPointCheckin(user5, {
    spotId, packageId: packageKey, eventId: pointEventId('p1'), nodeId: 'p1', operationId: 'point-user5-p1-0001',
  })
  const repairedCompletion = await reportPointCheckin(user5, {
    spotId, packageId: packageKey, eventId: pointEventId('p2'), nodeId: 'p2', operationId: 'point-user5-p2-0001',
  })
  assert.equal(repairedCompletion.awarded.some((item) => item.title === '全部完成礼'), true)
  await SpotCouponConfigModel.updateOne(
    { spotId: spot._id },
    { $set: { 'eventBindings.0.activeInCurrentPackage': true } },
  )

  await reportScriptEvent(user2, { spotId, packageId: packageKey, eventId: scriptEventId('reach-summit'), operationId: 'script-user2-0001' })
  await CouponModel.updateOne({ _id: couponE._id }, { $set: { stockLimit: 2 } })
  const scriptAfterRestock = await reportScriptEvent(user2, {
    spotId, packageId: packageKey, eventId: scriptEventId('reach-summit'), operationId: 'script-user2-0002',
  })
  assert.equal(scriptAfterRestock.awarded.some((item) => item.couponId === String(couponE._id)), true)
  assert.equal((await CouponModel.findById(couponE._id))?.grantedCount, 2)

  await CouponModel.updateOne({ _id: couponA._id }, { $set: { title: '新版进入礼', stockLimit: 2 } })
  const oldA = await UserCouponModel.findOne({ userId: user1, couponId: couponA._id }).lean()
  assert.equal(oldA?.snapshot?.title, '进入礼')
  const entry3 = await reportSceneEntry(user3, { spotId, packageId: packageKey, operationId: 'entry-user3-0001' })
  assert.equal(entry3.awarded[0]?.title, '新版进入礼')

  // Republishing adds a point. Lifetime completion and already-owned coupons
  // remain stable; only bindings whose stable IDs survive are used.
  await SceneModel.updateOne({ _id: packageId }, { $set: { metadata: { rewardCatalog: catalog(2, [['p1', '一号点'], ['p2', '二号点'], ['p3', '三号点']]) } } })
  await SpotCouponConfigModel.updateOne({ spotId: spot._id }, {
    $set: { catalogVersion: 2 },
  })
  const newPointForOldUser = await reportPointCheckin(user1, {
    spotId, packageId: packageKey, eventId: pointEventId('p3'), nodeId: 'p3', operationId: 'point-user1-p3-0001',
  })
  assert.equal(newPointForOldUser.awarded.some((item) => item.couponId === String(couponC._id)), false)
  assert.equal(await UserCouponModel.countDocuments({ userId: user1, couponId: couponC._id }), 1)

  const ownerCode = await presentCouponCode(user1, String(oldA?._id))
  await assert.rejects(() => exchangeScanToken(user1, ownerCode.token), /自己/)
  const exchanged = await exchangeScanToken(user2, ownerCode.token)
  const preview = await resolveScanProof(user2, exchanged.proofCode)
  assert.equal(preview.coupon.title, '进入礼')
  const redeemed = await redeemCoupon(user2, { operationId: 'redeem-user2-0001', proofCode: exchanged.proofCode })
  assert.equal(redeemed.redeemed, true)
  const redeemedAgain = await redeemCoupon(user2, { operationId: 'redeem-user2-0001', proofCode: exchanged.proofCode })
  assert.deepEqual(redeemedAgain, redeemed)
  await assert.rejects(
    () => redeemCoupon(user4, { operationId: 'redeem-user4-0001', proofCode: exchanged.proofCode }),
    /核销|过期|不可/,
  )
  assert.equal((await getWalletCoupon(user1, String(oldA?._id))).status, 'used')
  assert.ok((await listWallet(user1)).some((item) => item.title === '进入礼'))

  console.log('spot coupon integration checks passed')
} finally {
  stopping = true
  await mongoose.disconnect()
  await new Promise((resolve) => setTimeout(resolve, 300))
  await mongod.stop()
}
