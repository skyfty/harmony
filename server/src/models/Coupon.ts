import { Schema, model } from 'mongoose'
import type { CouponDocument } from '@/types/models'

const couponSchema = new Schema<CouponDocument>(
  {
    typeId: { type: Schema.Types.ObjectId, ref: 'CouponType', required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    validUntil: { type: Date, required: true },
    isVisible: { type: Boolean, required: true, default: true },
    spotId: { type: Schema.Types.ObjectId, ref: 'SceneSpot', default: null },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    usageRules: { type: Schema.Types.Mixed, default: null },
    metadata: { type: Schema.Types.Mixed, default: null },
    stockLimit: { type: Number, required: true, min: 1, default: 1 },
    grantedCount: { type: Number, required: true, min: 0, default: 0 },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
)

couponSchema.index({ validUntil: 1 })
couponSchema.index(
  { productId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      productId: { $type: 'objectId' },
    },
  },
)
couponSchema.index({ isVisible: 1, validUntil: -1 })
couponSchema.index({ deletedAt: 1, validUntil: 1 })
couponSchema.index({ spotId: 1, deletedAt: 1 })

export const CouponModel = model<CouponDocument>('Coupon', couponSchema)
