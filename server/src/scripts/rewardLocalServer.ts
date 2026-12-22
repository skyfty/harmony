/**
 * One-command local stack for reward development. It starts a real MongoDB
 * replica set in memory (transactions enabled), then boots the normal Harmony
 * server against it. Data is intentionally ephemeral.
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server'

const mongo = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
})
process.env.MONGODB_URI = mongo.getUri('harmony-rewards-local')
process.env.REWARD_SCAN_BRIDGE_URL ||= 'http://localhost:8092/#/pages/rewards/scan-bridge'

await import('../index')

const mongoose = (await import('mongoose')).default
for (let attempt = 0; attempt < 100 && mongoose.connection.readyState !== 1; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 100))
}

const {
  RewardCouponDefinitionModel,
  RewardGrantProgramModel,
  RewardOrganizationModel,
  RewardRuleModel,
  RewardScenePublicationModel,
  RewardSpotModel,
  RewardStoreModel,
} = await import('@/models/Reward')
const { ALL_CHECKINS_COMPLETED_EVENT } = await import('@harmony/schema/rewardProtocol')
const { Types } = await import('mongoose')

if (!(await RewardOrganizationModel.exists({ code: 'local-demo' }))) {
  const organization = await RewardOrganizationModel.create({
    name: '本地调试景区',
    code: 'local-demo',
  })
  const store = await RewardStoreModel.create({
    organizationId: organization._id,
    name: '游客中心核销台',
    active: true,
  })
  const spot = await RewardSpotModel.create({
    organizationId: organization._id,
    name: '示例景点',
  })
  const scene = await RewardScenePublicationModel.create({
    organizationId: organization._id,
    spotId: spot._id,
    version: 1,
    checkinPointIds: ['point-1', 'point-2'],
    namedEvents: [{ key: '抵达观景台', name: '抵达观景台' }],
    status: 'active',
    activatedAt: new Date(),
    settlementStatus: 'not-needed',
  })
  spot.activeSceneVersionId = scene._id as any
  await spot.save()
  const definition = await RewardCouponDefinitionModel.create({
    organizationId: organization._id,
    familyId: new (Types.ObjectId)(),
    version: 1,
    title: '全部打卡纪念券',
    description: '完成全部示例打卡点后领取，可在游客中心兑换指定饮品。',
    conditions: '仅限本地调试，不可兑换现金。',
  })
  const program = await RewardGrantProgramModel.create({
    organizationId: organization._id,
    couponDefinitionId: definition._id,
    name: '本地全部打卡礼',
    stockLimit: 100,
    perUserLimit: 1,
    storeIds: [store._id],
    validity: { kind: 'relative', days: 30 },
    status: 'active',
  })
  await RewardRuleModel.create([
    {
      organizationId: organization._id,
      spotId: spot._id,
      sceneVersionId: scene._id,
      eventKey: ALL_CHECKINS_COMPLETED_EVENT,
      eventName: '完成全部打卡',
      programId: program._id,
      quantity: 1,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 7 * 86_400_000),
      status: 'active',
      version: 1,
    },
    {
      organizationId: organization._id,
      spotId: spot._id,
      sceneVersionId: scene._id,
      eventKey: '抵达观景台',
      eventName: '抵达观景台',
      programId: program._id,
      quantity: 1,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 7 * 86_400_000),
      status: 'active',
      version: 1,
    },
  ])
  console.log('[rewards-dev] seeded local demo', {
    organizationId: String(organization._id),
    spotId: String(spot._id),
    sceneVersionId: String(scene._id),
    storeId: String(store._id),
  })
}

const stop = async () => {
  await mongoose.disconnect().catch(() => undefined)
  await mongo.stop().catch(() => undefined)
  process.exit(0)
}
process.once('SIGINT', () => void stop())
process.once('SIGTERM', () => void stop())
