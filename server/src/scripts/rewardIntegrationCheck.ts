import assert from 'node:assert/strict'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { ALL_CHECKINS_COMPLETED_EVENT } from '@harmony/schema/rewardProtocol'
import {
  RewardCouponDefinitionModel,
  RewardGrantProgramModel,
  RewardOrganizationModel,
  RewardOwnedCouponModel,
  RewardRuleModel,
  RewardScenePublicationModel,
  RewardSpotModel,
  RewardStaffAssignmentModel,
  RewardStaffModel,
  RewardStoreModel,
} from '@/models/Reward'
import {
  exchangeScanToken,
  presentCouponCode,
  redeemCoupon,
  reportCheckIn,
  reportNamedEvent,
  resolveScanProof,
} from '@/services/rewardService'

const mongod = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
})

try {
  await mongoose.connect(mongod.getUri())
  const organization = await RewardOrganizationModel.create({ name: '测试景区', code: 'test' })
  const store = await RewardStoreModel.create({
    organizationId: organization._id,
    name: '测试门店',
    active: true,
  })
  const spot = await RewardSpotModel.create({ organizationId: organization._id, name: '测试景点' })
  const scene = await RewardScenePublicationModel.create({
    organizationId: organization._id,
    spotId: spot._id,
    version: 1,
    checkinPointIds: ['point-a', 'point-b'],
    namedEvents: [{ key: 'reach-summit', name: '抵达山顶' }],
    status: 'active',
    activatedAt: new Date(),
    settlementStatus: 'not-needed',
  })
  spot.activeSceneVersionId = scene._id as Types.ObjectId
  await spot.save()
  const definition = await RewardCouponDefinitionModel.create({
    organizationId: organization._id,
    familyId: new Types.ObjectId(),
    version: 1,
    title: '山顶兑换券',
    description: '兑换指定饮品一份',
    conditions: '仅限测试门店',
  })
  const program = await RewardGrantProgramModel.create({
    organizationId: organization._id,
    couponDefinitionId: definition._id,
    name: '全部打卡礼',
    stockLimit: 1,
    perUserLimit: 1,
    storeIds: [store._id],
    validity: { kind: 'relative', days: 7 },
    status: 'active',
  })
  const rule = await RewardRuleModel.create({
    organizationId: organization._id,
    spotId: spot._id,
    sceneVersionId: scene._id,
    eventKey: ALL_CHECKINS_COMPLETED_EVENT,
    eventName: '完成全部打卡',
    programId: program._id,
    quantity: 1,
    startsAt: new Date(Date.now() - 60_000),
    endsAt: new Date(Date.now() + 3_600_000),
    status: 'active',
    version: 1,
  })
  void rule

  const player = new Types.ObjectId()
  const first = await reportCheckIn(player, {
    operationId: 'op-checkin-a-0001',
    spotId: String(spot._id),
    sceneVersionId: String(scene._id),
    nodeId: 'point-a',
  })
  assert.equal(first.awarded.length, 0)
  const replay = await reportCheckIn(player, {
    operationId: 'op-checkin-a-0001',
    spotId: String(spot._id),
    sceneVersionId: String(scene._id),
    nodeId: 'point-a',
  })
  assert.deepEqual(replay, first, 'response-loss retries must replay the original receipt')

  const second = await reportCheckIn(player, {
    operationId: 'op-checkin-b-0001',
    spotId: String(spot._id),
    sceneVersionId: String(scene._id),
    nodeId: 'point-b',
  })
  assert.equal(second.awarded.length, 1)
  assert.equal(await RewardOwnedCouponModel.countDocuments({ userId: player }), 1)
  assert.equal((await RewardGrantProgramModel.findById(program._id))?.grantedCount, 1)

  const repeated = await reportCheckIn(player, {
    operationId: 'op-checkin-b-0002',
    spotId: String(spot._id),
    sceneVersionId: String(scene._id),
    nodeId: 'point-b',
  })
  assert.equal(repeated.awarded.length, 0)
  assert.equal(await RewardOwnedCouponModel.countDocuments({ userId: player }), 1)

  const namedProgram = await RewardGrantProgramModel.create({
    organizationId: organization._id,
    couponDefinitionId: definition._id,
    name: '并发库存测试',
    stockLimit: 1,
    perUserLimit: 1,
    storeIds: [store._id],
    validity: { kind: 'relative', days: 1 },
    status: 'active',
  })
  await RewardRuleModel.create({
    organizationId: organization._id,
    spotId: spot._id,
    sceneVersionId: scene._id,
    eventKey: 'reach-summit',
    eventName: '抵达山顶',
    programId: namedProgram._id,
    quantity: 1,
    startsAt: new Date(Date.now() - 60_000),
    endsAt: new Date(Date.now() + 3_600_000),
    status: 'active',
    version: 1,
  })
  const concurrentPlayers = [new Types.ObjectId(), new Types.ObjectId()]
  const results = await Promise.all(concurrentPlayers.map((userId, index) =>
    reportNamedEvent(userId, {
      operationId: `op-concurrent-${index}-0001`,
      spotId: String(spot._id),
      sceneVersionId: String(scene._id),
      eventName: '抵达山顶',
      source: { nodeId: 'summit', behaviorId: 'b', behaviorSequenceId: 's', sequenceId: `s${index}`, action: 'tap' },
    }),
  ))
  assert.equal(results.filter((entry) => entry.awarded.length === 1).length, 1)
  assert.equal(results.filter((entry) => entry.failed.some((item) => item.reason === 'sold-out')).length, 1)
  assert.equal((await RewardGrantProgramModel.findById(namedProgram._id))?.grantedCount, 1)

  const staffUser = new Types.ObjectId()
  const staff = await RewardStaffModel.create({ name: '测试店员', status: 'active', boundUserId: staffUser })
  await RewardStaffAssignmentModel.create({
    staffId: staff._id,
    organizationId: organization._id,
    storeIds: [store._id],
    active: true,
  })
  const owned = await RewardOwnedCouponModel.findOne({ userId: player }).lean()
  assert.ok(owned)
  const code = await presentCouponCode(player, String(owned._id))
  assert.ok(code.token && code.scanUrl)
  const exchanged = await exchangeScanToken(staffUser, code.token)
  const preview = await resolveScanProof(staffUser, exchanged.proofCode)
  assert.equal(preview.allowedStores[0]?.id, String(store._id))
  const redemption = await redeemCoupon(staffUser, {
    operationId: 'redeem-operation-0001',
    proofCode: exchanged.proofCode,
    storeId: String(store._id),
  })
  assert.equal(redemption.redeemed, true)
  const redemptionReplay = await redeemCoupon(staffUser, {
    operationId: 'redeem-operation-0001',
    proofCode: exchanged.proofCode,
    storeId: String(store._id),
  })
  assert.deepEqual(redemptionReplay, redemption)
  await assert.rejects(
    () => redeemCoupon(staffUser, {
      operationId: 'redeem-operation-0002',
      proofCode: exchanged.proofCode,
      storeId: String(store._id),
    }),
    /核销|过期|不可用/,
  )
  assert.equal((await RewardOwnedCouponModel.findById(owned._id))?.status, 'redeemed')

  console.log('reward integration checks passed')
} finally {
  await mongoose.disconnect()
  // Let the driver's topology monitor observe the intentional disconnect
  // before the ephemeral mongod processes are stopped.
  await new Promise((resolve) => setTimeout(resolve, 300))
  await mongod.stop()
}
