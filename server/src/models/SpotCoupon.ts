import { Schema, model } from 'mongoose'

const timestamps = { timestamps: true, versionKey: false } as const
const id = Schema.Types.ObjectId

const spotCouponConfigSchema = new Schema(
  {
    spotId: { type: id, required: true, unique: true },
    packageId: { type: id, required: true, index: true },
    catalogVersion: { type: Number, required: true, min: 1 },
    directCouponIds: [{ type: id, ref: 'Coupon' }],
    eventBindings: [
      {
        eventId: { type: String, required: true },
        kind: { type: String, enum: ['point', 'all-checkins', 'script'], required: true },
        displayName: { type: String, required: true },
        sceneId: { type: String, default: '' },
        sceneName: { type: String, default: '' },
        nodeId: { type: String, default: '' },
        nodeName: { type: String, default: '' },
        couponIds: [{ type: id, ref: 'Coupon' }],
        activeInCurrentPackage: { type: Boolean, default: true },
        _id: false,
      },
    ],
  },
  timestamps,
)
spotCouponConfigSchema.index({ 'eventBindings.couponIds': 1 })
export const SpotCouponConfigModel = model('SpotCouponConfig', spotCouponConfigSchema)

const pointFactSchema = new Schema(
  {
    userId: { type: id, required: true },
    spotId: { type: id, required: true },
    pointEventId: { type: String, required: true },
    acceptedAt: { type: Date, required: true },
  },
  timestamps,
)
pointFactSchema.index({ userId: 1, spotId: 1, pointEventId: 1 }, { unique: true })
export const SpotPointFactModel = model('SpotPointFact', pointFactSchema)

const completionFactSchema = new Schema(
  {
    userId: { type: id, required: true },
    spotId: { type: id, required: true },
    acceptedAt: { type: Date, required: true },
  },
  timestamps,
)
completionFactSchema.index({ userId: 1, spotId: 1 }, { unique: true })
export const SpotCompletionFactModel = model('SpotCompletionFact', completionFactSchema)

const operationReceiptSchema = new Schema(
  {
    userId: { type: id, required: true },
    operationId: { type: String, required: true },
    payloadHash: { type: String, required: true },
    result: { type: Schema.Types.Mixed, required: true },
  },
  timestamps,
)
operationReceiptSchema.index({ userId: 1, operationId: 1 }, { unique: true })
export const SpotRewardOperationModel = model('SpotRewardOperation', operationReceiptSchema)

const grantRecordSchema = new Schema(
  {
    operationId: { type: String, required: true },
    userId: { type: id, required: true },
    spotId: { type: id, required: true },
    eventId: { type: String, required: true },
    eventKind: { type: String, enum: ['entry', 'point', 'all-checkins', 'script'], required: true },
    couponId: { type: id, required: true },
    userCouponId: { type: id, ref: 'UserCoupon', default: null },
    outcome: {
      type: String,
      enum: ['awarded', 'owned', 'sold-out', 'expired', 'unavailable'],
      required: true,
    },
  },
  timestamps,
)
grantRecordSchema.index({ spotId: 1, eventId: 1, createdAt: -1 })
grantRecordSchema.index({ userId: 1, couponId: 1 })
export const SpotRewardGrantRecordModel = model('SpotRewardGrantRecord', grantRecordSchema)

const codeSessionSchema = new Schema(
  {
    userId: { type: id, required: true },
    userCouponId: { type: id, ref: 'UserCoupon', required: true },
    tokenHash: { type: String, required: true },
    sequence: { type: Number, default: 1 },
    expiresAt: { type: Date, required: true },
    closedAt: { type: Date, default: null },
  },
  timestamps,
)
codeSessionSchema.index({ userCouponId: 1, closedAt: 1 })
export const SpotCouponCodeSessionModel = model('SpotCouponCodeSession', codeSessionSchema)

const scanProofSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    userCouponId: { type: id, ref: 'UserCoupon', required: true },
    ownerUserId: { type: id, required: true },
    redeemerUserId: { type: id, default: null },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  timestamps,
)
scanProofSchema.index({ expiresAt: 1 })
export const SpotCouponScanProofModel = model('SpotCouponScanProof', scanProofSchema)

const redemptionSchema = new Schema(
  {
    operationId: { type: String, required: true },
    userCouponId: { type: id, ref: 'UserCoupon', required: true, unique: true },
    ownerUserId: { type: id, required: true },
    redeemerUserId: { type: id, required: true },
    redeemedAt: { type: Date, required: true },
  },
  timestamps,
)
redemptionSchema.index({ redeemerUserId: 1, operationId: 1 }, { unique: true })
export const SpotCouponRedemptionModel = model('SpotCouponRedemption', redemptionSchema)
