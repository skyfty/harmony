import { Schema, model } from 'mongoose'
import type { SkinDefaultDocument } from '@/types/models'

const skinDefaultSchema = new Schema<SkinDefaultDocument>(
  {
    skinCategoryId: { type: Schema.Types.ObjectId, ref: 'SkinCategory', required: true },
    characterGender: { type: String, enum: ['male', 'female'], required: true },
    skinId: { type: Schema.Types.ObjectId, ref: 'Skin', required: true },
  },
  { timestamps: true, versionKey: false },
)

skinDefaultSchema.index(
  { skinCategoryId: 1, characterGender: 1 },
  { unique: true },
)
skinDefaultSchema.index({ skinId: 1 })

export const SkinDefaultModel = model<SkinDefaultDocument>('SkinDefault', skinDefaultSchema)
