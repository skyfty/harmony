import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { CouponModel } from '../src/models/Coupon'
import { CouponTypeModel } from '../src/models/CouponType'
import { SpotCouponConfigModel } from '../src/models/SpotCoupon'
import { listAvailableCouponTypesBySpot } from '../src/services/sceneSpotCouponPreviewService'

test('scene spot coupon preview follows live bindings, inventory, validity, and type state', async (t) => {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await mongod.stop()
  })

  const spotId = new Types.ObjectId()
  const missingSpotId = new Types.ObjectId()
  const packageId = new Types.ObjectId()
  const [ticketType, mealType, disabledType] = await CouponTypeModel.create([
    { name: '门票', code: 'ticket', iconUrl: '/ticket.png', sort: 2, enabled: true },
    { name: '餐饮', code: 'meal', iconUrl: '/meal.png', sort: 1, enabled: true },
    { name: '停用', code: 'disabled', iconUrl: '/disabled.png', sort: 0, enabled: false },
  ])
  const future = new Date(Date.now() + 86_400_000)
  const past = new Date(Date.now() - 86_400_000)
  const [ticketA, ticketB, meal, disabled, expired, soldOut, hidden, inactiveBinding] =
    await CouponModel.create([
      { typeId: ticketType._id, title: '门票 A', description: 'A', validUntil: future, spotId, stockLimit: 2, grantedCount: 1 },
      { typeId: ticketType._id, title: '门票 B', description: 'B', validUntil: future, spotId, stockLimit: 3, grantedCount: 0 },
      { typeId: mealType._id, title: '餐饮券', description: '餐', validUntil: future, stockLimit: 2, grantedCount: 0 },
      { typeId: disabledType._id, title: '停用类型券', description: '停', validUntil: future, spotId, stockLimit: 2, grantedCount: 0 },
      { typeId: mealType._id, title: '过期券', description: '过', validUntil: past, spotId, stockLimit: 2, grantedCount: 0 },
      { typeId: mealType._id, title: '售罄券', description: '罄', validUntil: future, spotId, stockLimit: 1, grantedCount: 1 },
      { typeId: mealType._id, title: '隐藏券', description: '隐', validUntil: future, spotId, stockLimit: 2, grantedCount: 0, isVisible: false },
      { typeId: mealType._id, title: '当前包不存在的奖励', description: '旧', validUntil: future, spotId, stockLimit: 2, grantedCount: 0 },
    ])
  await SpotCouponConfigModel.create({
    spotId,
    packageId,
    catalogVersion: 1,
    directCouponIds: [ticketA._id, ticketB._id, disabled._id, expired._id, soldOut._id, hidden._id],
    eventBindings: [
      {
        eventId: 'reward',
        kind: 'script',
        displayName: '餐饮奖励',
        couponIds: [meal._id],
        activeInCurrentPackage: true,
      },
      {
        eventId: 'old-reward',
        kind: 'script',
        displayName: '旧奖励',
        couponIds: [inactiveBinding._id],
        activeInCurrentPackage: false,
      },
    ],
  })

  const previews = await listAvailableCouponTypesBySpot([
    { spotId: String(spotId), packageId: String(packageId) },
    { spotId: String(missingSpotId), packageId: String(packageId) },
  ])
  assert.deepEqual(previews.get(String(spotId)), [
    { id: String(mealType._id), name: '餐饮', iconUrl: '/meal.png' },
    { id: String(ticketType._id), name: '门票', iconUrl: '/ticket.png' },
  ])
  assert.deepEqual(previews.get(String(missingSpotId)), [])

  const stalePackage = await listAvailableCouponTypesBySpot([
    { spotId: String(spotId), packageId: String(new Types.ObjectId()) },
  ])
  assert.deepEqual(stalePackage.get(String(spotId)), [])
})
