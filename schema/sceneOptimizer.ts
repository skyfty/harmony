import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import type { SceneJsonExportDocument, SceneNode } from './core'
import { decodeScenePackageSceneDocument } from './scenePackageSceneCodec'
import { unzipScenePackage } from './scenePackageZip'

export const OPTIMIZED_SCENE_FORMAT = 'harmony-optimized-scene' as const
export const OPTIMIZED_SCENE_VERSION = 1 as const

export type OptimizedVec3 = { x: number; y: number; z: number }

export type OptimizedBounds = {
  min: OptimizedVec3
  max: OptimizedVec3
}

export type OptimizedResourceAvailability = 'embedded' | 'external'

export type OptimizedResourceRecord = {
  logicalId: string
  packagePath: string | null
  resolvedUrl: string | null
  mimeType: string
  assetType: string | null
  byteSize: number
  availability: OptimizedResourceAvailability
  hash: string | null
}

export type OptimizedStaticDrawGroup = {
  id: string
  regionId: string
  nodeIds: string[]
  action: 'merge' | 'instance'
  renderKind: 'model' | 'procedural' | 'primitive'
  sourceAssetId: string | null
  materialKey: string
  transparent: false
}

export type OptimizedDynamicNodeRecord = {
  nodeId: string
  parentId: string | null
  name: string
  reasons: string[]
  resourceIds: string[]
}

export type OptimizedSceneRegion = {
  id: string
  cellX: number
  cellZ: number
  center: OptimizedVec3
  bounds: OptimizedBounds
  neighborIds: string[]
  staticDrawGroupIds: string[]
  dynamicNodeIds: string[]
  resourceIds: string[]
  estimatedResourceBytes: number
}

export type OptimizedScenePolicy = {
  lazyResourceLoading: false
  initialRegionAndExitsReady: true
  deferNonCriticalWorkMs: number
  maxConcurrentRemoteUsers: number
  textureCompression: false
  staticLightingBake: false
}

export type OptimizedSceneManifest = {
  format: typeof OPTIMIZED_SCENE_FORMAT
  version: typeof OPTIMIZED_SCENE_VERSION
  packageId: string
  createdAt: string
  source: {
    packageFormat: string
    packageVersion: number
    sceneId: string
    sceneName: string
    scenePath: string
    entryCount: number
  }
  coordinateSystem: 'harmony-right-handed-y-up-meters'
  cellSizeMeters: number
  scenePath: string
  regions: OptimizedSceneRegion[]
  staticDrawGroups: OptimizedStaticDrawGroup[]
  dynamicNodes: OptimizedDynamicNodeRecord[]
  resources: OptimizedResourceRecord[]
  policy: OptimizedScenePolicy
}

export type OptimizedSceneDiagnostics = {
  nodeCount: number
  staticNodeCount: number
  dynamicNodeCount: number
  batchableStaticNodeCount: number
  staticDrawGroupCount: number
  mergeGroupCount: number
  instanceGroupCount: number
  regionCount: number
  resourceCount: number
  embeddedResourceCount: number
  externalResourceCount: number
  unreferencedEmbeddedResourceCount: number
  dynamicReasons: Record<string, number>
  warnings: string[]
}

export type BuildOptimizedScenePackageOptions = {
  cellSizeMeters?: number
  createdAt?: string
}

export type BuildOptimizedScenePackageResult = {
  bytes: Uint8Array
  manifest: OptimizedSceneManifest
  diagnostics: OptimizedSceneDiagnostics
}

type FlatNode = {
  node: SceneNode
  parentId: string | null
  worldPosition: OptimizedVec3
}

type ResourceCatalogEntry = {
  record: OptimizedResourceRecord
  sourceType: string | null
}

const OPTIMIZED_ROOT = 'optimized'
const OPTIMIZED_MANIFEST_PATH = `${OPTIMIZED_ROOT}/manifest.json`
const OPTIMIZED_DIAGNOSTICS_PATH = `${OPTIMIZED_ROOT}/diagnostics.json`

const DIRECT_DYNAMIC_COMPONENTS: Record<string, string> = {
  behavior: 'behavior-script',
  animationComponent: 'animation',
  rigidbody: 'physics',
  characterController: 'controlled-character',
  vehicle: 'vehicle',
  steer: 'controlled-actor',
  nominate: 'nomination',
  networkSync: 'network-sync',
  online: 'multiplayer',
  cityGenerator: 'runtime-generator',
}

const NON_RENDER_COMPONENTS = new Set([
  'cameraZone',
  'viewPoint',
  'cameraBlocker',
  'guideRoute',
  'autoTour',
  'colliderMesh',
  'boundaryWall',
  'groundAnchor',
])

function finiteNumber(value: unknown, fallback = 0): number {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : fallback
}

function vec3(value: unknown): OptimizedVec3 {
  const source = value && typeof value === 'object'
    ? value as Record<string, unknown>
    : {}
  return {
    x: finiteNumber(source.x),
    y: finiteNumber(source.y),
    z: finiteNumber(source.z),
  }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

function roundVec3(value: OptimizedVec3): OptimizedVec3 {
  return {
    x: round(value.x),
    y: round(value.y),
    z: round(value.z),
  }
}

function rotateEuler(vector: OptimizedVec3, rotation: OptimizedVec3): OptimizedVec3 {
  // Scene nodes use XYZ Euler order. Applying X, then Y, then Z matches Three's
  // Euler order for the subset of transforms needed by the spatial planner.
  let { x, y, z } = vector
  const cosX = Math.cos(rotation.x)
  const sinX = Math.sin(rotation.x)
  const y1 = y * cosX - z * sinX
  const z1 = y * sinX + z * cosX
  y = y1
  z = z1
  const cosY = Math.cos(rotation.y)
  const sinY = Math.sin(rotation.y)
  const x2 = x * cosY + z * sinY
  const z2 = -x * sinY + z * cosY
  x = x2
  z = z2
  const cosZ = Math.cos(rotation.z)
  const sinZ = Math.sin(rotation.z)
  const x3 = x * cosZ - y * sinZ
  const y3 = x * sinZ + y * cosZ
  return { x: x3, y: y3, z }
}

function flattenNodes(document: SceneJsonExportDocument): FlatNode[] {
  const flat: FlatNode[] = []
  const visit = (
    nodes: SceneNode[] | undefined,
    parentId: string | null,
    parentPosition: OptimizedVec3,
    parentRotation: OptimizedVec3,
    parentScale: OptimizedVec3,
  ): void => {
    for (const node of nodes ?? []) {
      const localPosition = vec3(node.position)
      const rotation = vec3(node.rotation)
      const scale = vec3(node.scale)
      const scaled = {
        x: localPosition.x * parentScale.x,
        y: localPosition.y * parentScale.y,
        z: localPosition.z * parentScale.z,
      }
      const rotated = rotateEuler(scaled, parentRotation)
      const worldPosition = {
        x: parentPosition.x + rotated.x,
        y: parentPosition.y + rotated.y,
        z: parentPosition.z + rotated.z,
      }
      flat.push({ node, parentId, worldPosition })
      if (node.children?.length) {
        visit(
          node.children,
          node.id,
          worldPosition,
          {
            x: parentRotation.x + rotation.x,
            y: parentRotation.y + rotation.y,
            z: parentRotation.z + rotation.z,
          },
          {
            x: parentScale.x * scale.x,
            y: parentScale.y * scale.y,
            z: parentScale.z * scale.z,
          },
        )
      }
    }
  }
  visit(document.nodes, null, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })
  return flat
}

function collectStringLeaves(
  value: unknown,
  visit: (value: string, key: string) => void,
  key = '',
  seen = new Set<unknown>(),
): void {
  if (typeof value === 'string') {
    visit(value, key)
    return
  }
  if (!value || typeof value !== 'object' || seen.has(value)) {
    return
  }
  seen.add(value)
  if (Array.isArray(value)) {
    value.forEach((entry) => collectStringLeaves(entry, visit, key, seen))
    return
  }
  for (const [entryKey, entry] of Object.entries(value as Record<string, unknown>)) {
    collectStringLeaves(entry, visit, entryKey, seen)
  }
}

function hashString(value: string): string {
  let high = 0x811c9dc5
  let low = 0x9e3779b9
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    high = Math.imul(high ^ code, 0x01000193) >>> 0
    low = Math.imul(low ^ (code + index), 0x85ebca6b) >>> 0
  }
  return `${high.toString(16).padStart(8, '0')}${low.toString(16).padStart(8, '0')}`
}

function buildResourceCatalog(
  document: SceneJsonExportDocument,
  packageFiles: Record<string, Uint8Array>,
): Map<string, ResourceCatalogEntry> {
  const catalog = new Map<string, ResourceCatalogEntry>()
  const registry = (document.assetRegistry ?? {}) as Record<string, Record<string, unknown>>
  for (const [logicalId, entry] of Object.entries(registry)) {
    const packagePath = typeof entry.zipPath === 'string' && packageFiles[entry.zipPath]
      ? entry.zipPath
      : null
    const resolvedUrl = typeof entry.resolvedUrl === 'string'
      ? entry.resolvedUrl
      : typeof entry.url === 'string'
        ? entry.url
        : null
    const sourceType = typeof entry.sourceType === 'string' ? entry.sourceType : null
    const bytes = Math.max(0, finiteNumber(entry.bytes ?? entry.size))
    catalog.set(logicalId, {
      sourceType,
      record: {
        logicalId,
        packagePath,
        resolvedUrl,
        mimeType: typeof entry.mimeType === 'string'
          ? entry.mimeType
          : typeof entry.ext === 'string'
            ? `application/${entry.ext}`
            : 'application/octet-stream',
        assetType: typeof entry.assetType === 'string' ? entry.assetType : null,
        byteSize: round(bytes),
        availability: packagePath ? 'embedded' : 'external',
        hash: typeof entry.contentHash === 'string' ? entry.contentHash : null,
      },
    })
  }
  return catalog
}

function addResourceId(target: Set<string>, value: string, catalog: Map<string, ResourceCatalogEntry>): void {
  if (catalog.has(value)) {
    target.add(value)
    return
  }
  const compact = value.replace(/^sha256-/, '')
  for (const key of catalog.keys()) {
    if (key === value || key.replace(/^sha256-/, '') === compact) {
      target.add(key)
      return
    }
  }
}

function collectNodeResourceIds(
  node: SceneNode,
  catalog: Map<string, ResourceCatalogEntry>,
): string[] {
  const resources = new Set<string>()
  if (typeof node.sourceAssetId === 'string' && node.sourceAssetId.trim()) {
    const sourceAssetId = node.sourceAssetId.trim()
    resources.add(sourceAssetId)
    if (!catalog.has(sourceAssetId)) {
      catalog.set(sourceAssetId, {
        sourceType: 'unresolved',
        record: {
          logicalId: sourceAssetId,
          packagePath: null,
          resolvedUrl: null,
          mimeType: 'model/gltf-binary',
          assetType: 'model',
          byteSize: 0,
          availability: 'external',
          hash: null,
        },
      })
    }
  }
  collectStringLeaves({
    materials: node.materials,
    dynamicMesh: node.dynamicMesh,
    components: node.components,
    light: node.light,
  }, (value) => {
    addResourceId(resources, value, catalog)
    // Material files often embed texture IDs in serialized JSON strings.
    if (value.trim().startsWith('{')) {
      try {
        collectStringLeaves(JSON.parse(value), (nested) => addResourceId(resources, nested, catalog))
      } catch {
        // Not a serialized material/component payload.
      }
    }
  })
  return Array.from(resources).sort()
}

function collectDirectNodeReferenceIds(nodes: SceneNode[]): Set<string> {
  const nodeIds = new Set(nodes.map((node) => node.id))
  const referenced = new Set<string>()
  for (const node of nodes) {
    collectStringLeaves(node.components, (value) => {
      if (nodeIds.has(value) && value !== node.id) {
        referenced.add(value)
      }
    })
  }
  return referenced
}

function isTransparentNode(node: SceneNode): boolean {
  return (node.materials ?? []).some((material) => (
    material.transparent === true
    || finiteNumber(material.opacity, 1) < 0.999
    || finiteNumber(material.transmission) > 0
  ))
}

function isRenderableNode(node: SceneNode): boolean {
  const components = Object.keys(node.components ?? {})
  if (components.some((type) => NON_RENDER_COMPONENTS.has(type))) {
    return false
  }
  if (node.nodeType === 'Light' || node.nodeType === 'Empty' || node.nodeType === 'Group') {
    return Boolean(node.sourceAssetId || node.dynamicMesh)
  }
  return true
}

function dynamicReasonsForNode(
  flat: FlatNode,
  referencedIds: Set<string>,
  dynamicParentIds: Set<string>,
): string[] {
  const reasons = new Set<string>()
  const { node, parentId } = flat
  if (parentId && dynamicParentIds.has(parentId)) {
    reasons.add('dynamic-parent')
  }
  if (referencedIds.has(node.id)) {
    reasons.add('referenced-by-runtime-script')
  }
  for (const componentType of Object.keys(node.components ?? {})) {
    const reason = DIRECT_DYNAMIC_COMPONENTS[componentType]
    if (reason) {
      reasons.add(reason)
    }
  }
  if (node.nodeType === 'WarpGate') {
    reasons.add('runtime-visual-effect')
  }
  if (node.visible === false) {
    reasons.add('script-controlled-visibility')
  }
  if (isTransparentNode(node)) {
    reasons.add('transparent-draw-order')
  }
  return Array.from(reasons).sort()
}

function materialKeyForNode(node: SceneNode): string {
  const materials = (node.materials ?? []).map((material) => ({
    id: material.id ?? null,
    type: material.type ?? null,
    color: material.color ?? null,
    transparent: material.transparent ?? null,
    opacity: material.opacity ?? null,
    textures: material.textures ?? null,
  }))
  const components = node.components ?? {}
  return hashString(JSON.stringify({
    type: node.nodeType,
    sourceAssetId: node.sourceAssetId ?? null,
    materials,
    wall: components.wall ?? null,
    floor: components.floor ?? null,
  }))
}

function regionIdForPosition(position: OptimizedVec3, cellSize: number): {
  id: string
  cellX: number
  cellZ: number
  center: OptimizedVec3
  bounds: OptimizedBounds
} {
  const cellX = Math.floor(position.x / cellSize)
  const cellZ = Math.floor(position.z / cellSize)
  const minX = cellX * cellSize
  const minZ = cellZ * cellSize
  return {
    id: `r_${cellX}_${cellZ}`,
    cellX,
    cellZ,
    center: { x: minX + cellSize / 2, y: position.y, z: minZ + cellSize / 2 },
    bounds: {
      min: { x: minX, y: -Infinity, z: minZ },
      max: { x: minX + cellSize, y: Infinity, z: minZ + cellSize },
    },
  }
}

function normalizeManifestBounds(regions: OptimizedSceneRegion[]): void {
  for (const region of regions) {
    const finiteYs = [
      region.bounds.min.y,
      region.bounds.max.y,
    ].filter(Number.isFinite)
    const fallbackY = region.center.y
    region.bounds.min.y = finiteYs.length ? Math.min(...finiteYs) : fallbackY - 32
    region.bounds.max.y = finiteYs.length ? Math.max(...finiteYs) : fallbackY + 96
  }
}

function buildDiagnostics(manifest: Omit<OptimizedSceneManifest, 'packageId' | 'createdAt'>): OptimizedSceneDiagnostics {
  const dynamicReasons: Record<string, number> = {}
  for (const node of manifest.dynamicNodes) {
    for (const reason of node.reasons) {
      dynamicReasons[reason] = (dynamicReasons[reason] ?? 0) + 1
    }
  }
  const referencedResourceIds = new Set<string>()
  for (const region of manifest.regions) {
    region.resourceIds.forEach((id) => referencedResourceIds.add(id))
  }
  return {
    nodeCount: manifest.regions.reduce((total, region) => (
      total
      + region.dynamicNodeIds.length
      + region.staticDrawGroupIds.reduce((groupTotal, id) => (
        groupTotal + (manifest.staticDrawGroups.find((group) => group.id === id)?.nodeIds.length ?? 0)
      ), 0)
    ), 0),
    staticNodeCount: 0,
    dynamicNodeCount: manifest.dynamicNodes.length,
    batchableStaticNodeCount: manifest.staticDrawGroups.reduce((total, group) => total + group.nodeIds.length, 0),
    staticDrawGroupCount: manifest.staticDrawGroups.length,
    mergeGroupCount: manifest.staticDrawGroups.filter((group) => group.action === 'merge').length,
    instanceGroupCount: manifest.staticDrawGroups.filter((group) => group.action === 'instance').length,
    regionCount: manifest.regions.length,
    resourceCount: manifest.resources.length,
    embeddedResourceCount: manifest.resources.filter((resource) => resource.availability === 'embedded').length,
    externalResourceCount: manifest.resources.filter((resource) => resource.availability === 'external').length,
    unreferencedEmbeddedResourceCount: manifest.resources.filter((resource) => (
      resource.availability === 'embedded' && !referencedResourceIds.has(resource.logicalId)
    )).length,
    dynamicReasons,
    warnings: [],
  }
}

export function buildOptimizedScenePackage(
  input: Uint8Array,
  options: BuildOptimizedScenePackageOptions = {},
): BuildOptimizedScenePackageResult {
  const cellSizeMeters = Math.max(8, finiteNumber(options.cellSizeMeters, 48))
  const scenePackage = unzipScenePackage(input)
  const sceneEntry = scenePackage.manifest.scenes[0]
  if (!sceneEntry) {
    throw new Error('Scene package has no scene to optimize')
  }
  const sceneBytes = scenePackage.files[sceneEntry.path]
  if (!sceneBytes) {
    throw new Error(`Scene package is missing ${sceneEntry.path}`)
  }
  const document = decodeScenePackageSceneDocument(sceneBytes)
  const flatNodes = flattenNodes(document)
  const referencedIds = collectDirectNodeReferenceIds(flatNodes.map((entry) => entry.node))
  const resourceCatalog = buildResourceCatalog(document, scenePackage.files)
  const nodeResourceIds = new Map(flatNodes.map((entry) => [
    entry.node.id,
    collectNodeResourceIds(entry.node, resourceCatalog),
  ]))

  const dynamicParentIds = new Set<string>()
  const resolvedReasons = new Map<string, string[]>()
  for (const entry of flatNodes) {
    const reasons = dynamicReasonsForNode(entry, referencedIds, dynamicParentIds)
    if (reasons.length > 0) {
      resolvedReasons.set(entry.node.id, reasons)
      dynamicParentIds.add(entry.node.id)
    }
  }

  const regions = new Map<string, OptimizedSceneRegion>()
  for (const entry of flatNodes) {
    const cell = regionIdForPosition(entry.worldPosition, cellSizeMeters)
    if (!regions.has(cell.id)) {
      regions.set(cell.id, {
        id: cell.id,
        cellX: cell.cellX,
        cellZ: cell.cellZ,
        center: roundVec3(cell.center),
        bounds: cell.bounds,
        neighborIds: [],
        staticDrawGroupIds: [],
        dynamicNodeIds: [],
        resourceIds: [],
        estimatedResourceBytes: 0,
      })
    }
  }

  const dynamicNodes: OptimizedDynamicNodeRecord[] = []
  const preliminaryGroups = new Map<string, {
    regionId: string
    nodeIds: string[]
    renderKind: OptimizedStaticDrawGroup['renderKind']
    sourceAssetId: string | null
    materialKey: string
  }>()
  let staticNodeCount = 0
  for (const entry of flatNodes) {
    const cell = regionIdForPosition(entry.worldPosition, cellSizeMeters)
    const region = regions.get(cell.id)!
    const resources = nodeResourceIds.get(entry.node.id) ?? []
    for (const resourceId of resources) {
      if (!region.resourceIds.includes(resourceId)) {
        region.resourceIds.push(resourceId)
        region.estimatedResourceBytes += resourceCatalog.get(resourceId)?.record.byteSize ?? 0
      }
    }
    const reasons = resolvedReasons.get(entry.node.id)
    if (reasons) {
      dynamicNodes.push({
        nodeId: entry.node.id,
        parentId: entry.parentId,
        name: entry.node.name ?? '',
        reasons,
        resourceIds: resources,
      })
      region.dynamicNodeIds.push(entry.node.id)
      continue
    }
    staticNodeCount += 1
    if (!isRenderableNode(entry.node)) {
      continue
    }
    const sourceAssetId = typeof entry.node.sourceAssetId === 'string'
      ? entry.node.sourceAssetId
      : null
    const renderKind: OptimizedStaticDrawGroup['renderKind'] = sourceAssetId
      ? 'model'
      : entry.node.dynamicMesh
        ? 'procedural'
        : 'primitive'
    const materialKey = materialKeyForNode(entry.node)
    const identityKey = `${cell.id}|${renderKind}|${sourceAssetId ?? materialKey}|${materialKey}`
    const group = preliminaryGroups.get(identityKey) ?? {
      regionId: cell.id,
      nodeIds: [],
      renderKind,
      sourceAssetId,
      materialKey,
    }
    group.nodeIds.push(entry.node.id)
    preliminaryGroups.set(identityKey, group)
  }

  const staticDrawGroups: OptimizedStaticDrawGroup[] = []
  let groupIndex = 0
  for (const group of preliminaryGroups.values()) {
    const id = `g_${groupIndex}`
    groupIndex += 1
    staticDrawGroups.push({
      id,
      regionId: group.regionId,
      nodeIds: group.nodeIds.sort(),
      action: group.nodeIds.length > 1 && group.sourceAssetId ? 'instance' : 'merge',
      renderKind: group.renderKind,
      sourceAssetId: group.sourceAssetId,
      materialKey: group.materialKey,
      transparent: false,
    })
    regions.get(group.regionId)?.staticDrawGroupIds.push(id)
  }

  const regionList = Array.from(regions.values())
  const regionIdSet = new Set(regionList.map((region) => region.id))
  for (const region of regionList) {
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        if (dx === 0 && dz === 0) {
          continue
        }
        const neighborId = `r_${region.cellX + dx}_${region.cellZ + dz}`
        if (regionIdSet.has(neighborId)) {
          region.neighborIds.push(neighborId)
        }
      }
    }
    region.neighborIds.sort()
    region.staticDrawGroupIds.sort()
    region.dynamicNodeIds.sort()
    region.resourceIds.sort()
  }
  normalizeManifestBounds(regionList)

  const referencedResources = new Set(regionList.flatMap((region) => region.resourceIds))
  const resources = Array.from(referencedResources)
    .map((id) => resourceCatalog.get(id)?.record)
    .filter((record): record is OptimizedResourceRecord => Boolean(record))
    .sort((left, right) => left.logicalId.localeCompare(right.logicalId))
  const baseManifest: Omit<OptimizedSceneManifest, 'packageId' | 'createdAt'> = {
    format: OPTIMIZED_SCENE_FORMAT,
    version: OPTIMIZED_SCENE_VERSION,
    source: {
      packageFormat: scenePackage.manifest.format,
      packageVersion: scenePackage.manifest.version,
      sceneId: document.id,
      sceneName: document.name ?? '',
      scenePath: sceneEntry.path,
      entryCount: Object.keys(scenePackage.files).length,
    },
    coordinateSystem: 'harmony-right-handed-y-up-meters',
    cellSizeMeters,
    scenePath: sceneEntry.path,
    regions: regionList.sort((left, right) => left.id.localeCompare(right.id)),
    staticDrawGroups,
    dynamicNodes: dynamicNodes.sort((left, right) => left.nodeId.localeCompare(right.nodeId)),
    resources,
    policy: {
      lazyResourceLoading: false,
      initialRegionAndExitsReady: true,
      deferNonCriticalWorkMs: 150,
      maxConcurrentRemoteUsers: 8,
      textureCompression: false,
      staticLightingBake: false,
    },
  }
  const diagnostics = buildDiagnostics(baseManifest)
  diagnostics.staticNodeCount = staticNodeCount
  diagnostics.nodeCount = staticNodeCount + dynamicNodes.length
  diagnostics.warnings = [
    ...(diagnostics.externalResourceCount > 0
      ? [`${diagnostics.externalResourceCount} referenced resources remain external in this first-stage package`]
      : []),
  ]
  const packageId = hashString(JSON.stringify({
    sceneId: document.id,
    regions: baseManifest.regions,
    groups: staticDrawGroups,
    dynamic: dynamicNodes,
    resources,
  }))
  const manifest: OptimizedSceneManifest = {
    ...baseManifest,
    packageId,
    createdAt: options.createdAt ?? new Date().toISOString(),
  }
  const outputFiles: Record<string, Uint8Array> = {
    ...scenePackage.files,
    [OPTIMIZED_MANIFEST_PATH]: strToU8(JSON.stringify(manifest)),
    [OPTIMIZED_DIAGNOSTICS_PATH]: strToU8(JSON.stringify(diagnostics, null, 2)),
  }
  return {
    bytes: zipSync(outputFiles, { level: 6 }),
    manifest,
    diagnostics,
  }
}

export function parseOptimizedSceneManifest(raw: unknown): OptimizedSceneManifest {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Optimized scene manifest must be an object')
  }
  const manifest = raw as Partial<OptimizedSceneManifest>
  if (manifest.format !== OPTIMIZED_SCENE_FORMAT || manifest.version !== OPTIMIZED_SCENE_VERSION) {
    throw new Error('Unsupported optimized scene package format or version')
  }
  if (
    !Array.isArray(manifest.regions)
    || !Array.isArray(manifest.staticDrawGroups)
    || !Array.isArray(manifest.dynamicNodes)
    || !Array.isArray(manifest.resources)
  ) {
    throw new Error('Optimized scene manifest is incomplete')
  }
  return manifest as OptimizedSceneManifest
}

export function inspectOptimizedScenePackage(bytes: Uint8Array): {
  manifest: OptimizedSceneManifest
  diagnostics: OptimizedSceneDiagnostics | null
  entryPaths: string[]
  document: SceneJsonExportDocument
  files: Record<string, Uint8Array>
} {
  const files = unzipSync(bytes)
  const manifestBytes = files[OPTIMIZED_MANIFEST_PATH]
  if (!manifestBytes) {
    throw new Error(`Not an optimized scene package: missing ${OPTIMIZED_MANIFEST_PATH}`)
  }
  const manifest = parseOptimizedSceneManifest(JSON.parse(strFromU8(manifestBytes)))
  const diagnosticsBytes = files[OPTIMIZED_DIAGNOSTICS_PATH]
  const sceneBytes = files[manifest.scenePath]
  if (!sceneBytes) {
    throw new Error(`Optimized scene package is missing ${manifest.scenePath}`)
  }
  return {
    manifest,
    diagnostics: diagnosticsBytes
      ? JSON.parse(strFromU8(diagnosticsBytes)) as OptimizedSceneDiagnostics
      : null,
    entryPaths: Object.keys(files).sort(),
    document: decodeScenePackageSceneDocument(sceneBytes),
    files,
  }
}

export const OPTIMIZED_SCENE_MANIFEST_PATH = OPTIMIZED_MANIFEST_PATH
export const OPTIMIZED_SCENE_DIAGNOSTICS_PATH = OPTIMIZED_DIAGNOSTICS_PATH
