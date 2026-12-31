export const GAUSSIAN_SPLAT_CONFIG_KIND = 'harmony.gaussian-splat' as const
export const GAUSSIAN_SPLAT_CONFIG_SCHEMA_VERSION = 1 as const
export const GAUSSIAN_SPLAT_SOURCE_ASSET_TYPE = 'gaussian-splat' as const
export const GAUSSIAN_SPLAT_CONFIG_ASSET_TYPE = 'gaussian-splat-config' as const

export type GaussianSplatTuple3 = [number, number, number]
export type GaussianSplatQuality = 'auto' | 'low' | 'medium' | 'high' | 'ultra'
export type GaussianSplatAxis = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z'

export interface GaussianSplatAppearance {
  opacity: number
  tint: GaussianSplatTuple3
  brightness: number
}

export interface GaussianSplatClip {
  enabled: boolean
  min: GaussianSplatTuple3
  max: GaussianSplatTuple3
}

export interface GaussianSplatPerformance {
  quality: GaussianSplatQuality
  lod: number | null
  maxGaussians: number | null
}

export interface GaussianSplatRenderDefaults {
  appearance: GaussianSplatAppearance
  clip: GaussianSplatClip
  performance: GaussianSplatPerformance
}

export interface GaussianSplatRuntimeOverrides {
  appearance?: Partial<GaussianSplatAppearance>
  clip?: Partial<GaussianSplatClip>
  performance?: Partial<GaussianSplatPerformance>
}

export interface GaussianSplatSourceSnapshot {
  assetId: string
  contentId: string
  filename: string
  mimeType: string
  byteLength: number
  sha256: string
}

export interface GaussianSplatBounds {
  min: GaussianSplatTuple3
  max: GaussianSplatTuple3
}

export interface GaussianSplatTechnicalMetadata {
  formatVersion: string
  gaussianCount: number
  sourceBounds: GaussianSplatBounds | null
  normalizedBounds: GaussianSplatBounds
  lodLevels: number[]
  chunkCount: number
}

export interface GaussianSplatNormalization {
  sourceUp: GaussianSplatAxis
  sourceForward: GaussianSplatAxis
  unitScale: number
  originOffset: GaussianSplatTuple3
}

export interface GaussianSplatAssetConfig {
  schemaVersion: typeof GAUSSIAN_SPLAT_CONFIG_SCHEMA_VERSION
  kind: typeof GAUSSIAN_SPLAT_CONFIG_KIND
  assetId: string
  source: GaussianSplatSourceSnapshot
  technical: GaussianSplatTechnicalMetadata
  normalization: GaussianSplatNormalization
  defaults: GaussianSplatRenderDefaults
  updatedAt: string
}

export interface GaussianSplatResolvedSettings {
  appearance: GaussianSplatAppearance
  clip: GaussianSplatClip
  performance: GaussianSplatPerformance
}

export interface GaussianSplatManifest {
  assetId: string
  configAssetId: string
  configRevision: string
  configUrl: string
  contentUrl: string
  contentRevision: string
}

const AXES: readonly GaussianSplatAxis[] = ['+X', '-X', '+Y', '-Y', '+Z', '-Z']
const QUALITIES: readonly GaussianSplatQuality[] = ['auto', 'low', 'medium', 'high', 'ultra']

export const DEFAULT_GAUSSIAN_SPLAT_RENDER_DEFAULTS: GaussianSplatRenderDefaults = {
  appearance: {
    opacity: 1,
    tint: [1, 1, 1],
    brightness: 1,
  },
  clip: {
    enabled: false,
    min: [-1, -1, -1],
    max: [1, 1, 1],
  },
  performance: {
    quality: 'auto',
    lod: null,
    maxGaussians: null,
  },
}

export const DEFAULT_GAUSSIAN_SPLAT_NORMALIZATION: GaussianSplatNormalization = {
  sourceUp: '+Y',
  sourceForward: '+Z',
  unitScale: 1,
  originOffset: [0, 0, 0],
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function tuple3(
  value: unknown,
  fallback: GaussianSplatTuple3,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
): GaussianSplatTuple3 {
  if (!Array.isArray(value) || value.length !== 3) {
    return [...fallback] as GaussianSplatTuple3
  }
  return value.map((entry, index) => clamp(finite(entry, fallback[index]!), min, max)) as GaussianSplatTuple3
}

function positiveIntegerOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

function nonNegativeIntegerOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const number = Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : null
}

export function clampGaussianSplatAppearance(
  value: Partial<GaussianSplatAppearance> | null | undefined,
  fallback: GaussianSplatAppearance = DEFAULT_GAUSSIAN_SPLAT_RENDER_DEFAULTS.appearance,
): GaussianSplatAppearance {
  const raw = isRecord(value) ? value : {}
  return {
    opacity: clamp(finite(raw.opacity, fallback.opacity), 0, 1),
    tint: tuple3(raw.tint, fallback.tint, 0, 8),
    brightness: clamp(finite(raw.brightness, fallback.brightness), 0, 8),
  }
}

export function clampGaussianSplatClip(
  value: Partial<GaussianSplatClip> | null | undefined,
  fallback: GaussianSplatClip = DEFAULT_GAUSSIAN_SPLAT_RENDER_DEFAULTS.clip,
): GaussianSplatClip {
  const raw = isRecord(value) ? value : {}
  const min = tuple3(raw.min, fallback.min)
  const max = tuple3(raw.max, fallback.max)
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    min: [Math.min(min[0], max[0]), Math.min(min[1], max[1]), Math.min(min[2], max[2])],
    max: [Math.max(min[0], max[0]), Math.max(min[1], max[1]), Math.max(min[2], max[2])],
  }
}

export function clampGaussianSplatPerformance(
  value: Partial<GaussianSplatPerformance> | null | undefined,
  fallback: GaussianSplatPerformance = DEFAULT_GAUSSIAN_SPLAT_RENDER_DEFAULTS.performance,
): GaussianSplatPerformance {
  const raw = isRecord(value) ? value : {}
  const quality = QUALITIES.includes(raw.quality as GaussianSplatQuality)
    ? raw.quality as GaussianSplatQuality
    : fallback.quality
  const lod = Object.prototype.hasOwnProperty.call(raw, 'lod') ? raw.lod : fallback.lod
  const maxGaussians = Object.prototype.hasOwnProperty.call(raw, 'maxGaussians')
    ? raw.maxGaussians
    : fallback.maxGaussians
  return {
    quality,
    lod: nonNegativeIntegerOrNull(lod),
    maxGaussians: positiveIntegerOrNull(maxGaussians),
  }
}

export function clampGaussianSplatRenderDefaults(
  value: Partial<GaussianSplatRenderDefaults> | null | undefined,
): GaussianSplatRenderDefaults {
  const raw = isRecord(value) ? value : {}
  return {
    appearance: clampGaussianSplatAppearance(raw.appearance as Partial<GaussianSplatAppearance> | undefined),
    clip: clampGaussianSplatClip(raw.clip as Partial<GaussianSplatClip> | undefined),
    performance: clampGaussianSplatPerformance(raw.performance as Partial<GaussianSplatPerformance> | undefined),
  }
}

export function clampGaussianSplatNormalization(
  value: Partial<GaussianSplatNormalization> | null | undefined,
): GaussianSplatNormalization {
  const raw = isRecord(value) ? value : {}
  const sourceUp = AXES.includes(raw.sourceUp as GaussianSplatAxis)
    ? raw.sourceUp as GaussianSplatAxis
    : DEFAULT_GAUSSIAN_SPLAT_NORMALIZATION.sourceUp
  let sourceForward = AXES.includes(raw.sourceForward as GaussianSplatAxis)
    ? raw.sourceForward as GaussianSplatAxis
    : DEFAULT_GAUSSIAN_SPLAT_NORMALIZATION.sourceForward
  if (sourceForward.slice(1) === sourceUp.slice(1)) {
    sourceForward = sourceUp === '+Y' || sourceUp === '-Y' ? '+Z' : '+Y'
  }
  const unitScale = clamp(finite(raw.unitScale, DEFAULT_GAUSSIAN_SPLAT_NORMALIZATION.unitScale), 1e-9, 1e9)
  return {
    sourceUp,
    sourceForward,
    unitScale,
    originOffset: tuple3(raw.originOffset, DEFAULT_GAUSSIAN_SPLAT_NORMALIZATION.originOffset),
  }
}

export function resolveGaussianSplatSettings(
  defaults: GaussianSplatRenderDefaults,
  overrides?: GaussianSplatRuntimeOverrides | null,
): GaussianSplatResolvedSettings {
  const normalizedDefaults = clampGaussianSplatRenderDefaults(defaults)
  const rawOverrides = isRecord(overrides) ? overrides : {}
  const appearanceOverride = isRecord(rawOverrides.appearance) ? rawOverrides.appearance : {}
  const clipOverride = isRecord(rawOverrides.clip) ? rawOverrides.clip : {}
  const performanceOverride = isRecord(rawOverrides.performance) ? rawOverrides.performance : {}
  return {
    appearance: clampGaussianSplatAppearance({ ...normalizedDefaults.appearance, ...appearanceOverride }),
    clip: clampGaussianSplatClip({ ...normalizedDefaults.clip, ...clipOverride }),
    performance: clampGaussianSplatPerformance({ ...normalizedDefaults.performance, ...performanceOverride }),
  }
}

export function isGaussianSplatAssetConfig(value: unknown): value is GaussianSplatAssetConfig {
  if (!isRecord(value)) return false
  if (value.kind !== GAUSSIAN_SPLAT_CONFIG_KIND) return false
  if (value.schemaVersion !== GAUSSIAN_SPLAT_CONFIG_SCHEMA_VERSION) return false
  if (typeof value.assetId !== 'string' || !value.assetId.trim()) return false
  const source = value.source
  return isRecord(source)
    && typeof source.assetId === 'string'
    && typeof source.contentId === 'string'
    && typeof source.sha256 === 'string'
    && Number.isFinite(source.byteLength)
}

export function assertGaussianSplatAssetConfig(value: unknown): asserts value is GaussianSplatAssetConfig {
  if (!isGaussianSplatAssetConfig(value)) {
    throw new Error('无效的高斯泼溅配置资产')
  }
}

/**
 * Replaces server-owned fields while preserving only explicitly editable fields
 * from an incoming Admin request.
 */
export function createGaussianSplatAssetConfig(input: {
  assetId: string
  source: GaussianSplatSourceSnapshot
  technical: GaussianSplatTechnicalMetadata
  normalization?: Partial<GaussianSplatNormalization>
  defaults?: Partial<GaussianSplatRenderDefaults>
  updatedAt?: string
}): GaussianSplatAssetConfig {
  return {
    schemaVersion: GAUSSIAN_SPLAT_CONFIG_SCHEMA_VERSION,
    kind: GAUSSIAN_SPLAT_CONFIG_KIND,
    assetId: input.assetId,
    source: { ...input.source },
    technical: {
      ...input.technical,
      sourceBounds: input.technical.sourceBounds
        ? { min: [...input.technical.sourceBounds.min], max: [...input.technical.sourceBounds.max] }
        : null,
      normalizedBounds: {
        min: [...input.technical.normalizedBounds.min],
        max: [...input.technical.normalizedBounds.max],
      },
      lodLevels: [...input.technical.lodLevels],
    },
    normalization: clampGaussianSplatNormalization(input.normalization),
    defaults: clampGaussianSplatRenderDefaults(input.defaults),
    updatedAt: input.updatedAt ?? new Date().toISOString(),
  }
}
