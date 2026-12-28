import { Schema, model } from 'mongoose'

export interface StreamedTerrainRevisionRecord {
  revision: string
  descriptorUrl: string
  descriptorKey: string
  buildFingerprint: string
  sourceSha256: string
  sourceKey: string
  createdAt: Date
  publishedAt: Date | null
  nodeCount: number
  renderBlockCount: number
  queryBlockCount: number
  textureCount: number
  sourceBytes: number
  builtBytes: number
}

export interface StreamedTerrainJobRecord {
  id: string
  revision: string | null
  status: string
  progress: number
  phase: string
  message: string | null
  createdAt: Date
  updatedAt: Date
}

export interface StreamedTerrainAssetRecord {
  assetId: string
  name: string
  description: string
  currentRevision: string | null
  sourceKey: string
  sourceFilename: string | null
  sourceSha256: string
  status: 'ready' | 'disabled'
  references: number
  revisions: StreamedTerrainRevisionRecord[]
  jobs: StreamedTerrainJobRecord[]
  createdAt: Date
  updatedAt: Date
}

const revisionSchema = new Schema<StreamedTerrainRevisionRecord>({
  revision: { type: String, required: true },
  descriptorUrl: { type: String, required: true },
  descriptorKey: { type: String, required: true },
  buildFingerprint: { type: String, required: true },
  sourceSha256: { type: String, required: true },
  sourceKey: { type: String, required: true },
  createdAt: { type: Date, required: true },
  publishedAt: { type: Date, default: null },
  nodeCount: { type: Number, required: true },
  renderBlockCount: { type: Number, required: true },
  queryBlockCount: { type: Number, required: true },
  textureCount: { type: Number, required: true },
  sourceBytes: { type: Number, required: true },
  builtBytes: { type: Number, required: true },
}, { _id: false })

const jobSchema = new Schema<StreamedTerrainJobRecord>({
  id: { type: String, required: true },
  revision: { type: String, default: null },
  status: { type: String, required: true },
  progress: { type: Number, required: true, min: 0, max: 1 },
  phase: { type: String, required: true },
  message: { type: String, default: null },
  createdAt: { type: Date, required: true },
  updatedAt: { type: Date, required: true },
}, { _id: false })

const streamedTerrainAssetSchema = new Schema<StreamedTerrainAssetRecord>({
  assetId: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  currentRevision: { type: String, default: null, index: true },
  sourceKey: { type: String, required: true },
  sourceFilename: { type: String, default: null },
  sourceSha256: { type: String, required: true, index: true },
  status: { type: String, enum: ['ready', 'disabled'], default: 'ready', index: true },
  references: { type: Number, default: 0, min: 0 },
  revisions: { type: [revisionSchema], default: [] },
  jobs: { type: [jobSchema], default: [] },
}, {
  timestamps: true,
  versionKey: false,
})

export const StreamedTerrainAssetModel = model<StreamedTerrainAssetRecord>(
  'StreamedTerrainAsset',
  streamedTerrainAssetSchema,
)
