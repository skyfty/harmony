import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import {
  createManagedCoupon,
  listManagedCoupons,
  listCouponOptions,
  saveSpotCouponConfig,
  updateManagedCoupon,
} from '../src/controllers/admin/couponManagementController'
import { deleteSceneSpot } from '../src/controllers/sceneSpotController'
import { CouponModel } from '../src/models/Coupon'
import { CouponTypeModel } from '../src/models/CouponType'
import { SceneModel } from '../src/models/Scene'
import { SceneSpotModel } from '../src/models/SceneSpot'
import { SpotCouponConfigModel } from '../src/models/SpotCoupon'
import { ALL_CHECKINS_EVENT_ID, REWARD_CATALOG_VERSION } from '@harmony/schema/rewardCatalog'
import { couponAvailableAtSpot, normalizeCouponSpotId } from '../src/utils/couponScope'

function context(input: { body?: unknown; params?: Record<string, string>; query?: Record<string, string> }) {
  const ctx: any = {
    request: { body: input.body ?? {} },
    params: input.params ?? {},
    query: input.query ?? {},
    status: 200,
    body: undefined,
  }
  ctx.throw = (status: number, message: string) => {
    const error = new Error(message) as Error & { status: number }
    error.status = status
    throw error
  }
  return ctx
}

test('coupon scope helpers treat an empty binding as public', () => {
  assert.equal(normalizeCouponSpotId(undefined), null)
  assert.equal(couponAvailableAtSpot(undefined, 'spot-a'), true)
  assert.equal(couponAvailableAtSpot('spot-a', 'spot-a'), true)
  assert.equal(couponAvailableAtSpot('spot-a', 'spot-b'), false)
})

test('spot-bound coupons are scoped, locked, and protected in admin flows', async (t) => {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await mongod.stop()
  })

  const packageId = new Types.ObjectId()
  await SceneModel.create({
    _id: packageId,
    name: '景点卡券测试包',
    fileKey: 'coupon-scope-test.zip',
    fileUrl: '/coupon-scope-test.zip',
    fileSize: 1,
    publishedByType: 'Admin',
    metadata: {
      rewardCatalog: {
        version: REWARD_CATALOG_VERSION,
        packageVersion: 1,
        generatedAt: new Date().toISOString(),
        allCheckinsEventId: ALL_CHECKINS_EVENT_ID,
        scenes: [],
      },
    },
  })
  const makeSpot = (title: string) => SceneSpotModel.create({
    sceneId: packageId,
    category: new Types.ObjectId(),
    title,
    coverImage: 'test-image',
    slides: [],
    description: title,
    address: '',
  })
  const spotA = await makeSpot('景点 A')
  const spotB = await makeSpot('景点 B')
  const type = await CouponTypeModel.create({ name: '测试券', code: 'scope-test', enabled: true })
  const validUntil = new Date(Date.now() + 86_400_000).toISOString()
  const createCoupon = async (title: string, spotId?: string | null) => {
    const ctx = context({
      body: {
        typeId: String(type._id),
        title,
        description: `${title}说明`,
        validUntil,
        stockLimit: 10,
        isVisible: true,
        ...(spotId !== undefined ? { spotId } : {}),
      },
    })
    await createManagedCoupon(ctx)
    assert.equal(ctx.status, 200, JSON.stringify(ctx.body))
    return ctx.body
  }

  const publicCoupon = await createCoupon('公共券')
  const couponA = await createCoupon('A 专有券', String(spotA._id))
  const couponB = await createCoupon('B 专有券', String(spotB._id))
  const movable = await createCoupon('待改绑券', String(spotA._id))
  const issued = await createCoupon('已发放专有券', String(spotA._id))
  assert.equal(publicCoupon.spotId, null)
  assert.equal(couponA.spotId, String(spotA._id))

  const legacy = await CouponModel.collection.insertOne({
    typeId: type._id,
    title: '无归属字段旧券',
    description: '旧数据按公共卡券处理',
    validUntil: new Date(Date.now() + 86_400_000),
    isVisible: true,
    stockLimit: 1,
    grantedCount: 0,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  await t.test('coupon options only expose public and current-spot coupons', async () => {
    const ctx = context({ query: { spotId: String(spotA._id), pageSize: '100' } })
    await listCouponOptions(ctx)
    const ids = ctx.body.items.map((item: any) => item.id)
    assert.ok(ids.includes(String(publicCoupon.id)))
    assert.ok(ids.includes(String(couponA.id)))
    assert.ok(ids.includes(String(legacy.insertedId)))
    assert.ok(!ids.includes(String(couponB.id)))
  })

  await t.test('saving another spot coupon into a reward configuration is rejected', async () => {
    const ctx = context({
      params: { id: String(spotA._id) },
      body: { directCouponIds: [String(couponB.id)], eventBindings: [] },
    })
    await saveSpotCouponConfig(ctx)
    assert.equal(ctx.status, 400)
    assert.equal(ctx.body.data.reason, 'coupon_spot_mismatch', JSON.stringify(ctx.body))
    assert.equal(await SpotCouponConfigModel.exists({ spotId: spotA._id }), null)
  })

  await t.test('referenced and issued coupons cannot change scope', async () => {
    const valid = context({
      params: { id: String(spotA._id) },
      body: {
        directCouponIds: [String(publicCoupon.id), String(couponA.id)],
        eventBindings: [],
      },
    })
    await saveSpotCouponConfig(valid)
    assert.equal(valid.status, 200)

    const referenced = context({
      params: { id: String(couponA.id) },
      body: { spotId: null },
    })
    await updateManagedCoupon(referenced)
    assert.equal(referenced.status, 409)
    assert.equal(referenced.body.data.reason, 'coupon_scope_locked')

    const moved = context({
      params: { id: String(movable.id) },
      body: { spotId: String(spotB._id) },
    })
    await updateManagedCoupon(moved)
    assert.equal(moved.status, 200)
    assert.equal(moved.body.spotId, String(spotB._id))

    await CouponModel.updateOne({ _id: issued.id }, { $set: { grantedCount: 1 } })
    const issuedUpdate = context({
      params: { id: String(issued.id) },
      body: { spotId: String(spotB._id) },
    })
    await updateManagedCoupon(issuedUpdate)
    assert.equal(issuedUpdate.status, 409)
    assert.equal(issuedUpdate.body.data.reason, 'coupon_scope_locked')
  })

  await t.test('coupon management returns spot names and scope lock reasons', async () => {
    const ctx = context({ query: { includeDeleted: 'true' } })
    await listManagedCoupons(ctx)
    const managedA = ctx.body.find((item: any) => item.id === String(couponA.id))
    const managedIssued = ctx.body.find((item: any) => item.id === String(issued.id))
    const managedPublic = ctx.body.find((item: any) => item.id === String(publicCoupon.id))
    assert.equal(managedA.spotName, '景点 A')
    assert.equal(managedA.scopeLocked, true)
    assert.equal(managedA.scopeLockedReason, 'referenced')
    assert.equal(managedIssued.scopeLocked, true)
    assert.equal(managedIssued.scopeLockedReason, 'issued')
    assert.equal(managedPublic.spotId, null)
    assert.equal(managedPublic.scopeLocked, true)
    assert.equal(managedPublic.scopeLockedReason, 'referenced')

    const publicCtx = context({ query: { scope: 'public', includeDeleted: 'true' } })
    await listManagedCoupons(publicCtx)
    const publicIds = publicCtx.body.map((item: any) => item.id)
    assert.ok(publicIds.includes(String(publicCoupon.id)))
    assert.ok(publicIds.includes(String(legacy.insertedId)))
    assert.ok(!publicIds.includes(String(couponA.id)))
  })

  await t.test('a spot with active private coupons cannot be deleted', async () => {
    const ctx = context({ params: { id: String(spotA._id) } })
    await assert.rejects(() => deleteSceneSpot(ctx), (error: any) => error.status === 409)
    assert.ok(await SceneSpotModel.exists({ _id: spotA._id }))
  })
})
