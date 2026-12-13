import {
  type AssetType,
  LOD_COMPONENT_TYPE,
  cloneEnvironmentSettings,
  resolveServerAssetDownloadUrl,
  type SceneAssetSourceType,
  type BehaviorComponentProps,
  type EnvironmentSettings,
  type SceneAssetOverrideEntry,
  type SceneAssetRegistryEntry,
  type SceneResourceSummaryEntry,
  type SceneNode,
  type SceneNodeComponentState,
} from '@schema/core'
import {
  BEHAVIOR_COMPONENT_TYPE,
  COLLIDER_MESH_COMPONENT_TYPE,
  DEVICE_ADAPTATION_COMPONENT_TYPE,
  ROAD_COMPONENT_TYPE,
  RIGIDBODY_COMPONENT_TYPE,
  WALL_COMPONENT_TYPE,
  type LodComponentProps,
  type RoadComponentProps,
  type WallComponentProps,
} from '@schema/components'
import {
  PROCEDURAL_LANDSCAPE_COMPONENT_TYPE,
  type ProceduralLandscapeComponentProps,
} from '@schema/components/definitions/proceduralLandscapeComponent'
import { inspectCompiledRoadProfileForProps } from '@schema/proceduralLandscape/compiledRoadProfile'
import type { ProjectAsset } from '@/types/project-asset'
import type { StoredSceneDocument } from '@/types/stored-scene-document'
import {
  type ExplicitSceneAssetReference,
  visitExplicitComponentAssetReferences,
  visitExplicitTerrainScatterAssetReferences,
} from './sceneExplicitAssetReferences'
import {
  MATERIAL_TEXTURE_SLOTS,
  type SceneMaterial,
  type SceneMaterialTextureRef,
  type SceneNodeMaterial,
} from '@/types/material'
import type { TerrainScatterStoreSnapshot } from '@schema/terrain-scatter'
import { readServerDownloadBaseUrl } from '@/api/serverApiConfig'
import { shouldExcludeAssetFromRuntimeExport } from '@/utils/assetDependencySubset'
import {
  normalizeAssetIdWithRegistry,
  withCatalogContentHashes,
} from '@/utils/assetRegistryIdNormalization'

export type SceneAssetDiagnosticSeverity = 'error' | 'warning'

export type SceneAssetDiagnosticCode =
  | 'missing-registry-entry'
  | 'missing-catalog-entry'
  | 'invalid-registry-entry'
  | 'environment-misconfiguration'
  | 'lod-misconfiguration'
  | 'terrain-scatter-misconfiguration'
  | 'procedural-landscape-road-profile'

export type SceneAssetReferenceCategory =
  | 'node'
  | 'component'
  | 'material'
  | 'environment'
  | 'ground'
  | 'planning'
  | 'terrain-scatter'
  | 'scene'

export interface SceneAssetReferenceRecord {
  assetId: string
  path: string
  category: SceneAssetReferenceCategory
  nodeId?: string
  nodeName?: string
  componentType?: string
  note?: string
}

export interface SceneAssetDiagnosticIssue {
  severity: SceneAssetDiagnosticSeverity
  code: SceneAssetDiagnosticCode
  message: string
  assetId?: string
  path?: string
  category?: SceneAssetReferenceCategory
  detail?: string
  references: SceneAssetReferenceRecord[]
}

export interface SceneAssetDiagnosticSummaryItem {
  severity: SceneAssetDiagnosticSeverity
  code: SceneAssetDiagnosticCode
  message: string
  assetId?: string
  locations: string[]
}

export interface SceneAssetDiagnosticsSummary {
  totalIssueCount: number
  blockingIssueCount: number
  warningIssueCount: number
  items: SceneAssetDiagnosticSummaryItem[]
}

export interface SceneAssetValidationReport {
  references: SceneAssetReferenceRecord[]
  issues: SceneAssetDiagnosticIssue[]
  blockingIssueCount: number
  warningIssueCount: number
  hasBlockingIssues: boolean
  summary: SceneAssetDiagnosticsSummary
}

export interface SceneAssetReferenceSummary {
  assetId: string
  assetName?: string | null
  assetType?: AssetType | string | null
  sourceType?: SceneAssetSourceType | string | null
  sourceLabel?: string | null
  resolvedUrl?: string | null
  referenceCount: number
  referencePaths: string[]
  references: SceneAssetReferenceRecord[]
}

type AssetLookupScene = Pick<
  StoredSceneDocument,
  | 'id'
  | 'name'
  | 'nodes'
  | 'environment'
  | 'groundSettings'
  | 'planningData'
  | 'assetCatalog'
  | 'assetRegistry'
  | 'projectOverrideAssets'
  | 'sceneOverrideAssets'
  | 'resourceSummary'
>

const LOCAL_EMBEDDED_ASSET_PREFIX = 'local::'
const ASSET_REFERENCE_SKIP_KEYS = new Set<string>(['__prefabAssetId'])
const ASSET_REFERENCE_EXACT_KEYS = new Set<string>([
  'assetid',
  'assetids',
  'sourceassetid',
  'providerassetid',
  'imageassetid',
  'descriptionassetid',
  'textureassetid',
  'backgroundassetid',
  'positivexassetid',
  'negativexassetid',
  'positiveyassetid',
  'negativeyassetid',
  'positivezassetid',
  'negativezassetid',
  'bodyassetid',
  'headassetid',
  'footassetid',
  'bodyendcapassetid',
  'headendcapassetid',
  'footendcapassetid',
  'profileid',
  'modelassetid',
  'billboardassetid',
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeAssetIdCandidate(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  let candidate = value.trim()
  if (!candidate) {
    return null
  }
  if (candidate.startsWith('asset://')) {
    candidate = candidate.slice('asset://'.length)
  }
  if (!candidate || candidate.startsWith(LOCAL_EMBEDDED_ASSET_PREFIX)) {
    return null
  }
  if (/^(?:https?:|data:|blob:)/i.test(candidate)) {
    return null
  }
  return candidate.length <= 256 ? candidate : null
}

function isAssetReferenceKey(key: string | null | undefined): boolean {
  if (!key) {
    return false
  }
  const normalized = key.trim().toLowerCase()
  if (!normalized) {
    return false
  }
  return ASSET_REFERENCE_EXACT_KEYS.has(normalized)
    || normalized.endsWith('assetid')
    || normalized.endsWith('assetids')
}

function appendIndexPath(path: string, index: number): string {
  return `${path}[${index}]`
}

function addReference(
  bucket: SceneAssetReferenceRecord[],
  assetId: string | null,
  record: Omit<SceneAssetReferenceRecord, 'assetId'>,
): void {
  if (!assetId) {
    return
  }
  bucket.push({
    assetId,
    ...record,
  })
}

function collectReferencesFromUnknown(
  value: unknown,
  bucket: SceneAssetReferenceRecord[],
  record: Omit<SceneAssetReferenceRecord, 'assetId'>,
  allowDirectAssetValue = false,
): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      const nextPath = appendIndexPath(record.path, index)
      const nextRecord = { ...record, path: nextPath }
      if (isPlainObject(entry) || Array.isArray(entry)) {
        collectReferencesFromUnknown(entry, bucket, nextRecord, allowDirectAssetValue)
        return
      }
      if (allowDirectAssetValue) {
        addReference(bucket, normalizeAssetIdCandidate(entry), nextRecord)
      }
    })
    return
  }
  if (!isPlainObject(value)) {
    if (allowDirectAssetValue) {
      addReference(bucket, normalizeAssetIdCandidate(value), record)
    }
    return
  }
  Object.entries(value).forEach(([key, entry]) => {
    if (ASSET_REFERENCE_SKIP_KEYS.has(key)) {
      return
    }
    const nextPath = record.path ? `${record.path}.${key}` : key
    const nextRecord = { ...record, path: nextPath }
    if (isAssetReferenceKey(key)) {
      if (Array.isArray(entry)) {
        entry.forEach((item, index) => {
          addReference(bucket, normalizeAssetIdCandidate(item), {
            ...nextRecord,
            path: appendIndexPath(nextPath, index),
          })
        })
      } else {
        collectReferencesFromUnknown(entry, bucket, nextRecord, true)
      }
      return
    }
    collectReferencesFromUnknown(entry, bucket, nextRecord, false)
  })
}

function scanNode(node: SceneNode, bucket: SceneAssetReferenceRecord[], parentPath: string): void {
  const nodePath = `${parentPath}${parentPath ? '.' : ''}${node.name ? `${node.name}(${node.id})` : node.id}`
  addReference(bucket, normalizeAssetIdCandidate(node.sourceAssetId), {
    path: `${nodePath}.sourceAssetId`,
    category: 'node',
    nodeId: node.id,
    nodeName: node.name,
  })
  addReference(bucket, normalizeAssetIdCandidate(node.importMetadata?.assetId), {
    path: `${nodePath}.importMetadata.assetId`,
    category: 'node',
    nodeId: node.id,
    nodeName: node.name,
  })
  if (Array.isArray(node.materials)) {
    node.materials.forEach((material, index) => {
      collectMaterialReferences(material, bucket, {
        path: `${nodePath}.materials[${index}]`,
        category: 'material',
        nodeId: node.id,
        nodeName: node.name,
      })
    })
  }
  if (node.components) {
    Object.entries(node.components).forEach(([componentType, component]) => {
      const props = (component as SceneNodeComponentState<Record<string, unknown>> | undefined)?.props
      collectComponentReferences(componentType, props, bucket, {
        path: `${nodePath}.components.${componentType}.props`,
        category: 'component',
        nodeId: node.id,
        nodeName: node.name,
        componentType,
      })
    })
  }
  collectReferencesFromUnknown(node.userData, bucket, {
    path: `${nodePath}.userData`,
    category: 'node',
    nodeId: node.id,
    nodeName: node.name,
  })
  collectReferencesFromUnknown(node.dynamicMesh, bucket, {
    path: `${nodePath}.dynamicMesh`,
    category: node.dynamicMesh?.type === 'Ground' ? 'ground' : 'node',
    nodeId: node.id,
    nodeName: node.name,
  })
  const scatterSnapshot = (node.dynamicMesh as { terrainScatter?: TerrainScatterStoreSnapshot | null } | null | undefined)?.terrainScatter
  visitExplicitTerrainScatterAssetReferences(scatterSnapshot, ({ assetId, path }: ExplicitSceneAssetReference) => {
    addReference(bucket, normalizeAssetIdCandidate(assetId), {
      path: `${nodePath}.dynamicMesh.terrainScatter.${path}`,
      category: 'terrain-scatter',
      nodeId: node.id,
      nodeName: node.name,
      note: 'terrain-scatter-lod-preset',
    })
  })
  if (Array.isArray(node.children)) {
    node.children.forEach((child) => scanNode(child, bucket, `${nodePath}.children`))
  }
}

function collectBehaviorReferences(
  props: Partial<BehaviorComponentProps> | null | undefined,
  bucket: SceneAssetReferenceRecord[],
  record: Omit<SceneAssetReferenceRecord, 'assetId'>,
): void {
  collectReferencesFromUnknown(props, bucket, {
    ...record,
    note: 'behavior-script',
  })
  visitExplicitComponentAssetReferences(BEHAVIOR_COMPONENT_TYPE, props as Record<string, unknown> | undefined, ({ assetId, path }: ExplicitSceneAssetReference) => {
    addReference(bucket, normalizeAssetIdCandidate(assetId), {
      ...record,
      path: `${record.path}.${path}`,
      note: 'behavior-script',
    })
  })
}

function collectWallReferences(
  props: Partial<WallComponentProps> | null | undefined,
  bucket: SceneAssetReferenceRecord[],
  record: Omit<SceneAssetReferenceRecord, 'assetId'>,
): void {
  addReference(bucket, normalizeAssetIdCandidate(props?.bodyAssetId), {
    ...record,
    path: `${record.path}.bodyAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.bodyTextureAssetId), {
    ...record,
    path: `${record.path}.bodyTextureAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.postTextureAssetId), {
    ...record,
    path: `${record.path}.postTextureAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.headAssetId), {
    ...record,
    path: `${record.path}.headAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.headTextureAssetId), {
    ...record,
    path: `${record.path}.headTextureAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.footAssetId), {
    ...record,
    path: `${record.path}.footAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.footTextureAssetId), {
    ...record,
    path: `${record.path}.footTextureAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.bodyEndCapAssetId), {
    ...record,
    path: `${record.path}.bodyEndCapAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.headEndCapAssetId), {
    ...record,
    path: `${record.path}.headEndCapAssetId`,
  })
  addReference(bucket, normalizeAssetIdCandidate(props?.footEndCapAssetId), {
    ...record,
    path: `${record.path}.footEndCapAssetId`,
  })
  const cornerModels = Array.isArray(props?.cornerModels) ? props.cornerModels : []
  cornerModels.forEach((corner, index) => {
    addReference(bucket, normalizeAssetIdCandidate(corner?.bodyAssetId), {
      ...record,
      path: `${record.path}.cornerModels[${index}].bodyAssetId`,
    })
    addReference(bucket, normalizeAssetIdCandidate(corner?.bodyTextureAssetId), {
      ...record,
      path: `${record.path}.cornerModels[${index}].bodyTextureAssetId`,
    })
    addReference(bucket, normalizeAssetIdCandidate(corner?.headAssetId), {
      ...record,
      path: `${record.path}.cornerModels[${index}].headAssetId`,
    })
    addReference(bucket, normalizeAssetIdCandidate(corner?.headTextureAssetId), {
      ...record,
      path: `${record.path}.cornerModels[${index}].headTextureAssetId`,
    })
    addReference(bucket, normalizeAssetIdCandidate(corner?.footAssetId), {
      ...record,
      path: `${record.path}.cornerModels[${index}].footAssetId`,
    })
    addReference(bucket, normalizeAssetIdCandidate(corner?.footTextureAssetId), {
      ...record,
      path: `${record.path}.cornerModels[${index}].footTextureAssetId`,
    })
  })
}

function collectRoadReferences(
  props: Partial<RoadComponentProps> | null | undefined,
  bucket: SceneAssetReferenceRecord[],
  record: Omit<SceneAssetReferenceRecord, 'assetId'>,
): void {
  addReference(bucket, normalizeAssetIdCandidate(props?.bodyAssetId), {
    ...record,
    path: `${record.path}.bodyAssetId`,
  })
}

function collectComponentReferences(
  componentType: string,
  props: Record<string, unknown> | undefined,
  bucket: SceneAssetReferenceRecord[],
  record: Omit<SceneAssetReferenceRecord, 'assetId'>,
): void {
  switch (componentType) {
    case BEHAVIOR_COMPONENT_TYPE:
      collectBehaviorReferences(props as Partial<BehaviorComponentProps> | null | undefined, bucket, record)
      return
    case WALL_COMPONENT_TYPE:
      collectWallReferences(props as Partial<WallComponentProps> | null | undefined, bucket, record)
      break
    case ROAD_COMPONENT_TYPE:
      collectRoadReferences(props as Partial<RoadComponentProps> | null | undefined, bucket, record)
      break
    case LOD_COMPONENT_TYPE:
    case COLLIDER_MESH_COMPONENT_TYPE:
    case RIGIDBODY_COMPONENT_TYPE:
      break
    case DEVICE_ADAPTATION_COMPONENT_TYPE:
      // Device-adaptation profile IDs are configuration IDs, not asset IDs.
      // Its explicit visitor below collects the rule's modelAssetId fields.
      break
    default:
      collectReferencesFromUnknown(props, bucket, record)
  }
  visitExplicitComponentAssetReferences(componentType, props, ({ assetId, path }: ExplicitSceneAssetReference) => {
    addReference(bucket, normalizeAssetIdCandidate(assetId), {
      ...record,
      path: `${record.path}.${path}`,
    })
  })
}

function collectMaterialReferences(
  material: SceneMaterial | SceneNodeMaterial,
  bucket: SceneAssetReferenceRecord[],
  record: Omit<SceneAssetReferenceRecord, 'assetId'>,
): void {
  const textures = material?.textures as Partial<Record<(typeof MATERIAL_TEXTURE_SLOTS)[number], SceneMaterialTextureRef | null>> | null | undefined
  if (!textures) {
    return
  }
  MATERIAL_TEXTURE_SLOTS.forEach((slot) => {
    const textureRef = textures[slot]
    if (!textureRef) {
      return
    }
    addReference(bucket, normalizeAssetIdCandidate(textureRef.assetId), {
      ...record,
      path: `${record.path}.textures.${slot}.assetId`,
      note: 'material-texture-slot',
    })
  })
}

function buildReferenceDedupKey(reference: SceneAssetReferenceRecord): string {
  return [
    reference.assetId,
    reference.path,
    reference.category,
    reference.nodeId ?? '',
    reference.nodeName ?? '',
    reference.componentType ?? '',
    reference.note ?? '',
  ].join('::')
}

function dedupeSceneAssetReferenceRecords(references: SceneAssetReferenceRecord[]): SceneAssetReferenceRecord[] {
  const seen = new Set<string>()
  const deduped: SceneAssetReferenceRecord[] = []
  references.forEach((reference) => {
    const key = buildReferenceDedupKey(reference)
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    deduped.push(reference)
  })
  return deduped
}

export function collectSceneAssetReferenceRecords(scene: AssetLookupScene): SceneAssetReferenceRecord[] {
  const references: SceneAssetReferenceRecord[] = []
  scene.nodes.forEach((node) => scanNode(node, references, 'nodes'))
  const normalizedEnvironment = cloneEnvironmentSettings(scene.environment as EnvironmentSettings | null | undefined)
  collectReferencesFromUnknown(normalizedEnvironment, references, {
    path: 'environment',
    category: 'environment',
  })
  collectReferencesFromUnknown(scene.groundSettings, references, {
    path: 'groundSettings',
    category: 'ground',
  })
  return dedupeSceneAssetReferenceRecords(references)
}

function getAssetFromCatalog(catalog: Record<string, ProjectAsset[]>, assetId: string): ProjectAsset | null {
  const normalized = assetId.trim()
  if (!normalized) {
    return null
  }
  for (const assets of Object.values(catalog)) {
    const found = assets.find((asset) => asset.id === normalized)
    if (found) {
      return found
    }
  }
  return null
}

function normalizeDiagnosticAssetId(
  assetId: unknown,
  assetRegistry: Record<string, SceneAssetRegistryEntry>,
): string | null {
  return normalizeAssetIdWithRegistry(assetId, assetRegistry)
}

function getCanonicalAssetFromCatalog(
  scene: AssetLookupScene,
  assetRegistry: Record<string, SceneAssetRegistryEntry>,
  assetId: string,
): { canonicalAssetId: string | null; asset: ProjectAsset | null } {
  const canonicalAssetId = normalizeDiagnosticAssetId(assetId, assetRegistry)
  if (!canonicalAssetId) {
    return { canonicalAssetId: null, asset: null }
  }
  return {
    canonicalAssetId,
    asset: getAssetFromCatalog(scene.assetCatalog ?? {}, canonicalAssetId),
  }
}

function resolveEffectiveRegistryEntry(
  scene: AssetLookupScene,
  assetRegistry: Record<string, SceneAssetRegistryEntry>,
  assetId: string,
): SceneAssetRegistryEntry | null {
  const canonicalAssetId = normalizeDiagnosticAssetId(assetId, assetRegistry) ?? assetId
  const sceneOverride = scene.sceneOverrideAssets?.[canonicalAssetId] ?? scene.sceneOverrideAssets?.[assetId]
  if (sceneOverride) {
    return sceneOverride
  }
  const projectOverride = scene.projectOverrideAssets?.[canonicalAssetId] ?? scene.projectOverrideAssets?.[assetId]
  if (projectOverride) {
    return projectOverride
  }
  return assetRegistry[canonicalAssetId] ?? assetRegistry[assetId] ?? scene.assetRegistry?.[canonicalAssetId] ?? scene.assetRegistry?.[assetId] ?? null
}

function resolveEffectiveRegistryEntryWithOrigin(
  scene: AssetLookupScene,
  assetRegistry: Record<string, SceneAssetRegistryEntry>,
  assetId: string,
): {
  entry: SceneAssetRegistryEntry | null
  origin: 'scene-override' | 'project-override' | 'asset-registry' | null
} {
  const canonicalAssetId = normalizeDiagnosticAssetId(assetId, assetRegistry) ?? assetId
  const sceneOverride = scene.sceneOverrideAssets?.[canonicalAssetId] ?? scene.sceneOverrideAssets?.[assetId]
  if (sceneOverride) {
    return { entry: sceneOverride, origin: 'scene-override' }
  }
  const projectOverride = scene.projectOverrideAssets?.[canonicalAssetId] ?? scene.projectOverrideAssets?.[assetId]
  if (projectOverride) {
    return { entry: projectOverride, origin: 'project-override' }
  }
  const entry = assetRegistry[canonicalAssetId]
    ?? assetRegistry[assetId]
    ?? scene.assetRegistry?.[canonicalAssetId]
    ?? scene.assetRegistry?.[assetId]
    ?? null
  return { entry, origin: entry ? 'asset-registry' : null }
}

function isValidRegistryEntry(entry: SceneAssetRegistryEntry | SceneAssetOverrideEntry | null): boolean {
  if (!entry) {
    return false
  }
  if (entry.sourceType === 'package') {
    const inline = typeof entry.inline === 'string' ? entry.inline.trim() : ''
    const zipPath = typeof entry.zipPath === 'string' ? entry.zipPath.trim() : ''
    return Boolean(inline || zipPath)
  }
  if (entry.sourceType === 'url') {
    const url = entry.url?.trim?.() ?? ''
    return Boolean(url)
  }
  const resolvedUrl = resolveServerAssetDownloadUrl({
    assetBaseUrl: readServerDownloadBaseUrl(),
    fileKey: typeof entry.fileKey === 'string' ? entry.fileKey : null,
    resolvedUrl: entry.resolvedUrl,
  })
  return Boolean(resolvedUrl)
}

export function inspectSceneAssetResolution(
  scene: AssetLookupScene,
  assetId: string,
  assetRegistry: Record<string, SceneAssetRegistryEntry> = scene.assetRegistry ?? {},
  options: { includeReferences?: boolean } = {},
): {
  requestedAssetId: string
  canonicalAssetId: string
  catalogAsset: ProjectAsset | null
  registryKey: string | null
  registryOrigin: 'scene-override' | 'project-override' | 'asset-registry' | null
  registryEntry: SceneAssetRegistryEntry | null
  runtimeValid: boolean
  diagnosticCode: 'missing-registry-entry' | 'invalid-registry-entry' | null
  diagnosticMessage: string | null
  references: SceneAssetReferenceRecord[]
} {
  const requestedAssetId = assetId.trim()
  const resolution = getCanonicalAssetFromCatalog(scene, assetRegistry, requestedAssetId)
  const canonicalAssetId = resolution.canonicalAssetId ?? requestedAssetId
  const { entry, origin } = resolveEffectiveRegistryEntryWithOrigin(scene, assetRegistry, requestedAssetId)
  const runtimeValid = isValidRegistryEntry(entry)
  const references = options.includeReferences === false
    ? []
    : collectSceneAssetReferenceRecords(scene).filter((reference) => (
      reference.assetId === requestedAssetId
      || reference.assetId === canonicalAssetId
      || (normalizeDiagnosticAssetId(reference.assetId, assetRegistry) ?? reference.assetId) === canonicalAssetId
    ))
  const diagnosticCode = entry
    ? (runtimeValid ? null : 'invalid-registry-entry')
    : 'missing-registry-entry'
  const diagnosticMessage = diagnosticCode === 'invalid-registry-entry'
    ? `Asset ${canonicalAssetId} has an invalid export registry entry and cannot be resolved at runtime.`
    : diagnosticCode === 'missing-registry-entry'
      ? `Asset ${canonicalAssetId} is referenced by the scene, but no matching runtime registry entry exists.`
      : null

  return {
    requestedAssetId,
    canonicalAssetId,
    catalogAsset: resolution.asset,
    registryKey: entry ? canonicalAssetId : null,
    registryOrigin: origin,
    registryEntry: entry,
    runtimeValid,
    diagnosticCode,
    diagnosticMessage,
    references,
  }
}

function collectCanonicalReferenceMap(
  references: SceneAssetReferenceRecord[],
  assetRegistry: Record<string, SceneAssetRegistryEntry>,
): Map<string, SceneAssetReferenceRecord[]> {
  const map = new Map<string, SceneAssetReferenceRecord[]>()
  references.forEach((reference) => {
    const canonicalAssetId = normalizeDiagnosticAssetId(reference.assetId, assetRegistry) ?? reference.assetId
    const existing = map.get(canonicalAssetId)
    if (existing) {
      existing.push(reference)
    } else {
      map.set(canonicalAssetId, [reference])
    }
  })
  return map
}

function getResourceSummaryEntry(
  scene: AssetLookupScene,
  assetRegistry: Record<string, SceneAssetRegistryEntry>,
  assetId: string,
): SceneResourceSummaryEntry | null {
  const entries = Array.isArray(scene.resourceSummary?.assets) ? scene.resourceSummary.assets : []
  const normalized = assetId.trim()
  const canonicalAssetId = normalizeDiagnosticAssetId(assetId, assetRegistry)
  const candidateIds = Array.from(new Set([canonicalAssetId, normalized].filter((value): value is string => Boolean(value))))
  if (!candidateIds.length) {
    return null
  }
  return entries.find((entry) => {
    const summaryAssetId = typeof entry?.assetId === 'string' ? entry.assetId.trim() : ''
    return summaryAssetId.length > 0 && candidateIds.includes(summaryAssetId)
  }) ?? null
}

function resolveReferenceSummaryAssetType(
  assetId: string,
  catalogAsset: ProjectAsset | null,
  summaryEntry: SceneResourceSummaryEntry | null,
  registryEntry: SceneAssetRegistryEntry | null,
): AssetType | string | null {
  if (catalogAsset?.type) {
    return catalogAsset.type
  }
  if (summaryEntry?.type) {
    return summaryEntry.type
  }
  if (registryEntry?.assetType) {
    return registryEntry.assetType
  }
  const normalized = assetId.trim().toLowerCase()
  const dot = normalized.lastIndexOf('.')
  if (dot > 0 && dot < normalized.length - 1) {
    return normalized.slice(dot + 1)
  }
  return null
}

function resolveReferenceSummarySourceLabel(
  catalogAsset: ProjectAsset | null,
  registryEntry: SceneAssetRegistryEntry | null,
): { sourceType: SceneAssetSourceType | string | null; sourceLabel: string | null; resolvedUrl: string | null } {
  if (registryEntry?.sourceType === 'package') {
    return {
      sourceType: registryEntry.sourceType,
      sourceLabel: registryEntry.zipPath ?? registryEntry.inline ?? null,
      resolvedUrl: null,
    }
  }
  if (registryEntry?.sourceType === 'url') {
    return {
      sourceType: registryEntry.sourceType,
      sourceLabel: registryEntry.url ?? null,
      resolvedUrl: registryEntry.url ?? null,
    }
  }
  if (registryEntry?.sourceType === 'server') {
    const resolvedUrl = registryEntry.resolvedUrl?.trim?.() || null
    return {
      sourceType: registryEntry.sourceType,
      sourceLabel: resolvedUrl ?? registryEntry.fileKey ?? registryEntry.serverAssetId ?? null,
      resolvedUrl,
    }
  }
  const source = catalogAsset?.source ?? null
  const sourceType = source?.type ?? null
  if (source?.type === 'package') {
    const providerId = source.providerId ?? ''
    const originalAssetId = source.originalAssetId ?? catalogAsset?.id ?? ''
    return {
      sourceType,
      sourceLabel: providerId ? `${providerId}::${originalAssetId}` : originalAssetId,
      resolvedUrl: null,
    }
  }
  if (sourceType === 'url') {
    const downloadUrl = catalogAsset?.downloadUrl?.trim?.() || null
    return {
      sourceType,
      sourceLabel: downloadUrl,
      resolvedUrl: downloadUrl,
    }
  }
  if (sourceType === 'local') {
    return {
      sourceType,
      sourceLabel: `local::${catalogAsset?.id ?? ''}`,
      resolvedUrl: null,
    }
  }
  if (sourceType === 'server') {
    const resolvedUrl = resolveServerAssetDownloadUrl({
      assetBaseUrl: readServerDownloadBaseUrl(),
      fileKey: catalogAsset?.fileKey ?? null,
      downloadUrl: catalogAsset?.downloadUrl ?? null,
    }) ?? null
    return {
      sourceType,
      sourceLabel: resolvedUrl ?? catalogAsset?.fileKey ?? catalogAsset?.downloadUrl ?? null,
      resolvedUrl,
    }
  }
  return {
    sourceType,
    sourceLabel: null,
    resolvedUrl: null,
  }
}

export function buildSceneAssetReferenceSummaryMap(
  scene: AssetLookupScene,
  assetRegistry: Record<string, SceneAssetRegistryEntry> = scene.assetRegistry ?? {},
): Map<string, SceneAssetReferenceSummary> {
  const effectiveAssetRegistry = withCatalogContentHashes(assetRegistry, scene.assetCatalog)
  const references = collectSceneAssetReferenceRecords(scene)
  const referenceMap = collectCanonicalReferenceMap(references, effectiveAssetRegistry)
  const summaryMap = new Map<string, SceneAssetReferenceSummary>()

  referenceMap.forEach((assetReferences, assetId) => {
    const { canonicalAssetId, asset: catalogAsset } = getCanonicalAssetFromCatalog(scene, effectiveAssetRegistry, assetId)
    if (shouldExcludeAssetFromRuntimeExport(catalogAsset)) {
      return
    }
    const registryEntry = resolveEffectiveRegistryEntry(scene, effectiveAssetRegistry, assetId)
    const summaryEntry = getResourceSummaryEntry(scene, effectiveAssetRegistry, assetId)
    const { sourceType, sourceLabel, resolvedUrl } = resolveReferenceSummarySourceLabel(catalogAsset, registryEntry)
    summaryMap.set(canonicalAssetId ?? assetId, {
      assetId: canonicalAssetId ?? assetId,
      assetName: catalogAsset?.name ?? summaryEntry?.name ?? registryEntry?.name ?? null,
      assetType: resolveReferenceSummaryAssetType(canonicalAssetId ?? assetId, catalogAsset, summaryEntry, registryEntry),
      sourceType,
      sourceLabel,
      resolvedUrl,
      referenceCount: assetReferences.length,
      referencePaths: assetReferences.map((reference) => reference.path),
      references: assetReferences,
    })
  })

  return summaryMap
}

function buildStructuralIssues(scene: AssetLookupScene): SceneAssetDiagnosticIssue[] {
  // 环境不再有背景/HDRI/SkyCube 资产引用（只保留 Slow Roads 预设），
  // 因此环境相关的资产完整性检查不再需要。
  const issues: SceneAssetDiagnosticIssue[] = []
  const stack: SceneNode[] = [...scene.nodes]

  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }

    const lodState = node.components?.[LOD_COMPONENT_TYPE] as SceneNodeComponentState<LodComponentProps> | undefined
    if (Array.isArray(lodState?.props?.levels)) {
      lodState.props.levels.forEach((level, index) => {
        if (level?.kind === 'billboard' && !normalizeAssetIdCandidate(level.billboardAssetId)) {
          issues.push({
            severity: 'error',
            code: 'lod-misconfiguration',
            message: 'LOD billboard layer is missing billboardAssetId.',
            path: `nodes.${node.id}.components.${LOD_COMPONENT_TYPE}.props.levels[${index}].billboardAssetId`,
            category: 'component',
            references: [],
          })
        }
      })
    }

    const scatterLayers = (node.dynamicMesh as { terrainScatter?: { layers?: Array<Record<string, unknown>> } } | null | undefined)
      ?.terrainScatter?.layers
    if (Array.isArray(scatterLayers)) {
      scatterLayers.forEach((layer, index) => {
        const assetId = normalizeAssetIdCandidate(layer?.assetId)
        const profileId = normalizeAssetIdCandidate(layer?.profileId)
        if (assetId || profileId) {
          return
        }
        issues.push({
          severity: 'error',
          code: 'terrain-scatter-misconfiguration',
          message: 'Terrain scatter layer is missing assetId or profileId.',
          path: `nodes.${node.id}.dynamicMesh.terrainScatter.layers[${index}]`,
          category: 'terrain-scatter',
          references: [],
        })
      })
    }

    const landscapeState = node.components?.[PROCEDURAL_LANDSCAPE_COMPONENT_TYPE] as
      | SceneNodeComponentState<ProceduralLandscapeComponentProps>
      | undefined
    const landscapeProps = landscapeState?.enabled === false ? null : landscapeState?.props
    const generatedRoute = landscapeProps?.road?.generatedRoute
    if (
      landscapeProps?.dem.assetId
      && landscapeProps.dem.runtimeGridUrl
      && landscapeProps.road.enabled
      && generatedRoute
    ) {
      if (inspectCompiledRoadProfileForProps(landscapeProps, {
        groundSurfaceRevision: node.dynamicMesh?.type === 'Ground'
          ? node.dynamicMesh.surfaceRevision ?? 0
          : 0,
      }).status !== 'valid') {
        issues.push({
          severity: 'error',
          code: 'procedural-landscape-road-profile',
          message: `DEM road on node "${node.name ?? node.id}" needs a regenerated compiled height profile before export.`,
          path: `nodes.${node.id}.components.${PROCEDURAL_LANDSCAPE_COMPONENT_TYPE}.props.road.generatedRoute.centerline.compiledProfile`,
          category: 'component',
          references: [],
        })
      }
    }

    if (Array.isArray(node.children)) {
      stack.push(...node.children)
    }
  }

  return issues
}

function createIssue(
  severity: SceneAssetDiagnosticSeverity,
  code: SceneAssetDiagnosticCode,
  message: string,
  assetId: string | undefined,
  references: SceneAssetReferenceRecord[],
  detail?: string,
): SceneAssetDiagnosticIssue {
  return {
    severity,
    code,
    message,
    assetId,
    path: references[0]?.path,
    category: references[0]?.category,
    detail,
    references,
  }
}

export function validateSceneAssetReferences(
  scene: AssetLookupScene,
  assetRegistry: Record<string, SceneAssetRegistryEntry>,
): SceneAssetValidationReport {
  const effectiveAssetRegistry = withCatalogContentHashes(assetRegistry, scene.assetCatalog)
  const references = collectSceneAssetReferenceRecords(scene)
  const referenceMap = collectCanonicalReferenceMap(references, effectiveAssetRegistry)
  const issues: SceneAssetDiagnosticIssue[] = [...buildStructuralIssues(scene)]

  referenceMap.forEach((assetReferences, assetId) => {
    const { canonicalAssetId, asset: catalogAsset } = getCanonicalAssetFromCatalog(scene, effectiveAssetRegistry, assetId)
    if (shouldExcludeAssetFromRuntimeExport(catalogAsset)) {
      return
    }

    const entry = resolveEffectiveRegistryEntry(scene, effectiveAssetRegistry, assetId)
    if (!entry) {
      const issueAssetId = canonicalAssetId ?? assetId
      issues.push(
        createIssue(
          'error',
          catalogAsset ? 'missing-registry-entry' : 'missing-catalog-entry',
          catalogAsset
            ? `Asset ${issueAssetId} is referenced by the scene, but no matching registry entry exists.`
            : `Asset ${issueAssetId} is referenced by the scene, but it is not in the asset catalog and no export registry entry exists.`,
          issueAssetId,
          assetReferences,
        ),
      )
      return
    }

    if (!isValidRegistryEntry(entry)) {
      const issueAssetId = canonicalAssetId ?? assetId
      issues.push(
        createIssue(
          'error',
          'invalid-registry-entry',
          `Asset ${issueAssetId} has an invalid export registry entry and cannot be resolved at runtime.`,
          issueAssetId,
          assetReferences,
          `sourceType=${entry.sourceType}`,
        ),
      )
    }
  })

  const blockingIssueCount = issues.filter((issue) => issue.severity === 'error').length
  const warningIssueCount = issues.filter((issue) => issue.severity === 'warning').length
  const summary = buildSceneAssetDiagnosticsSummary(issues)
  return {
    references,
    issues,
    blockingIssueCount,
    warningIssueCount,
    hasBlockingIssues: blockingIssueCount > 0,
    summary,
  }
}

export function buildSceneAssetDiagnosticsSummary(
  issues: SceneAssetDiagnosticIssue[],
  maxItems = 8,
): SceneAssetDiagnosticsSummary {
  return {
    totalIssueCount: issues.length,
    blockingIssueCount: issues.filter((issue) => issue.severity === 'error').length,
    warningIssueCount: issues.filter((issue) => issue.severity === 'warning').length,
    items: issues.slice(0, maxItems).map((issue) => ({
      severity: issue.severity,
      code: issue.code,
      message: issue.message,
      assetId: issue.assetId,
      locations: issue.references.slice(0, 3).map((reference) => reference.path),
    })),
  }
}

export function formatSceneAssetDiagnosticsReport(report: SceneAssetValidationReport): string {
  if (!report.issues.length) {
    return 'No asset validation issues found.'
  }

  const lines = report.issues.slice(0, 8).map((issue, index) => {
    const locations = issue.references.slice(0, 2).map((reference) => reference.path).join(', ')
    const suffix = locations ? ` -> ${locations}` : ''
    const assetText = issue.assetId ? ` [${issue.assetId}]` : ''
    return `${index + 1}. ${issue.message}${assetText}${suffix}`
  })

  const remaining = report.issues.length - lines.length
  if (remaining > 0) {
    lines.push(`And ${remaining} more issue(s) exist in the scene asset diagnostics log.`)
  }

  return lines.join('\n')
}

