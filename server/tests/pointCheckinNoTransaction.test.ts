import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import {
  ALL_CHECKINS_EVENT_ID,
  REWARD_CATALOG_VERSION,
  pointEventId,
} from '@harmony/schema/rewardCatalog'
import { CouponModel } from '../src/models/Coupon'
import { CouponTypeModel } from '../src/models/CouponType'
import { SceneModel } from '../src/models/Scene'
import { SceneSpotModel } from '../src/models/SceneSpot'
import {
  SpotCompletionFactModel,
  SpotCouponConfigModel,
  SpotPointFactModel,
  SpotRewardGrantRecordModel,
} from '../src/models/SpotCoupon'
import { UserCouponModel } from '../src/models/UserCoupon'
import { reportPointCheckin } from '../src/services/spotCouponService'

test('point check-ins record only successful reports and retry rewards without transactions', async (t) => {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await mongod.stop()
  })

  const packageId = new Types.ObjectId()
  await SceneModel.create({
    _id: packageId,
    name: '无事务打卡测试包',
    fileKey: 'point-checkin-test.zip',
    fileUrl: '/point-checkin-test.zip',
    fileSize: 1,
    publishedByType: 'Admin',
    metadata: {
      rewardCatalog: {
        version: REWARD_CATALOG_VERSION,
        packageVersion: 1,
        generatedAt: new Date().toISOString(),
        allCheckinsEventId: ALL_CHECKINS_EVENT_ID,
        scenes: [{
          sceneId: 'scene-checkin',
          sceneName: '打卡场景',
          points: [
            { eventId: pointEventId('point-1'), nodeId: 'point-1', nodeName: '一号点' },
            { eventId: pointEventId('point-2'), nodeId: 'point-2', nodeName: '二号点' },
          ],
          scripts: [],
        }],
      },
    },
  })
  const spot = await SceneSpotModel.create({
    sceneId: packageId,
    category: new Types.ObjectId(),
    title: '打卡测试景点',
    coverImage: 'test-image',
    slides: [],
    description: '测试',
    address: '',
  })
  const type = await CouponTypeModel.create({ name: '测试券', code: 'checkin-test', enabled: true })
  const coupon = await CouponModel.create({
    typeId: type._id,
    title: '全部完成礼',
    description: '全部完成礼',
    validUntil: new Date(Date.now() + 86_400_000),
    stockLimit: 1,
    isVisible: true,
  })
  await SpotCouponConfigModel.create({
    spotId: spot._id,
    packageId,
    catalogVersion: 1,
    directCouponIds: [],
    eventBindings: [{
      eventId: ALL_CHECKINS_EVENT_ID,
      kind: 'all-checkins',
      displayName: '全部打卡完成',
      couponIds: [coupon._id],
      activeInCurrentPackage: true,
    }],
  })

  const spotId = String(spot._id)
  const packageKey = String(packageId)
  const user1 = new Types.ObjectId()
  const point1 = {
    spotId,
    packageId: packageKey,
    eventId: pointEventId('point-1'),
    nodeId: 'point-1',
  }
  const point2 = {
    spotId,
    packageId: packageKey,
    eventId: pointEventId('point-2'),
    nodeId: 'point-2',
  }

  const first = await reportPointCheckin(user1, { ...point1, operationId: 'checkin-user1-p1-0001' })
  assert.equal(first.accepted, true)
  assert.equal(first.awarded.length, 0)
  assert.equal(await SpotPointFactModel.countDocuments({ userId: user1 }), 1)
  assert.equal(await SpotCompletionFactModel.countDocuments({ userId: user1 }), 0)

  const second = await reportPointCheckin(user1, { ...point2, operationId: 'checkin-user1-p2-0001' })
  assert.equal(second.rewardKind, 'all-checkins-completed')
  assert.deepEqual(second.awarded.map((item) => item.title), ['全部完成礼'])
  assert.equal(await SpotPointFactModel.countDocuments({ userId: user1 }), 2)
  assert.equal(await UserCouponModel.countDocuments({ userId: user1, couponId: coupon._id }), 1)
  assert.equal((await CouponModel.findById(coupon._id).lean())?.grantedCount, 1)
  assert.equal(await SpotCompletionFactModel.countDocuments({ userId: user1 }), 0)

  const replay = await reportPointCheckin(user1, { ...point2, operationId: 'checkin-user1-p2-0001' })
  assert.deepEqual(replay, second)
  assert.equal(await UserCouponModel.countDocuments({ userId: user1, couponId: coupon._id }), 1)

  const repeated = await reportPointCheckin(user1, { ...point1, operationId: 'checkin-user1-p1-0002' })
  assert.equal(repeated.awarded.length, 0)
  assert.equal(repeated.rewardKind, undefined)
  assert.equal(await SpotPointFactModel.countDocuments({ userId: user1 }), 2)
  assert.equal(await UserCouponModel.countDocuments({ userId: user1, couponId: coupon._id }), 1)
  assert.equal((await CouponModel.findById(coupon._id).lean())?.grantedCount, 1)

  await assert.rejects(
    () => reportPointCheckin(user1, {
      spotId,
      packageId: packageKey,
      eventId: pointEventId('unknown-point'),
      nodeId: 'unknown-point',
      operationId: 'checkin-user1-invalid-01',
    }),
    (error: any) => error.status === 400 && error.code === 'invalid_event',
  )
  assert.equal(await SpotPointFactModel.countDocuments({ userId: user1 }), 2)

  const user2 = new Types.ObjectId()
  await reportPointCheckin(user2, { ...point1, operationId: 'checkin-user2-p1-0001' })
  const soldOut = await reportPointCheckin(user2, { ...point2, operationId: 'checkin-user2-p2-0001' })
  assert.equal(soldOut.awarded.length, 0)
  assert.equal(soldOut.failed[0]?.reason, 'sold-out')
  assert.equal(await UserCouponModel.countDocuments({ userId: user2, couponId: coupon._id }), 0)
  assert.equal(await SpotRewardGrantRecordModel.countDocuments({
    userId: user2,
    couponId: coupon._id,
    outcome: 'sold-out',
  }), 1)

  await CouponModel.updateOne({ _id: coupon._id }, { $set: { stockLimit: 2 } })
  const retryAfterRestock = await reportPointCheckin(user2, {
    ...point1,
    operationId: 'checkin-user2-p1-0002',
  })
  assert.equal(retryAfterRestock.rewardKind, 'all-checkins-completed')
  assert.deepEqual(retryAfterRestock.awarded.map((item) => item.title), ['全部完成礼'])
  assert.equal(await UserCouponModel.countDocuments({ userId: user2, couponId: coupon._id }), 1)
  assert.equal((await CouponModel.findById(coupon._id).lean())?.grantedCount, 2)
})
