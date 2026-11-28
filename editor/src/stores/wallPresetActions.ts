import type { Object3D } from 'three'
import Loader from '@schema/loader'
import type { SceneMaterialTextureRef, SceneNode, SceneNodeComponentState, SceneNodeMaterial } from '@schema/core'
import {
  WALL_COMPONENT_TYPE,
  WALL_DEFAULT_BODY_HEIGHT,
  WALL_DEFAULT_BODY_OFFSET_Y,
  WALL_DEFAULT_HEIGHT,
  WALL_DEFAULT_POST_HEIGHT,
  WALL_DEFAULT_REPEAT_INSTANCE_STEP,
  WALL_DEFAULT_POST_SPACING,
  WALL_DEFAULT_POST_WIDTH,
  WALL_DEFAULT_THICKNESS,
  WALL_DEFAULT_WIDTH,
  createDefaultWallTextureMapping,
  normalizeWallBodyTextureLayout,
  normalizeWallBodyVerticalAnchor,
  normalizeWallPostFacing,
  normalizeWallTextureMapping,
  type WallComponentProps,
} from '@schema/components'
import { normalizeWallRenderMode } from '@schema/wallRenderMode'
import type { ProjectAsset } from '@/types/project-asset'
import { useAssetCacheStore } from './assetCacheStore'
import { extractExtension } from '@/utils/blob'
import { ASSET_THUMBNAIL_HEIGHT, ASSET_THUMBNAIL_WIDTH } from '@/utils/assetThumbnail'
import { loadTextureFromFile } from '@/utils/textureAsset'
import { prepareWallPreviewImportedObject, renderWallPresetThumbnailDataUrl } from '@/utils/wallPresetSceneGraphPreview'
import {
  WALL_PRESET_FORMAT_VERSION,
  buildWallPresetFilename,
  isWallPresetFilename,
  type StrictWallPresetWallProps,
  type WallForwardAxis,
  type WallUvAxis,
  type WallPresetData,
  type WallPresetMaterialPatch,
} from '@/utils/wallPreset'
import { buildAssetDependencySubset, isSceneAssetRegistry } from '@/utils/assetDependencySubset'
import {
  normalizeAssetIdWithRegistry,
  normalizeMaterialLikeTextureAssetIds,
} from '@/utils/assetRegistryIdNormalization'

export type WallPresetStoreLike = {
  nodes: SceneNode[]
  selectedNodeId: string | null
  assetCatalog: Record<string, ProjectAsset[]> | null
  assetRegistry: Record<string, any>
  materials: Array<{ id: string; name: string; type: string } & Record<string, any>>

  getAsset: (id: string) => ProjectAsset | null
  registerAsset: (asset: ProjectAsset, options: any) => ProjectAsset
  setActiveDirectory: (categoryId: string) => void
  selectAsset: (assetId: string) => void
  resolveConfigAssetSaveDirectoryId: () => string

  addNodeComponent: <T extends string>(nodeId: string, type: T) => any
  updateNodeComponentProps: (nodeId: string, componentId: string, patch: any) => boolean
  setNodeMaterials: (nodeId: string, materials: SceneNodeMaterial[]) => boolean
  ensurePrefabDependencies: (assetIds: string[], options: any) => Promise<void>
}

export type WallPresetActionsDeps = {
  WALL_PRESET_PREVIEW_COLOR: string

  generateUuid: () => string
  normalizePrefabName: (value: string | null | undefined) => string

  // Node helpers
  findNodeById: (nodes: SceneNode[], id: string) => SceneNode | null
  nodeSupportsMaterials: (node: SceneNode | null | undefined) => boolean

  // Material helpers
  extractMaterialProps: (material: SceneNodeMaterial | null | undefined) => any
  materialUpdateToProps: (update: any) => any
  mergeMaterialProps: (base: any, overrides?: any) => any
  createMaterialProps: (overrides?: any) => any
  createNodeMaterial: (props: any, options: { id?: string; name?: string; type?: any }) => SceneNodeMaterial
  DEFAULT_SCENE_MATERIAL_TYPE: string
}

export const BUILTIN_AIR_WALL_PRESET_ASSET_ID = 'builtin:wall-preset:air-wall'

const BUILTIN_AIR_WALL_PRESET_NAME = '空气墙'
const BUILTIN_AIR_WALL_PRESET_FILENAME = buildWallPresetFilename(BUILTIN_AIR_WALL_PRESET_NAME)
const BUILTIN_AIR_WALL_PRESET_PREVIEW_COLOR = '#7986CB'

export const BUILTIN_AIR_WALL_PRESET: WallPresetData = {
  kind: 'wall-preset',
  formatVersion: WALL_PRESET_FORMAT_VERSION,
  name: BUILTIN_AIR_WALL_PRESET_NAME,
  wallProps: {
    height: WALL_DEFAULT_HEIGHT,
    width: WALL_DEFAULT_WIDTH,
    thickness: WALL_DEFAULT_THICKNESS,
    wallBaseOffsetLocal: { x: 0, y: 0, z: 0 },
    bodyMaterialConfigId: null,
    wallRenderMode: 'stretch',
    repeatInstanceStep: WALL_DEFAULT_REPEAT_INSTANCE_STEP,
    forbidden: false,
    isAirWall: true,
    bodyAssetId: null,
    bodyTextureAssetId: null,
    bodyTextureLayout: 'stretch',
    bodyHeightMeters: WALL_DEFAULT_BODY_HEIGHT,
    bodyVerticalAnchor: 'fill',
    bodyOffsetY: WALL_DEFAULT_BODY_OFFSET_Y,
    postTextureAssetId: null,
    postSpacingMeters: WALL_DEFAULT_POST_SPACING,
    postWidthMeters: WALL_DEFAULT_POST_WIDTH,
    postHeightMeters: WALL_DEFAULT_POST_HEIGHT,
    postOffsetLocal: { x: 0, y: 0, z: 0 },
    bodyTextureMapping: createDefaultWallTextureMapping(),
    postTextureMapping: createDefaultWallTextureMapping(),
    postFacing: 'wall',
    bodyOrientation: { forwardAxis: '+z', yawDeg: 0 },
    bodyUvAxis: 'auto',
    headAssetId: null,
    headTextureAssetId: null,
    headTextureMapping: createDefaultWallTextureMapping(),
    headAssetHeight: 0,
    headOrientation: { forwardAxis: '+z', yawDeg: 0 },
    headUvAxis: 'auto',
    footAssetId: null,
    footTextureAssetId: null,
    footTextureMapping: createDefaultWallTextureMapping(),
    footAssetHeight: 0,
    footOrientation: { forwardAxis: '+z', yawDeg: 0 },
    footUvAxis: 'auto',
    bodyEndCapAssetId: null,
    bodyEndCapOffsetLocal: { x: 0, y: 0, z: 0 },
    bodyEndCapOrientation: { forwardAxis: '+z', yawDeg: 0 },
    headEndCapAssetId: null,
    headEndCapOffsetLocal: { x: 0, y: 0, z: 0 },
    headEndCapOrientation: { forwardAxis: '+z', yawDeg: 0 },
    footEndCapAssetId: null,
    footEndCapOffsetLocal: { x: 0, y: 0, z: 0 },
    footEndCapOrientation: { forwardAxis: '+z', yawDeg: 0 },
    cornerModels: [],
  },
  materialOrder: [],
  materialPatches: {},
}

function isWallPresetAsset(asset: ProjectAsset | null | undefined): asset is ProjectAsset {
  if (!asset) {
    return false
  }
  const extension = typeof asset.extension === 'string' ? asset.extension.trim().toLowerCase() : ''
  if (extension === 'wall') {
    return true
  }
  return isWallPresetFilename(asset.description ?? asset.name ?? asset.downloadUrl ?? asset.id ?? null)
}

export const BUILTIN_WALL_PRESET_ASSETS: ProjectAsset[] = [
  {
    id: BUILTIN_AIR_WALL_PRESET_ASSET_ID,
    name: BUILTIN_AIR_WALL_PRESET_NAME,
    type: 'prefab',
    downloadUrl: BUILTIN_AIR_WALL_PRESET_ASSET_ID,
    previewColor: BUILTIN_AIR_WALL_PRESET_PREVIEW_COLOR,
    thumbnail: null,
    description: BUILTIN_AIR_WALL_PRESET_FILENAME,
    gleaned: true,
    extension: 'wall',
  },
]

function normalizeOptionalAssetId(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  return raw.length ? raw : null
}

function buildWallPresetDependencyAliasMap(
  preset: WallPresetData | null | undefined,
): Map<string, string> {
  const aliases = new Map<string, string>()
  const registry = (preset?.assetRegistry ?? null) as Record<string, unknown> | null
  if (!registry || typeof registry !== 'object') {
    return aliases
  }

  Object.entries(registry).forEach(([registryKey, rawEntry]) => {
    const normalizedKey = normalizeOptionalAssetId(registryKey)
    if (!normalizedKey || !rawEntry || typeof rawEntry !== 'object') {
      return
    }
    aliases.set(normalizedKey, normalizedKey)

    const entry = rawEntry as Record<string, unknown>
    const serverAssetId = normalizeOptionalAssetId(entry.serverAssetId)
    if (serverAssetId) {
      aliases.set(serverAssetId, normalizedKey)
    }
  })

  return aliases
}

function normalizeWallPresetDependencyAssetId(assetId: unknown, aliases: Map<string, string>): string | null {
  const normalizedAssetId = normalizeOptionalAssetId(assetId)
  if (!normalizedAssetId) {
    return null
  }
  return aliases.get(normalizedAssetId) ?? normalizedAssetId
}

export function collectWallPresetDependencyAssetIds(
  preset: WallPresetData | null | undefined,
): string[] {
  if (!preset) {
    return []
  }

  const wallProps = preset.wallProps
  const aliases = buildWallPresetDependencyAliasMap(preset)
  const wallAssetIds = [
    wallProps.bodyAssetId,
    wallProps.bodyTextureAssetId,
    wallProps.postTextureAssetId,
    wallProps.headAssetId,
    wallProps.headTextureAssetId,
    wallProps.footAssetId,
    wallProps.footTextureAssetId,
    wallProps.bodyEndCapAssetId,
    wallProps.headEndCapAssetId,
    wallProps.footEndCapAssetId,
  ]
  const registryAssetIds = Object.keys((preset.assetRegistry ?? {}) as Record<string, unknown>)
  const cornerAssetIds = (((wallProps as any).cornerModels ?? []) as any[])
    .flatMap((rule) => [
      rule?.bodyAssetId,
      rule?.headAssetId,
      rule?.footAssetId,
      rule?.bodyTextureAssetId,
      rule?.headTextureAssetId,
      rule?.footTextureAssetId,
    ])
  const textureAssetIds = Object.values(preset.materialPatches ?? {}).flatMap((patch) => {
    const textures = ((patch as any)?.props as any)?.textures as Record<string, any> | null | undefined
    if (!textures || typeof textures !== 'object') {
      return []
    }
    return Object.values(textures).map((ref) => (typeof ref?.assetId === 'string' ? ref.assetId.trim() : ''))
  })

  const normalizedAssetIds = Array.from(
    new Set(
      [
        ...wallAssetIds,
        ...registryAssetIds,
        ...cornerAssetIds,
        ...textureAssetIds,
      ]
        .map((assetId) => normalizeWallPresetDependencyAssetId(assetId, aliases))
        .filter((assetId): assetId is string => Boolean(assetId)),
    ),
  )
  return normalizedAssetIds
}

function deduplicateNodeMaterialsById(materials: SceneNodeMaterial[]): SceneNodeMaterial[] {
  const seen = new Set<string>()
  const deduplicated: SceneNodeMaterial[] = []
  for (const entry of materials) {
    const id = typeof entry?.id === 'string' ? entry.id.trim() : ''
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)
    deduplicated.push(entry)
  }
  return deduplicated
}

function normalizeWallNodeMaterials(materials: SceneNodeMaterial[], preferredBodyId: unknown): SceneNodeMaterial[] {
  const deduplicated = deduplicateNodeMaterialsById(materials)
  if (!deduplicated.length) {
    return deduplicated
  }

  const materialIds = deduplicated
    .map((entry) => (typeof entry?.id === 'string' ? entry.id.trim() : ''))
    .filter((value) => value.length > 0)
  const resolvedBodyId = resolveWallBodyMaterialConfigId(materialIds, preferredBodyId)

  let bodyKept = false
  return deduplicated.filter((entry) => {
    const id = typeof entry?.id === 'string' ? entry.id.trim() : ''
    const name = typeof (entry as any)?.name === 'string' ? (entry as any).name.trim().toLowerCase() : ''
    if (name !== 'body') {
      return true
    }
    if (resolvedBodyId && id === resolvedBodyId) {
      bodyKept = true
      return true
    }
    if (!resolvedBodyId && !bodyKept) {
      bodyKept = true
      return true
    }
    return false
  })
}

function resolveWallBodyMaterialConfigId(materialIds: string[], preferredId: unknown): string | null {
  const normalizedPreferredId = normalizeOptionalAssetId(preferredId)
  if (normalizedPreferredId && materialIds.includes(normalizedPreferredId)) {
    return normalizedPreferredId
  }
  return materialIds[0] ?? null
}

function resolveWallPresetMaterialPatchId(key: string, patch: Record<string, unknown>): string {
  const normalizedPatchId = normalizeOptionalAssetId(patch.id)
  if (normalizedPatchId) {
    return normalizedPatchId
  }
  return typeof key === 'string' ? key.trim() : ''
}

function buildWallComponentPropsPatchFromPreset(wallProps: StrictWallPresetWallProps): Partial<WallComponentProps> {
  return {
    height: wallProps.height,
    width: wallProps.width,
    thickness: wallProps.thickness,
    wallBaseOffsetLocal: wallProps.wallBaseOffsetLocal,
    bodyMaterialConfigId: wallProps.bodyMaterialConfigId ?? null,
    wallRenderMode: normalizeWallRenderMode(wallProps.wallRenderMode, 'stretch'),
    repeatInstanceStep: wallProps.repeatInstanceStep,
    forbidden: wallProps.forbidden,
    isAirWall: wallProps.isAirWall,
    bodyAssetId: wallProps.bodyAssetId ?? null,
    bodyTextureAssetId: wallProps.bodyTextureAssetId ?? null,
    bodyTextureLayout: wallProps.bodyTextureLayout,
    bodyHeightMeters: wallProps.bodyHeightMeters,
    bodyVerticalAnchor: wallProps.bodyVerticalAnchor,
    bodyOffsetY: wallProps.bodyOffsetY,
    postTextureAssetId: wallProps.postTextureAssetId ?? null,
    postSpacingMeters: wallProps.postSpacingMeters,
    postWidthMeters: wallProps.postWidthMeters,
    postHeightMeters: wallProps.postHeightMeters,
    postOffsetLocal: wallProps.postOffsetLocal,
    bodyTextureMapping: wallProps.bodyTextureMapping,
    postTextureMapping: wallProps.postTextureMapping,
    postFacing: wallProps.postFacing,
    bodyOrientation: wallProps.bodyOrientation,
    bodyUvAxis: wallProps.bodyUvAxis,
    headAssetId: wallProps.headAssetId ?? null,
    headTextureAssetId: wallProps.headTextureAssetId ?? null,
    headTextureMapping: wallProps.headTextureMapping,
    headAssetHeight: wallProps.headAssetHeight,
    headOrientation: wallProps.headOrientation,
    headUvAxis: wallProps.headUvAxis,
    footAssetId: wallProps.footAssetId ?? null,
    footTextureAssetId: wallProps.footTextureAssetId ?? null,
    footTextureMapping: wallProps.footTextureMapping,
    footAssetHeight: wallProps.footAssetHeight,
    footOrientation: wallProps.footOrientation,
    footUvAxis: wallProps.footUvAxis,
    bodyEndCapAssetId: wallProps.bodyEndCapAssetId ?? null,
    bodyEndCapOffsetLocal: wallProps.bodyEndCapOffsetLocal,
    bodyEndCapOrientation: wallProps.bodyEndCapOrientation,
    headEndCapAssetId: wallProps.headEndCapAssetId ?? null,
    headEndCapOffsetLocal: wallProps.headEndCapOffsetLocal,
    headEndCapOrientation: wallProps.headEndCapOrientation,
    footEndCapAssetId: wallProps.footEndCapAssetId ?? null,
    footEndCapOffsetLocal: wallProps.footEndCapOffsetLocal,
    footEndCapOrientation: wallProps.footEndCapOrientation,
    cornerModels: wallProps.cornerModels ?? [],
  }
}

function normalizeWallPresetWallPropsAssetIds(
  wallProps: StrictWallPresetWallProps,
  presetAssetRegistry: Record<string, unknown> | null | undefined,
): StrictWallPresetWallProps {
  return {
    ...wallProps,
    bodyAssetId: normalizeAssetIdWithRegistry(wallProps.bodyAssetId, presetAssetRegistry),
    bodyTextureAssetId: normalizeAssetIdWithRegistry(wallProps.bodyTextureAssetId, presetAssetRegistry),
    postTextureAssetId: normalizeAssetIdWithRegistry(wallProps.postTextureAssetId, presetAssetRegistry),
    headAssetId: normalizeAssetIdWithRegistry(wallProps.headAssetId, presetAssetRegistry),
    headTextureAssetId: normalizeAssetIdWithRegistry(wallProps.headTextureAssetId, presetAssetRegistry),
    footAssetId: normalizeAssetIdWithRegistry(wallProps.footAssetId, presetAssetRegistry),
    footTextureAssetId: normalizeAssetIdWithRegistry(wallProps.footTextureAssetId, presetAssetRegistry),
    bodyEndCapAssetId: normalizeAssetIdWithRegistry(wallProps.bodyEndCapAssetId, presetAssetRegistry),
    headEndCapAssetId: normalizeAssetIdWithRegistry(wallProps.headEndCapAssetId, presetAssetRegistry),
    footEndCapAssetId: normalizeAssetIdWithRegistry(wallProps.footEndCapAssetId, presetAssetRegistry),
    cornerModels: (wallProps.cornerModels ?? []).map((entry) => ({
      ...entry,
      bodyAssetId: normalizeAssetIdWithRegistry(entry.bodyAssetId, presetAssetRegistry),
      headAssetId: normalizeAssetIdWithRegistry(entry.headAssetId, presetAssetRegistry),
      footAssetId: normalizeAssetIdWithRegistry(entry.footAssetId, presetAssetRegistry),
      bodyTextureAssetId: normalizeAssetIdWithRegistry(entry.bodyTextureAssetId, presetAssetRegistry),
      headTextureAssetId: normalizeAssetIdWithRegistry(entry.headTextureAssetId, presetAssetRegistry),
      footTextureAssetId: normalizeAssetIdWithRegistry(entry.footTextureAssetId, presetAssetRegistry),
    })),
  }
}

export function normalizeWallPresetDataAssetIds(preset: WallPresetData): WallPresetData {
  const presetAssetRegistry = isSceneAssetRegistry(preset.assetRegistry)
    ? preset.assetRegistry
    : null
  return {
    ...preset,
    wallProps: normalizeWallPresetWallPropsAssetIds(preset.wallProps, presetAssetRegistry),
  }
}

export { buildWallComponentPropsPatchFromPreset }

function assertStrictWallPresetWallProps(value: unknown): StrictWallPresetWallProps {
  if (!value || typeof value !== 'object') {
    throw new Error('墙体预设 wallProps 格式无效')
  }
  const record = value as Record<string, unknown>
  const requiredNumber = (key: string): number => {
    const raw = record[key]
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${key}`)
    }
    return raw
  }
  const requiredBoolean = (key: string): boolean => {
    const raw = record[key]
    if (typeof raw !== 'boolean') {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${key}`)
    }
    return raw
  }
  const optionalBoolean = (key: string, fallback = false): boolean => {
    const raw = record[key]
    return typeof raw === 'boolean' ? raw : fallback
  }
  const optionalMaterialConfigId = (key: string): string | null => {
    const raw = record[key]
    if (raw == null) {
      return null
    }
    if (typeof raw !== 'string') {
      return null
    }
    const trimmed = raw.trim()
    return trimmed.length ? trimmed : null
  }
  const optionalRepeatInstanceStep = (): number => {
    const raw = record.repeatInstanceStep
    const num = typeof raw === 'number' ? raw : Number(raw)
    if (!Number.isFinite(num) || num <= 0) {
      return WALL_DEFAULT_REPEAT_INSTANCE_STEP
    }
    return num
  }
  const optionalPostSpacingMeters = (): number => {
    const raw = record.postSpacingMeters
    const num = typeof raw === 'number' ? raw : Number(raw)
    return Number.isFinite(num) && num > 0 ? num : WALL_DEFAULT_POST_SPACING
  }
  const optionalPostDimension = (
    key: 'postWidthMeters' | 'postHeightMeters',
    fallback: number,
  ): number => {
    const raw = record[key]
    const num = typeof raw === 'number' ? raw : Number(raw)
    return Number.isFinite(num) && num >= 0 ? num : fallback
  }
  const optionalBodyNumber = (
    key: 'bodyHeightMeters' | 'bodyOffsetY',
    fallback: number,
    min?: number,
  ): number => {
    const raw = record[key]
    const num = typeof raw === 'number' ? raw : Number(raw)
    if (!Number.isFinite(num)) {
      return fallback
    }
    return min === undefined ? num : Math.max(min, num)
  }

  const requiredJointTrim = (raw: unknown, label: string): { start: number; end: number } => {
    if (!raw || typeof raw !== 'object') {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${label}`)
    }
    const obj = raw as Record<string, unknown>
    const start = typeof obj.start === 'number' ? obj.start : Number(obj.start)
    const end = typeof obj.end === 'number' ? obj.end : Number(obj.end)
    if (!Number.isFinite(start)) {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${label}.start`)
    }
    if (!Number.isFinite(end)) {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${label}.end`)
    }
    return {
      start: Math.max(0, start),
      end: Math.max(0, end),
    }
  }
  const requiredAssetIdOrNull = (key: string): string | null => {
    const raw = record[key]
    if (raw === null) {
      return null
    }
    const normalized = normalizeOptionalAssetId(raw)
    if (!normalized) {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${key}`)
    }
    return normalized
  }
  const optionalAssetIdOrNull = (key: string): string | null => {
    const raw = record[key]
    if (raw == null) {
      return null
    }
    const normalized = normalizeOptionalAssetId(raw)
    if (!normalized) {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${key}`)
    }
    return normalized
  }

  const requiredForwardAxis = (value: unknown, label: string): WallForwardAxis => {
    if (value === '+x' || value === '-x' || value === '+z' || value === '-z') {
      return value
    }
    throw new Error(`墙体预设 wallProps 缺少或无效字段: ${label}`)
  }

  const requiredYawDeg = (value: unknown, label: string): number => {
    const num = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(num)) {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${label}`)
    }
    return Math.max(-180, Math.min(180, num))
  }

  const requiredOrientation = (value: unknown, label: string): { forwardAxis: WallForwardAxis; yawDeg: number } => {
    if (!value || typeof value !== 'object') {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${label}`)
    }
    const obj = value as Record<string, unknown>
    return {
      forwardAxis: requiredForwardAxis(obj.forwardAxis, `${label}.forwardAxis`),
      yawDeg: requiredYawDeg(obj.yawDeg, `${label}.yawDeg`),
    }
  }

  const optionalUvAxis = (value: unknown, fallback: WallUvAxis = 'auto'): WallUvAxis => {
    return value === 'u' || value === 'v' || value === 'auto' ? value : fallback
  }

  const requiredOffsetLocal = (value: unknown, label: string): { x: number; y: number; z: number } => {
    if (!value || typeof value !== 'object') {
      throw new Error(`墙体预设 wallProps 缺少或无效字段: ${label}`)
    }
    const obj = value as Record<string, unknown>
    const requiredAxis = (axis: 'x' | 'y' | 'z'): number => {
      const raw = obj[axis]
      const num = typeof raw === 'number' ? raw : Number(raw)
      if (!Number.isFinite(num)) {
        throw new Error(`墙体预设 wallProps 缺少或无效字段: ${label}.${axis}`)
      }
      return num
    }
    return {
      x: requiredAxis('x'),
      y: requiredAxis('y'),
      z: requiredAxis('z'),
    }
  }

  const cornerModelsRaw = record.cornerModels
  if (!Array.isArray(cornerModelsRaw)) {
    throw new Error('墙体预设 wallProps 缺少或无效字段: cornerModels')
  }

  const cornerModels = cornerModelsRaw.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`墙体预设 wallProps.cornerModels[${index}] 格式无效`)
    }
    const row = entry as Record<string, unknown>
    const bodyAssetId = row.bodyAssetId === null ? null : normalizeOptionalAssetId(row.bodyAssetId)
    const headAssetId = row.headAssetId === null ? null : normalizeOptionalAssetId(row.headAssetId)
    const footAssetId = row.footAssetId === null ? null : normalizeOptionalAssetId(row.footAssetId)
    const optionalCornerTextureAssetId = (key: string): string | null => {
      const raw = row[key]
      if (raw == null) {
        return null
      }
      const normalized = normalizeOptionalAssetId(raw)
      if (!normalized) {
        throw new Error(`墙体预设 wallProps.cornerModels[${index}] 缺少或无效字段: ${key}`)
      }
      return normalized
    }
    if (row.bodyAssetId !== null && bodyAssetId === null) {
      throw new Error(`墙体预设 wallProps.cornerModels[${index}] 缺少或无效字段: bodyAssetId`)
    }
    if (row.headAssetId !== null && headAssetId === null) {
      throw new Error(`墙体预设 wallProps.cornerModels[${index}] 缺少或无效字段: headAssetId`)
    }
    if (row.footAssetId !== null && footAssetId === null) {
      throw new Error(`墙体预设 wallProps.cornerModels[${index}] 缺少或无效字段: footAssetId`)
    }
    const angle = typeof row.angle === 'number' && Number.isFinite(row.angle) ? row.angle : Number.NaN
    const tolerance = typeof row.tolerance === 'number' && Number.isFinite(row.tolerance) ? row.tolerance : Number.NaN
    if (!Number.isFinite(angle)) {
      throw new Error(`墙体预设 wallProps.cornerModels[${index}] 缺少或无效字段: angle`)
    }
    if (!Number.isFinite(tolerance)) {
      throw new Error(`墙体预设 wallProps.cornerModels[${index}] 缺少或无效字段: tolerance`)
    }
    const bodyForwardAxis = requiredForwardAxis(row.bodyForwardAxis, `cornerModels[${index}].bodyForwardAxis`)
    const bodyYawDeg = requiredYawDeg(row.bodyYawDeg, `cornerModels[${index}].bodyYawDeg`)
    const headForwardAxis = requiredForwardAxis(row.headForwardAxis, `cornerModels[${index}].headForwardAxis`)
    const headYawDeg = requiredYawDeg(row.headYawDeg, `cornerModels[${index}].headYawDeg`)
    const footForwardAxis = requiredForwardAxis(row.footForwardAxis, `cornerModels[${index}].footForwardAxis`)
    const footYawDeg = requiredYawDeg(row.footYawDeg, `cornerModels[${index}].footYawDeg`)
    const bodyOffsetLocal = requiredOffsetLocal(row.bodyOffsetLocal, `cornerModels[${index}].bodyOffsetLocal`)
    const headOffsetLocal = requiredOffsetLocal(row.headOffsetLocal, `cornerModels[${index}].headOffsetLocal`)
    const footOffsetLocal = requiredOffsetLocal(row.footOffsetLocal, `cornerModels[${index}].footOffsetLocal`)
    return {
      bodyAssetId: bodyAssetId ?? null,
      headAssetId: headAssetId ?? null,
      footAssetId: footAssetId ?? null,
      bodyTextureAssetId: optionalCornerTextureAssetId('bodyTextureAssetId'),
      headTextureAssetId: optionalCornerTextureAssetId('headTextureAssetId'),
      footTextureAssetId: optionalCornerTextureAssetId('footTextureAssetId'),
      bodyOffsetLocal,
      headOffsetLocal,
      footOffsetLocal,
      bodyForwardAxis,
      bodyYawDeg,
      headForwardAxis,
      headYawDeg,
      footForwardAxis,
      footYawDeg,
      angle,
      tolerance,
      jointTrim: requiredJointTrim(row.jointTrim, `cornerModels[${index}].jointTrim`),
    }
  })

  return {
    height: requiredNumber('height'),
    width: requiredNumber('width'),
    thickness: requiredNumber('thickness'),
    wallBaseOffsetLocal: record.wallBaseOffsetLocal
      ? requiredOffsetLocal(record.wallBaseOffsetLocal, 'wallBaseOffsetLocal')
      : { x: 0, y: 0, z: 0 },
    bodyMaterialConfigId: optionalMaterialConfigId('bodyMaterialConfigId'),
    wallRenderMode: normalizeWallRenderMode(record.wallRenderMode, 'stretch'),
    repeatInstanceStep: optionalRepeatInstanceStep(),
    forbidden: optionalBoolean('forbidden', false),
    isAirWall: requiredBoolean('isAirWall'),
    bodyAssetId: requiredAssetIdOrNull('bodyAssetId'),
    bodyTextureAssetId: optionalAssetIdOrNull('bodyTextureAssetId'),
    bodyTextureLayout: normalizeWallBodyTextureLayout(record.bodyTextureLayout, 'stretch'),
    bodyHeightMeters: optionalBodyNumber('bodyHeightMeters', WALL_DEFAULT_BODY_HEIGHT, 0),
    bodyVerticalAnchor: normalizeWallBodyVerticalAnchor(record.bodyVerticalAnchor, 'fill'),
    bodyOffsetY: optionalBodyNumber('bodyOffsetY', WALL_DEFAULT_BODY_OFFSET_Y),
    postTextureAssetId: optionalAssetIdOrNull('postTextureAssetId'),
    postSpacingMeters: optionalPostSpacingMeters(),
    postWidthMeters: optionalPostDimension('postWidthMeters', WALL_DEFAULT_POST_WIDTH),
    postHeightMeters: optionalPostDimension('postHeightMeters', WALL_DEFAULT_POST_HEIGHT),
    postOffsetLocal: record.postOffsetLocal
      ? requiredOffsetLocal(record.postOffsetLocal, 'postOffsetLocal')
      : { x: 0, y: 0, z: 0 },
    bodyTextureMapping: normalizeWallTextureMapping(record.bodyTextureMapping),
    postTextureMapping: normalizeWallTextureMapping(record.postTextureMapping),
    postFacing: normalizeWallPostFacing(record.postFacing, 'wall'),
    bodyOrientation: requiredOrientation(record.bodyOrientation, 'bodyOrientation') as any,
    bodyUvAxis: optionalUvAxis(record.bodyUvAxis, 'auto'),
    headAssetId: requiredAssetIdOrNull('headAssetId'),
    headTextureAssetId: optionalAssetIdOrNull('headTextureAssetId'),
    headTextureMapping: normalizeWallTextureMapping(record.headTextureMapping),
    headAssetHeight: Math.max(0, requiredNumber('headAssetHeight')),
    headOrientation: requiredOrientation(record.headOrientation, 'headOrientation') as any,
    headUvAxis: optionalUvAxis(record.headUvAxis, optionalUvAxis(record.bodyUvAxis, 'auto')),
    footAssetId: requiredAssetIdOrNull('footAssetId'),
    footTextureAssetId: optionalAssetIdOrNull('footTextureAssetId'),
    footTextureMapping: normalizeWallTextureMapping(record.footTextureMapping),
    footAssetHeight: Math.max(0, requiredNumber('footAssetHeight')),
    footOrientation: requiredOrientation(record.footOrientation, 'footOrientation') as any,
    footUvAxis: optionalUvAxis(record.footUvAxis, optionalUvAxis(record.bodyUvAxis, 'auto')),
    bodyEndCapAssetId: requiredAssetIdOrNull('bodyEndCapAssetId'),
    bodyEndCapOffsetLocal: record.bodyEndCapOffsetLocal
      ? requiredOffsetLocal(record.bodyEndCapOffsetLocal, 'bodyEndCapOffsetLocal')
      : { x: 0, y: 0, z: 0 },
    bodyEndCapOrientation: requiredOrientation(record.bodyEndCapOrientation, 'bodyEndCapOrientation') as any,
    headEndCapAssetId: requiredAssetIdOrNull('headEndCapAssetId'),
    headEndCapOffsetLocal: record.headEndCapOffsetLocal
      ? requiredOffsetLocal(record.headEndCapOffsetLocal, 'headEndCapOffsetLocal')
      : { x: 0, y: 0, z: 0 },
    headEndCapOrientation: requiredOrientation(record.headEndCapOrientation, 'headEndCapOrientation') as any,
    footEndCapAssetId: requiredAssetIdOrNull('footEndCapAssetId'),
    footEndCapOffsetLocal: record.footEndCapOffsetLocal
      ? requiredOffsetLocal(record.footEndCapOffsetLocal, 'footEndCapOffsetLocal')
      : { x: 0, y: 0, z: 0 },
    footEndCapOrientation: requiredOrientation(record.footEndCapOrientation, 'footEndCapOrientation') as any,
    cornerModels,
  }
}

export function parseWallPresetData(text: string): WallPresetData {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('墙体预设数据损坏：无法解析 JSON')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('墙体预设格式无效')
  }

  const record = parsed as Record<string, unknown>
  if (record.kind !== 'wall-preset') {
    throw new Error('墙体预设格式不受支持')
  }
  const sourceFormatVersion = Number(record.formatVersion)
  if (
    sourceFormatVersion !== 9
    && sourceFormatVersion !== 10
    && sourceFormatVersion !== 11
    && sourceFormatVersion !== 12
    && sourceFormatVersion !== 13
    && sourceFormatVersion !== WALL_PRESET_FORMAT_VERSION
  ) {
    throw new Error(`墙体预设版本不匹配 (expected 9, 10, 11, 12, 13 or ${WALL_PRESET_FORMAT_VERSION})`)
  }

  const name = typeof record.name === 'string' && record.name.trim().length ? record.name.trim() : ''
  if (!name) {
    throw new Error('墙体预设缺少名称')
  }

  const wallProps = assertStrictWallPresetWallProps(record.wallProps)

  const materialOrderRaw = record.materialOrder
  if (!Array.isArray(materialOrderRaw)) {
    throw new Error('墙体预设缺少或无效字段: materialOrder')
  }
  const materialOrder = materialOrderRaw
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value) => value.length > 0)

  const materialPatchesRaw = record.materialPatches
  if (!materialPatchesRaw || typeof materialPatchesRaw !== 'object') {
    throw new Error('墙体预设缺少或无效字段: materialPatches')
  }
  const materialPatches: Record<string, WallPresetMaterialPatch> = {}
  for (const [key, value] of Object.entries(materialPatchesRaw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') {
      const id = typeof key === 'string' ? key.trim() : ''
      throw new Error(`墙体预设 materialPatches[${id}] 格式无效`)
    }
    const patch = value as Record<string, unknown>
    const id = resolveWallPresetMaterialPatchId(key, patch)
    if (!id) {
      continue
    }
    if (materialPatches[id]) {
      throw new Error(`墙体预设 materialPatches[${id}] 重复`)
    }
    const next: WallPresetMaterialPatch = {
      id,
    }
    if (typeof patch.name === 'string' && patch.name.trim().length) {
      next.name = patch.name.trim()
    }
    if (typeof patch.type === 'string' && patch.type.trim().length) {
      next.type = patch.type.trim()
    }
    if (patch.props !== undefined) {
      if (!patch.props || typeof patch.props !== 'object' || Array.isArray(patch.props)) {
        throw new Error(`墙体预设 materialPatches[${id}] 字段 props 格式无效`)
      }
      next.props = patch.props as Record<string, unknown>
    }
    materialPatches[id] = next
  }

  for (const id of materialOrder) {
    if (!materialPatches[id]) {
      throw new Error(`墙体预设缺少 materialPatches[${id}]`)
    }
  }

  return {
    kind: 'wall-preset',
    formatVersion: WALL_PRESET_FORMAT_VERSION,
    name,
    wallProps,
    materialOrder,
    materialPatches,
    assetRegistry: record.assetRegistry,
  }
}

async function generateWallPresetThumbnailDataUrl(
  store: WallPresetStoreLike,
  presetData: WallPresetData,
): Promise<string | null> {
  const loadModelObjectFromFile = async (file: File): Promise<Object3D | null> => {
    const loader = new Loader()
    return await new Promise<Object3D | null>(
      (resolve: (value: Object3D | null) => void, reject: (reason?: unknown) => void) => {
        const handleLoaded = (object: Object3D | null) => {
          loader.removeEventListener('loaded', handleLoaded)
          if (!object) {
            reject(new Error('Model load failed'))
            return
          }
          resolve(prepareWallPreviewImportedObject(object))
        }
        loader.addEventListener('loaded', handleLoaded)
        try {
          loader.loadFiles([file])
        } catch (error) {
          loader.removeEventListener('loaded', handleLoaded)
          reject(error)
        }
      },
    )
  }

  const assetCache = useAssetCacheStore()

  const ensureAssetFile = async (assetId: string): Promise<File | null> => {
    const normalizedId = typeof assetId === 'string' ? assetId.trim() : ''
    if (!normalizedId.length) {
      return null
    }

    const asset = store.getAsset(normalizedId)
    const file = await assetCache.ensureAssetFile(normalizedId, { asset })
    if (file) {
      return file
    }
    if (!asset) {
      return null
    }
    return null
  }
  const resolveTexture = async (ref: SceneMaterialTextureRef) => {
    const assetId = typeof ref?.assetId === 'string' ? ref.assetId.trim() : ''
    if (!assetId) {
      return null
    }
    const file = await ensureAssetFile(assetId)
    if (!file) {
      return null
    }
    try {
      const texture = await loadTextureFromFile(file)
      texture.name = ref.name ?? file.name ?? assetId
      texture.needsUpdate = true
      return texture
    } finally {
    }
  }
  return await renderWallPresetThumbnailDataUrl({
    preset: presetData,
    resolveTexture,
    width: ASSET_THUMBNAIL_WIDTH,
    height: ASSET_THUMBNAIL_HEIGHT,
    loadAssetMesh: async (assetId: string) => {
      const file = await ensureAssetFile(assetId)
      if (!file) {
        return null
      }
      return await loadModelObjectFromFile(file)
    },
  })
}

export function createWallPresetActions(deps: WallPresetActionsDeps) {
  return {
    findWallPresetAssetByFilename(store: WallPresetStoreLike, filename: string): ProjectAsset | null {
      const normalized = typeof filename === 'string' ? filename.trim().toLowerCase() : ''
      if (!normalized || !isWallPresetFilename(normalized)) {
        return null
      }
      const categories = Object.values(store.assetCatalog ?? {})
      for (const list of categories) {
        if (!Array.isArray(list)) {
          continue
        }
        for (const asset of list) {
          if (!asset || asset.type !== 'prefab') {
            continue
          }
          const description = typeof asset.description === 'string' ? asset.description.trim().toLowerCase() : ''
          if (description && description === normalized && isWallPresetFilename(description)) {
            return asset
          }
        }
      }
      return null
    },

    async saveWallPreset(
      store: WallPresetStoreLike,
      payload: { name: string; nodeId?: string | null; assetId?: string | null; select?: boolean },
    ): Promise<ProjectAsset> {
      if (payload.assetId === BUILTIN_AIR_WALL_PRESET_ASSET_ID) {
        throw new Error('内置空气墙预设不可覆盖')
      }
      const nodeId = (payload.nodeId ?? store.selectedNodeId ?? '').trim()
      if (!nodeId) {
        throw new Error('未选择墙体节点')
      }
      const node = deps.findNodeById(store.nodes, nodeId)
      if (!node) {
        throw new Error('墙体节点不存在或已被移除')
      }
      const component = node.components?.[WALL_COMPONENT_TYPE] as SceneNodeComponentState<WallComponentProps> | undefined
      if (!component) {
        throw new Error('墙体节点缺少 Wall 组件')
      }

      const name = typeof payload.name === 'string' ? payload.name : ''
      const sanitizedName = deps.normalizePrefabName(name) || 'Wall Preset'

      const wallProps = assertStrictWallPresetWallProps(component.props)

      const nodeMaterials = Array.isArray((node as any).materials) ? ((node as any).materials as SceneNodeMaterial[]) : []
      const normalizedNodeMaterials = normalizeWallNodeMaterials(
        nodeMaterials,
        node.dynamicMesh?.type === 'Wall' ? node.dynamicMesh.bodyMaterialConfigId : component.props.bodyMaterialConfigId,
      )
      if (!normalizedNodeMaterials.length) {
        throw new Error('墙体节点缺少材质槽位')
      }

      const materialOrder = normalizedNodeMaterials
        .map((entry) => (typeof entry?.id === 'string' ? entry.id.trim() : ''))
        .filter((value) => value.length > 0)
      if (!materialOrder.length) {
        throw new Error('墙体节点材质槽位 id 无效')
      }

      const materialPatches: Record<string, WallPresetMaterialPatch> = {}
      for (const entry of normalizedNodeMaterials) {
        const id = typeof entry?.id === 'string' ? entry.id.trim() : ''
        if (!id) {
          continue
        }

        materialPatches[id] = {
          id,
          name:
            typeof (entry as any).name === 'string' && (entry as any).name.trim().length
              ? (entry as any).name.trim()
              : undefined,
          type:
            typeof (entry as any).type === 'string' && (entry as any).type.trim().length
              ? (entry as any).type.trim()
              : undefined,
          props: deps.extractMaterialProps(entry) as unknown as Record<string, unknown>,
        }
      }

      for (const id of materialOrder) {
        if (!materialPatches[id]) {
          throw new Error(`墙体节点材质槽位缺少 patch: ${id}`)
        }
      }

      const nodeBodyMaterialConfigId = node.dynamicMesh?.type === 'Wall'
        ? resolveWallBodyMaterialConfigId(materialOrder, node.dynamicMesh.bodyMaterialConfigId)
        : null
      const wallPropsWithMaterialBinding: StrictWallPresetWallProps = {
        ...wallProps,
        bodyMaterialConfigId: resolveWallBodyMaterialConfigId(
          materialOrder,
          nodeBodyMaterialConfigId ?? component.props.bodyMaterialConfigId,
        ),
      }

      const dependencyAssetIds = Array.from(
        new Set(
          [
            wallPropsWithMaterialBinding.bodyAssetId,
            wallPropsWithMaterialBinding.bodyTextureAssetId,
            wallPropsWithMaterialBinding.postTextureAssetId,
            wallPropsWithMaterialBinding.headAssetId,
            wallPropsWithMaterialBinding.headTextureAssetId,
            wallPropsWithMaterialBinding.footAssetId,
            wallPropsWithMaterialBinding.footTextureAssetId,
            wallPropsWithMaterialBinding.bodyEndCapAssetId,
            wallPropsWithMaterialBinding.headEndCapAssetId,
            wallPropsWithMaterialBinding.footEndCapAssetId,
            ...(((wallPropsWithMaterialBinding as any).cornerModels ?? []) as any[])
              .flatMap((rule) => [
                rule?.bodyAssetId,
                rule?.headAssetId,
                rule?.footAssetId,
                rule?.bodyTextureAssetId,
                rule?.headTextureAssetId,
                rule?.footTextureAssetId,
              ])
              .map((value) => (typeof value === 'string' ? value.trim() : ''))
              .filter((value) => value.length > 0),
            ...normalizedNodeMaterials.flatMap((material) => {
              const textures = ((material as any).textures ?? null) as Record<string, any> | null
              if (!textures || typeof textures !== 'object') {
                return []
              }
              return Object.values(textures)
                .map((ref) => (typeof ref?.assetId === 'string' ? ref.assetId.trim() : ''))
                .filter((value) => value.length > 0)
            }),
          ]
            .map((value) => (typeof value === 'string' ? value.trim() : ''))
            .filter((value) => value.length > 0),
        ),
      )

      const presetData: WallPresetData = {
        kind: 'wall-preset',
        formatVersion: WALL_PRESET_FORMAT_VERSION,
        name: sanitizedName,
        wallProps: wallPropsWithMaterialBinding,
        materialOrder,
        materialPatches,
      }

      if (dependencyAssetIds.length) {
        const dependencySubset = buildAssetDependencySubset({
          assetIds: dependencyAssetIds,
          assetRegistry: store.assetRegistry,
        })
        if (dependencySubset.assetRegistry) {
          presetData.assetRegistry = dependencySubset.assetRegistry
        }
      }

      const serialized = JSON.stringify(presetData, null, 2)
      const fileName = buildWallPresetFilename(sanitizedName)
      const assetId = typeof payload.assetId === 'string' && payload.assetId.trim().length ? payload.assetId.trim() : deps.generateUuid()

      const blob = new Blob([serialized], { type: 'application/json' })
      const assetCache = useAssetCacheStore()
      await assetCache.storeAssetBlob(assetId, {
        blob,
        mimeType: 'application/json',
        filename: fileName,
      })

      let thumbnailDataUrl: string | null = null
      try {
        thumbnailDataUrl = await generateWallPresetThumbnailDataUrl(store, presetData)
      } catch (thumbnailError) {
        const message = thumbnailError instanceof Error ? thumbnailError.message : String(thumbnailError)
        console.warn(`Failed to generate wall preset thumbnail: ${message}`, thumbnailError)
      }

      if (payload.assetId) {
        const existing = store.getAsset(assetId)
        if (!existing) {
          throw new Error('墙体预设资源不存在')
        }
        if (existing.type !== 'prefab') {
          throw new Error('指定资源并非墙体预设')
        }
        const updated: ProjectAsset = {
          ...existing,
          name: sanitizedName,
          description: fileName,
          previewColor: deps.WALL_PRESET_PREVIEW_COLOR,
          thumbnail: thumbnailDataUrl ?? existing.thumbnail ?? null,
        }
        const categoryId = store.resolveConfigAssetSaveDirectoryId()
        const sourceMeta = existing.source
        return store.registerAsset(updated, {
          categoryId,
          source: sourceMeta,
          commitOptions: { updateNodes: false },
        })
      }

      const projectAsset: ProjectAsset = {
        id: assetId,
        name: sanitizedName,
        type: 'prefab',
        downloadUrl: assetId,
        previewColor: deps.WALL_PRESET_PREVIEW_COLOR,
        thumbnail: thumbnailDataUrl,
        description: fileName,
        gleaned: true,
        extension: extractExtension(fileName) ?? null,
      }
      const categoryId = store.resolveConfigAssetSaveDirectoryId()
      const registered = store.registerAsset(projectAsset, {
        categoryId,
        source: { type: 'local' },
        commitOptions: { updateNodes: false },
      })

        if (payload.select === true) {
        store.selectAsset(registered.id)
      }

      return registered
    },

    async loadWallPreset(store: WallPresetStoreLike, assetId: string): Promise<WallPresetData> {
      if (assetId === BUILTIN_AIR_WALL_PRESET_ASSET_ID) {
        return BUILTIN_AIR_WALL_PRESET
      }
      const asset = store.getAsset(assetId)
      if (!asset) {
        throw new Error('墙体预设资源不存在')
      }
      if (!isWallPresetAsset(asset)) {
        throw new Error('指定资源并非 .wall 墙体预设')
      }

      const assetCache = useAssetCacheStore()
      let entry: any = assetCache.getEntry(assetId)
      if (!entry || entry.status !== 'cached' || !entry.blob) {
        entry = await assetCache.ensureAssetEntry(assetId, { asset })
      }
      if (!entry || !entry.blob) {
        throw new Error('无法加载墙体预设数据')
      }

      assetCache.touch(assetId)
      const text = await entry.blob.text()
      const preset = parseWallPresetData(text)

      if (preset.assetRegistry !== undefined && preset.assetRegistry !== null && !isSceneAssetRegistry(preset.assetRegistry)) {
        throw new Error('墙体预设 assetRegistry 格式无效')
      }
      return preset
    },

    async applyWallPresetToNode(
      store: WallPresetStoreLike,
      nodeId: string,
      assetId: string,
      presetData?: WallPresetData | null,
    ): Promise<WallComponentProps> {
      const node = deps.findNodeById(store.nodes, nodeId)
      if (!node) {
        throw new Error('墙体节点不存在或已被移除')
      }

      const preset = presetData ?? (await this.loadWallPreset(store, assetId))
      const wallProps = preset.wallProps

      if (!node.components?.[WALL_COMPONENT_TYPE]) {
        const result = store.addNodeComponent<typeof WALL_COMPONENT_TYPE>(nodeId, WALL_COMPONENT_TYPE)
        if (!result) {
          throw new Error('无法为节点添加 Wall 组件')
        }
      }

      const refreshed = deps.findNodeById(store.nodes, nodeId)
      const wallComponent = refreshed?.components?.[WALL_COMPONENT_TYPE] as SceneNodeComponentState<WallComponentProps> | undefined
      if (!wallComponent) {
        throw new Error('Wall 组件不可用')
      }

      const dependencyAssetIds = collectWallPresetDependencyAssetIds(preset)

      const presetAssetRegistry: Record<string, unknown> | null | undefined = isSceneAssetRegistry(preset.assetRegistry)
        ? preset.assetRegistry
        : undefined
      const normalizedWallProps = normalizeWallPresetWallPropsAssetIds(wallProps, presetAssetRegistry)

      if (dependencyAssetIds.length) {
        await store.ensurePrefabDependencies(dependencyAssetIds, {
          prefabAssetIdForDownloadProgress: assetId,
          prefabAssetRegistry: presetAssetRegistry ?? null,
        })
      }

      store.updateNodeComponentProps(
        nodeId,
        wallComponent.id,
        buildWallComponentPropsPatchFromPreset(normalizedWallProps) as unknown as Partial<Record<string, unknown>>,
      )

      // Apply node material patches (match by SceneNodeMaterial.id; preserve existing tail slots).
      const target = deps.findNodeById(store.nodes, nodeId)
      if (target && deps.nodeSupportsMaterials(target)) {
        const existing = Array.isArray(target.materials) ? (target.materials as SceneNodeMaterial[]) : []
        const existingById = new Map(existing.map((entry) => [entry.id, entry]))
        const order = Array.isArray(preset.materialOrder) ? preset.materialOrder : []
        const slotIdsInPreset = new Set(order.map((value) => (typeof value === 'string' ? value.trim() : '')).filter((value) => value.length > 0))

        const nextMaterials: SceneNodeMaterial[] = []
        for (const materialSlotId of order) {
          const slotId = typeof materialSlotId === 'string' ? materialSlotId.trim() : ''
          if (!slotId) {
            continue
          }
          const patch = preset.materialPatches?.[slotId]
          if (!patch) {
            throw new Error(`墙体预设缺少材质槽 patch: ${slotId}`)
          }

          const base = existingById.get(slotId) ?? null

          const baseEntry = base
            ? deps.createNodeMaterial(deps.extractMaterialProps(base), { id: base.id, name: base.name, type: (base as any).type })
            : deps.createNodeMaterial(deps.createMaterialProps(), {
                id: slotId,
                name: typeof patch.name === 'string' && patch.name.trim().length ? patch.name.trim() : `Material ${nextMaterials.length + 1}`,
                type: typeof patch.type === 'string' && patch.type.trim().length ? (patch.type as any) : deps.DEFAULT_SCENE_MATERIAL_TYPE,
              })

          const normalizedPatchProps = patch.props
            ? normalizeMaterialLikeTextureAssetIds(patch.props as any, presetAssetRegistry ?? null)
            : null
          const overrides = normalizedPatchProps ? deps.materialUpdateToProps(normalizedPatchProps as any) : {}
          const mergedProps = normalizedPatchProps
            ? deps.mergeMaterialProps(baseEntry as any, overrides)
            : deps.extractMaterialProps(baseEntry as any)
          nextMaterials.push(
            deps.createNodeMaterial(mergedProps, {
              id: slotId,
              name:
                typeof patch.name === 'string' && patch.name.trim().length
                  ? patch.name.trim()
                  : typeof (baseEntry as any).name === 'string' && (baseEntry as any).name.trim().length
                    ? (baseEntry as any).name
                    : `Material ${nextMaterials.length + 1}`,
              type:
                typeof patch.type === 'string' && patch.type.trim().length
                  ? (patch.type as any)
                  : (baseEntry as any).type,
            }),
          )
        }

        for (const entry of existing) {
          const slotId = typeof entry?.id === 'string' ? entry.id.trim() : ''
          if (!slotId || slotIdsInPreset.has(slotId)) {
            continue
          }
          nextMaterials.push(entry)
        }

        const normalizedNextMaterials = normalizeWallNodeMaterials(nextMaterials, wallProps.bodyMaterialConfigId)
        if (normalizedNextMaterials.length) {
          store.setNodeMaterials(nodeId, normalizedNextMaterials)
          const resolvedBodyMaterialConfigId = resolveWallBodyMaterialConfigId(
            normalizedNextMaterials
              .map((entry) => (typeof entry?.id === 'string' ? entry.id.trim() : ''))
              .filter((value) => value.length > 0),
            wallProps.bodyMaterialConfigId,
          )
          store.updateNodeComponentProps(nodeId, wallComponent.id, {
            bodyMaterialConfigId: resolvedBodyMaterialConfigId,
          })
        }

      }

      return wallProps as unknown as WallComponentProps
    },

    async applyWallPresetToSelectedWall(store: WallPresetStoreLike, assetId: string): Promise<void> {
      const nodeId = (store.selectedNodeId ?? '').trim()
      if (!nodeId) {
        throw new Error('未选择墙体节点')
      }
      await this.applyWallPresetToNode(store, nodeId, assetId)
    },

    // Expose validator for use by sceneStore if needed.
    assertStrictWallPresetWallProps,
  }
}
