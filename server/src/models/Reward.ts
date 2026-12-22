import { Schema, model, type InferSchemaType } from 'mongoose'

const timestamps = { timestamps: true, versionKey: false } as const
const id = Schema.Types.ObjectId

const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, lowercase: true },
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
  },
  timestamps,
)
organizationSchema.index({ code: 1 }, { unique: true })
export const RewardOrganizationModel = model('RewardOrganization', organizationSchema)

const spotSchema = new Schema(
  {
    organizationId: { type: id, ref: 'RewardOrganization', required: true, index: true },
    name: { type: String, required: true, trim: true },
    poolProgramIds: [{ type: id, ref: 'RewardGrantProgram' }],
    activeSceneVersionId: { type: id, ref: 'RewardScenePublication', default: null },
  },
  timestamps,
)
export const RewardSpotModel = model('RewardSpot', spotSchema)

const storeSchema = new Schema(
  {
    organizationId: { type: id, ref: 'RewardOrganization', required: true, index: true },
    name: { type: String, required: true, trim: true },
    active: { type: Boolean, default: true },
  },
  timestamps,
)
export const RewardStoreModel = model('RewardStore', storeSchema)

const staffSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    status: { type: String, enum: ['invited', 'active', 'disabled'], default: 'invited' },
    boundUserId: { type: id, ref: 'AppUser', default: null, index: true },
    inviteTokenHash: { type: String, default: null },
    inviteExpiresAt: { type: Date, default: null },
  },
  timestamps,
)
export const RewardStaffModel = model('RewardStaff', staffSchema)

const assignmentSchema = new Schema(
  {
    staffId: { type: id, ref: 'RewardStaff', required: true },
    organizationId: { type: id, ref: 'RewardOrganization', required: true },
    storeIds: [{ type: id, ref: 'RewardStore' }],
    active: { type: Boolean, default: true },
  },
  timestamps,
)
assignmentSchema.index({ staffId: 1, organizationId: 1 }, { unique: true })
export const RewardStaffAssignmentModel = model('RewardStaffAssignment', assignmentSchema)

const couponDefinitionSchema = new Schema(
  {
    organizationId: { type: id, ref: 'RewardOrganization', required: true, index: true },
    familyId: { type: id, required: true, index: true },
    version: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    conditions: { type: String, default: '', trim: true },
    iconUrl: { type: String, default: null },
  },
  timestamps,
)
couponDefinitionSchema.index({ familyId: 1, version: 1 }, { unique: true })
export const RewardCouponDefinitionModel = model('RewardCouponDefinition', couponDefinitionSchema)

const grantProgramSchema = new Schema(
  {
    organizationId: { type: id, ref: 'RewardOrganization', required: true },
    couponDefinitionId: { type: id, ref: 'RewardCouponDefinition', required: true },
    name: { type: String, required: true, trim: true },
    stockLimit: { type: Number, required: true, min: 1 },
    grantedCount: { type: Number, default: 0, min: 0 },
    perUserLimit: { type: Number, required: true, min: 1 },
    storeIds: [{ type: id, ref: 'RewardStore' }],
    validity:
      {
        kind: { type: String, enum: ['fixed', 'relative'], required: true },
        startsAt: Date,
        endsAt: Date,
        days: Number,
      },
    status: { type: String, enum: ['draft', 'active', 'paused'], default: 'draft' },
  },
  timestamps,
)
export const RewardGrantProgramModel = model('RewardGrantProgram', grantProgramSchema)

const scenePublicationSchema = new Schema(
  {
    organizationId: { type: id, ref: 'RewardOrganization', required: true },
    spotId: { type: id, ref: 'RewardSpot', required: true, index: true },
    version: { type: Number, required: true, min: 1 },
    checkinPointIds: [{ type: String, required: true }],
    namedEvents: [
      {
        key: { type: String, required: true },
        name: { type: String, required: true },
        _id: false,
      },
    ],
    status: { type: String, enum: ['active', 'superseded'], default: 'active' },
    activatedAt: { type: Date },
    settlementRuleIds: [{ type: id, ref: 'RewardRule' }],
    settlementStatus: {
      type: String,
      enum: ['not-needed', 'pending', 'completed', 'failed'],
      default: 'not-needed',
    },
    settlementFailure: { type: String, default: null },
  },
  timestamps,
)
scenePublicationSchema.index({ spotId: 1, version: 1 }, { unique: true })
scenePublicationSchema.index(
  { spotId: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
)
export const RewardScenePublicationModel = model('RewardScenePublication', scenePublicationSchema)

const rewardRuleSchema = new Schema(
  {
    organizationId: { type: id, ref: 'RewardOrganization', required: true },
    spotId: { type: id, ref: 'RewardSpot', required: true },
    sceneVersionId: { type: id, ref: 'RewardScenePublication', required: true },
    eventKey: { type: String, required: true },
    eventName: { type: String, required: true },
    programId: { type: id, ref: 'RewardGrantProgram', required: true },
    quantity: { type: Number, default: 1, min: 1, max: 100 },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    status: { type: String, enum: ['draft', 'active', 'paused', 'ended'], default: 'draft' },
    version: { type: Number, required: true, min: 1 },
  },
  timestamps,
)
rewardRuleSchema.index(
  { organizationId: 1, spotId: 1, eventKey: 1, programId: 1, version: 1 },
  { unique: true },
)
export const RewardRuleModel = model('RewardRule', rewardRuleSchema)

const checkinFactSchema = new Schema(
  {
    userId: { type: id, required: true },
    spotId: { type: id, required: true },
    nodeId: { type: String, required: true },
    sceneVersionId: { type: id, required: true },
    acceptedAt: { type: Date, required: true },
  },
  timestamps,
)
checkinFactSchema.index({ userId: 1, spotId: 1, nodeId: 1 }, { unique: true })
export const RewardCheckinFactModel = model('RewardCheckinFact', checkinFactSchema)

const completionFactSchema = new Schema(
  {
    userId: { type: id, required: true },
    spotId: { type: id, required: true },
    sceneVersionId: { type: id, required: true },
    completedAt: { type: Date, required: true },
  },
  timestamps,
)
completionFactSchema.index({ userId: 1, spotId: 1 }, { unique: true })
export const RewardCompletionFactModel = model('RewardCompletionFact', completionFactSchema)

const rewardEventSchema = new Schema(
  {
    operationId: { type: String, required: true },
    userId: { type: id, required: true },
    spotId: { type: id, required: true },
    sceneVersionId: { type: id, required: true },
    key: { type: String, required: true },
    kind: { type: String, enum: ['checkin', 'named'], required: true },
    acceptedAt: { type: Date, required: true },
    payloadHash: { type: String, required: true },
  },
  timestamps,
)
rewardEventSchema.index({ operationId: 1 }, { unique: true })
rewardEventSchema.index({ userId: 1, spotId: 1, key: 1, acceptedAt: 1 })
export const RewardEventModel = model('RewardEvent', rewardEventSchema)

const operationSchema = new Schema(
  {
    userId: { type: id, required: true },
    operationId: { type: String, required: true },
    payloadHash: { type: String, required: true },
    result: { type: Schema.Types.Mixed, required: true },
  },
  timestamps,
)
operationSchema.index({ userId: 1, operationId: 1 }, { unique: true })
export const RewardOperationModel = model('RewardOperation', operationSchema)

const grantAttemptSchema = new Schema(
  {
    eventId: { type: id, ref: 'RewardEvent', required: true },
    ruleId: { type: id, ref: 'RewardRule', required: true },
    programId: { type: id, required: true },
    outcome: { type: String, enum: ['awarded', 'sold-out', 'user-limit', 'inactive', 'expired'], required: true },
    ownedCouponIds: [{ type: id }],
  },
  timestamps,
)
grantAttemptSchema.index({ eventId: 1, ruleId: 1 }, { unique: true })
export const RewardGrantAttemptModel = model('RewardGrantAttempt', grantAttemptSchema)

const ownedCouponSchema = new Schema(
  {
    userId: { type: id, required: true },
    organizationId: { type: id, required: true },
    programId: { type: id, required: true },
    ruleId: { type: id, required: true },
    eventId: { type: id, required: true },
    snapshot: {
      title: String,
      description: String,
      conditions: String,
      iconUrl: String,
      storeIds: [id],
      validFrom: Date,
    },
    grantedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    status: { type: String, enum: ['unused', 'redeemed', 'revoked'], default: 'unused' },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: id, default: null },
    revokeReason: { type: String, default: null },
  },
  timestamps,
)
ownedCouponSchema.index({ userId: 1, status: 1, expiresAt: 1 })
ownedCouponSchema.index({ programId: 1, userId: 1 })
export const RewardOwnedCouponModel = model('RewardOwnedCoupon', ownedCouponSchema)

const codeSessionSchema = new Schema(
  {
    userId: { type: id, required: true },
    ownedCouponId: { type: id, ref: 'RewardOwnedCoupon', required: true },
    currentTokenHash: { type: String, required: true },
    currentSequence: { type: Number, default: 1 },
    expiresAt: { type: Date, required: true },
    closedAt: { type: Date, default: null },
  },
  timestamps,
)
codeSessionSchema.index({ ownedCouponId: 1, closedAt: 1 })
export const RewardCodeSessionModel = model('RewardCodeSession', codeSessionSchema)

const scanProofSchema = new Schema(
  {
    code: { type: String, required: true },
    tokenHash: { type: String, required: true },
    ownedCouponId: { type: id, ref: 'RewardOwnedCoupon', required: true },
    userId: { type: id, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  timestamps,
)
scanProofSchema.index({ code: 1 }, { unique: true })
export const RewardScanProofModel = model('RewardScanProof', scanProofSchema)

const redemptionSchema = new Schema(
  {
    operationId: { type: String, required: true },
    ownedCouponId: { type: id, ref: 'RewardOwnedCoupon', required: true },
    staffId: { type: id, ref: 'RewardStaff', required: true },
    storeId: { type: id, ref: 'RewardStore', required: true },
    organizationId: { type: id, required: true },
    redeemedAt: { type: Date, required: true },
  },
  timestamps,
)
redemptionSchema.index({ operationId: 1, staffId: 1 }, { unique: true })
redemptionSchema.index({ ownedCouponId: 1 }, { unique: true })
export const RewardRedemptionModel = model('RewardRedemption', redemptionSchema)

export type RewardCouponDefinition = InferSchemaType<typeof couponDefinitionSchema>
