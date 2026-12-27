import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { AppUserModel } from '../src/models/AppUser'
import { SceneSpotModel } from '../src/models/SceneSpot'
import { SceneSpotInteractionModel } from '../src/models/SceneSpotInteraction'
import {
  calculateDistanceMeters,
  REAL_SCENE_CHECKIN_RADIUS_METERS,
  recordExactRealSceneCheckin,
} from '../src/services/realSceneCheckinService'

test('exact real-scene check-in is bounded, silent-state safe, and idempotent', async (t) => {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await mongod.stop()
  })

  const sceneId = new Types.ObjectId()
  const otherSceneId = new Types.ObjectId()
  const [spot, adjacentSpot, missingLocationSpot] = await SceneSpotModel.create([
    {
      sceneId,
      title: '测试景点',
      description: '描述',
      category: new Types.ObjectId(),
      coverImage: 'cover.jpg',
      location: { type: 'Point', coordinates: [116.397428, 39.90923] },
    },
    {
      sceneId,
      title: '相邻景点',
      description: '描述',
      category: new Types.ObjectId(),
      coverImage: 'cover.jpg',
      location: { type: 'Point', coordinates: [116.397528, 39.90923] },
    },
    { sceneId, title: '无坐标景点', description: '描述', category: new Types.ObjectId(), coverImage: 'cover.jpg' },
  ])
  const user = await AppUserModel.create({ displayName: '打卡玩家', realSceneCheckinEnabled: true })
  const input = {
    userId: String(user._id),
    sceneSpotId: String(spot._id),
    sceneId: String(sceneId),
    location: { latitude: 39.925, longitude: 116.397428 },
  }

  const distance = calculateDistanceMeters(
    { latitude: 39.90923, longitude: 116.397428 },
    { latitude: 39.925, longitude: 116.397428 },
  )
  assert.ok(distance > 0 && distance < REAL_SCENE_CHECKIN_RADIUS_METERS)

  const first = await recordExactRealSceneCheckin(input)
  assert.equal(first.outcome, 'checked_in')
  assert.equal(first.checkedIn, true)
  const stored = await SceneSpotInteractionModel.findOne({ userId: user._id, sceneSpotId: spot._id }).lean()
  assert.ok(stored?.realSceneCheckedInAt instanceof Date)
  const firstCompletedAt = stored.realSceneCheckedInAt?.getTime()

  const duplicate = await recordExactRealSceneCheckin({
    ...input,
    location: { latitude: 30, longitude: 100 },
  })
  assert.equal(duplicate.outcome, 'already_checked_in')
  assert.equal(duplicate.checkedIn, true)
  const unchanged = await SceneSpotInteractionModel.findOne({ userId: user._id, sceneSpotId: spot._id }).lean()
  assert.equal(unchanged?.realSceneCheckedInAt?.getTime(), firstCompletedAt)
  assert.equal(
    await SceneSpotInteractionModel.countDocuments({ userId: user._id, sceneSpotId: adjacentSpot._id }),
    0,
  )

  await AppUserModel.updateOne({ _id: user._id }, { realSceneCheckinEnabled: false })
  const retainedWhileDisabled = await recordExactRealSceneCheckin(input)
  assert.equal(retainedWhileDisabled.outcome, 'already_checked_in')
  assert.equal(retainedWhileDisabled.checkedIn, true)
  await AppUserModel.updateOne({ _id: user._id }, { realSceneCheckinEnabled: true })

  const otherUser = await AppUserModel.create({ displayName: '范围外玩家', realSceneCheckinEnabled: true })
  const outside = await recordExactRealSceneCheckin({
    ...input,
    userId: String(otherUser._id),
    location: { latitude: 40.01, longitude: 116.397428 },
  })
  assert.equal(outside.outcome, 'outside_range')
  assert.equal(outside.checkedIn, false)
  assert.equal(await SceneSpotInteractionModel.countDocuments({ userId: otherUser._id }), 0)

  const mismatched = await recordExactRealSceneCheckin({
    ...input,
    userId: String(otherUser._id),
    sceneId: String(otherSceneId),
  })
  assert.equal(mismatched.outcome, 'target_unavailable')

  const missingLocation = await recordExactRealSceneCheckin({
    ...input,
    userId: String(otherUser._id),
    sceneSpotId: String(missingLocationSpot._id),
  })
  assert.equal(missingLocation.outcome, 'target_unavailable')

  await AppUserModel.updateOne({ _id: otherUser._id }, { realSceneCheckinEnabled: false })
  const disabled = await recordExactRealSceneCheckin({
    ...input,
    userId: String(otherUser._id),
  })
  assert.equal(disabled.outcome, 'disabled')
  assert.equal(await SceneSpotInteractionModel.countDocuments({ userId: otherUser._id }), 0)
})

test('concurrent first check-ins preserve one completion record', async (t) => {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await mongod.stop()
  })

  const sceneId = new Types.ObjectId()
  const spot = await SceneSpotModel.create({
    sceneId,
    title: '并发景点',
    description: '描述',
    category: new Types.ObjectId(),
    coverImage: 'cover.jpg',
    location: { type: 'Point', coordinates: [120, 30] },
  })
  const user = await AppUserModel.create({ displayName: '并发玩家' })
  const input = {
    userId: String(user._id),
    sceneSpotId: String(spot._id),
    sceneId: String(sceneId),
    location: { latitude: 30, longitude: 120 },
  }
  const outcomes = await Promise.all([
    recordExactRealSceneCheckin(input),
    recordExactRealSceneCheckin(input),
  ])
  assert.equal(outcomes.filter((item) => item.outcome === 'checked_in').length, 1)
  assert.equal(outcomes.filter((item) => item.checkedIn).length, 2)
  assert.equal(await SceneSpotInteractionModel.countDocuments({ userId: user._id, sceneSpotId: spot._id }), 1)
})
