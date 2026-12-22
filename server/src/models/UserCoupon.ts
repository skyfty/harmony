import { Schema, model } from 'mongoose'
import type { UserCouponDocument } from '@/types/models'

const userCouponSchema = new Schema<UserCouponDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    couponId: { type: Schema.Types.ObjectId, ref: 'Coupon', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    status: { type: String, enum: ['unused', 'used', 'expired'], default: 'unused' },
    claimedAt: { type: Date, default: Date.now },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    usedByUserId: { type: Schema.Types.ObjectId, ref: 'AppUser', default: null },
    snapshot: {
      type: {
        couponId: { type: Schema.Types.ObjectId, required: true },
        typeId: { type: Schema.Types.ObjectId, default: null },
        typeName: { type: String, default: '' },
        typeCode: { type: String, default: '' },
        typeIconUrl: { type: String, default: '' },
        title: { type: String, required: true },
        description: { type: String, required: true },
        validUntil: { type: Date, required: true },
        usageRules: { type: Schema.Types.Mixed, default: null },
        metadata: { type: Schema.Types.Mixed, default: null },
      },
      required: true,
    },
    metadata: { type: Schema.Types.Mixed, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
)

userCouponSchema.index({ userId: 1, couponId: 1 }, { unique: true })
userCouponSchema.index({ userId: 1, status: 1, expiresAt: 1 })
userCouponSchema.index({ couponId: 1, status: 1 })
userCouponSchema.index({ orderId: 1 })

export const UserCouponModel = model<UserCouponDocument>('UserCoupon', userCouponSchema)
