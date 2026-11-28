import * as THREE from 'three'
import type { SceneMaterialTextureRef, WallDynamicMesh } from '@schema/core'
import { applyMaterialOverrides, type MaterialTextureAssignmentOptions } from '@schema/material'
import {
  createWallRenderGroup,
  type WallRenderAssetObjects,
  type WallRenderOptions,
} from '@schema/wallMesh'
import { buildWallDynamicMeshFromWorldSegments } from '@/stores/wallUtils'
import { disposeThumbnailObject, renderObjectThumbnailDataUrl } from '@/utils/objectThumbnailRenderer'
import {
  buildWallNodeMaterialsFromPreset,
  shouldPreserveTextureWallPresetMaterials,
} from '@/utils/wallPresetNodeMaterials'
import type { WallPresetData } from '@/utils/wallPreset'

export const WALL_PRESET_PREVIEW_SHARED_ASSET_USERDATA_KEY = '__harmonyWallPresetPreviewSharedAsset'

function buildTextureRefKey(ref: SceneMaterialTextureRef): string {
  const assetId = typeof ref.assetId === 'string' ? ref.assetId.trim() : ''
  const name = typeof ref.name === 'string' ? ref.name.trim() : ''
  return JSON.stringify({
    assetId,
    name,
    settings: ref.settings ?? null,
  })
}

async function preloadWallPresetTextures(
  refs: readonly SceneMaterialTextureRef[],
  resolveTexture: (ref: SceneMaterialTextureRef) => Promise<THREE.Texture | null>,
): Promise<Map<string, THREE.Texture | null>> {
  const resolved = new Map<string, THREE.Texture | null>()

  await Promise.all(refs.map(async (ref) => {
    const key = buildTextureRefKey(ref)
    try {
      const texture = await resolveTexture(ref)
      resolved.set(key, texture)
    } catch {
      resolved.set(key, null)
    }
  }))

  return resolved
}


function collectWallPresetAssetIds(preset: WallPresetData): string[] {
  return Array.from(
    new Set(
      [
        preset.wallProps.bodyAssetId,
        preset.wallProps.headAssetId,
        preset.wallProps.footAssetId,
        preset.wallProps.bodyEndCapAssetId,
        preset.wallProps.headEndCapAssetId,
        preset.wallProps.footEndCapAssetId,
        ...((preset.wallProps.cornerModels ?? []).flatMap((entry) => [entry.bodyAssetId, entry.headAssetId, entry.footAssetId])),
      ]
        .map((assetId) => (typeof assetId === 'string' ? assetId.trim() : ''))
        .filter((assetId) => assetId.length > 0),
    ),
  )
}

function collectWallPresetTextureAssetIds(preset: WallPresetData): string[] {
  return Array.from(new Set([
    preset.wallProps.bodyTextureAssetId,
    preset.wallProps.postTextureAssetId,
    preset.wallProps.headTextureAssetId,
    preset.wallProps.footTextureAssetId,
    ...preset.wallProps.cornerModels.flatMap((entry) => [
      entry.bodyTextureAssetId,
      entry.headTextureAssetId,
      entry.footTextureAssetId,
    ]),
  ]
    .map((assetId) => (typeof assetId === 'string' ? assetId.trim() : ''))
    .filter((assetId) => assetId.length > 0)))
}

function buildWallRenderAssetsFromPreset(
  preset: WallPresetData,
  loadedAssetObjects: Map<string, THREE.Object3D>,
  loadedTextures: Map<string, THREE.Texture>,
): WallRenderAssetObjects {
  const wallProps = preset.wallProps
  const resolveAsset = (assetId: string | null | undefined): THREE.Object3D | null => {
    const normalized = typeof assetId === 'string' ? assetId.trim() : ''
    return normalized ? loadedAssetObjects.get(normalized) ?? null : null
  }
  const resolveCornerAssetMap = (assetIds: string[]): Record<string, THREE.Object3D | null> | null => {
    if (!assetIds.length) {
      return null
    }
    const map: Record<string, THREE.Object3D | null> = {}
    assetIds.forEach((assetId) => {
      const resolved = resolveAsset(assetId)
      if (resolved) {
        map[assetId] = resolved
      }
    })
    return Object.keys(map).length ? map : null
  }

  const bodyCornerAssetIds = Array.from(new Set((wallProps.cornerModels ?? []).map((entry) => entry.bodyAssetId).filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)))
  const headCornerAssetIds = Array.from(new Set((wallProps.cornerModels ?? []).map((entry) => entry.headAssetId).filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)))
  const footCornerAssetIds = Array.from(new Set((wallProps.cornerModels ?? []).map((entry) => entry.footAssetId).filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)))

  const assets: WallRenderAssetObjects = {
    texturesByAssetId: {},
  }
  const bodyObject = resolveAsset(wallProps.bodyAssetId)
  if (bodyObject) assets.bodyObject = bodyObject
  const headObject = resolveAsset(wallProps.headAssetId)
  if (headObject) assets.headObject = headObject
  const footObject = resolveAsset(wallProps.footAssetId)
  if (footObject) assets.footObject = footObject
  const bodyEndCapObject = resolveAsset(wallProps.bodyEndCapAssetId)
  if (bodyEndCapObject) assets.bodyEndCapObject = bodyEndCapObject
  const headEndCapObject = resolveAsset(wallProps.headEndCapAssetId)
  if (headEndCapObject) assets.headEndCapObject = headEndCapObject
  const footEndCapObject = resolveAsset(wallProps.footEndCapAssetId)
  if (footEndCapObject) assets.footEndCapObject = footEndCapObject

  const bodyCornerMap = resolveCornerAssetMap(bodyCornerAssetIds)
  if (bodyCornerMap) assets.bodyCornerObjectsByAssetId = bodyCornerMap
  const headCornerMap = resolveCornerAssetMap(headCornerAssetIds)
  if (headCornerMap) assets.headCornerObjectsByAssetId = headCornerMap
  const footCornerMap = resolveCornerAssetMap(footCornerAssetIds)
  if (footCornerMap) assets.footCornerObjectsByAssetId = footCornerMap

  for (const assetId of collectWallPresetTextureAssetIds(preset)) {
    const texture = loadedTextures.get(assetId)
    if (!texture) {
      continue
    }
    const image = texture.image as {
      width?: number
      height?: number
      naturalWidth?: number
      naturalHeight?: number
    } | null | undefined
    const width = Number(image?.naturalWidth ?? image?.width)
    const height = Number(image?.naturalHeight ?? image?.height)
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      assets.texturesByAssetId![assetId] = { texture, width, height }
    }
  }

  return assets
}

function buildWallRenderOptionsFromPreset(preset: WallPresetData, definition: WallDynamicMesh): WallRenderOptions {
  return {
    bodyMaterialConfigId: preset.wallProps.bodyMaterialConfigId ?? definition.bodyMaterialConfigId ?? preset.materialOrder?.[0] ?? null,
    cornerModels: preset.wallProps.cornerModels ?? [],
    wallRenderMode: preset.wallProps.wallRenderMode,
    repeatInstanceStep: preset.wallProps.repeatInstanceStep,
    bodyTextureAssetId: preset.wallProps.bodyTextureAssetId,
    bodyTextureLayout: preset.wallProps.bodyTextureLayout,
    bodyHeightMeters: preset.wallProps.bodyHeightMeters,
    bodyVerticalAnchor: preset.wallProps.bodyVerticalAnchor,
    bodyOffsetY: preset.wallProps.bodyOffsetY,
    postTextureAssetId: preset.wallProps.postTextureAssetId,
    postSpacingMeters: preset.wallProps.postSpacingMeters,
    postWidthMeters: preset.wallProps.postWidthMeters,
    postHeightMeters: preset.wallProps.postHeightMeters,
    postOffsetLocal: preset.wallProps.postOffsetLocal,
    bodyTextureMapping: preset.wallProps.bodyTextureMapping,
    postTextureMapping: preset.wallProps.postTextureMapping,
    headTextureMapping: preset.wallProps.headTextureMapping,
    footTextureMapping: preset.wallProps.footTextureMapping,
    postFacing: preset.wallProps.postFacing,
    headTextureAssetId: preset.wallProps.headTextureAssetId,
    footTextureAssetId: preset.wallProps.footTextureAssetId,
    headAssetHeight: Number.isFinite(preset.wallProps.headAssetHeight) ? Number(preset.wallProps.headAssetHeight) : undefined,
    footAssetHeight: Number.isFinite(preset.wallProps.footAssetHeight) ? Number(preset.wallProps.footAssetHeight) : undefined,
    bodyUvAxis: preset.wallProps.bodyUvAxis,
    headUvAxis: preset.wallProps.headUvAxis,
    footUvAxis: preset.wallProps.footUvAxis,
    bodyOrientation: preset.wallProps.bodyOrientation,
    headOrientation: preset.wallProps.headOrientation,
    footOrientation: preset.wallProps.footOrientation,
    bodyEndCapOffsetLocal: preset.wallProps.bodyEndCapOffsetLocal,
    bodyEndCapOrientation: preset.wallProps.bodyEndCapOrientation,
    headEndCapOffsetLocal: preset.wallProps.headEndCapOffsetLocal,
    headEndCapOrientation: preset.wallProps.headEndCapOrientation,
    footEndCapOffsetLocal: preset.wallProps.footEndCapOffsetLocal,
    footEndCapOrientation: preset.wallProps.footEndCapOrientation,
  }
}

export function prepareWallPreviewImportedObject(object: THREE.Object3D): THREE.Object3D {
  object.traverse((child: THREE.Object3D) => {
    const mesh = child as THREE.Mesh
    if (!mesh || !mesh.isMesh) {
      return
    }
    mesh.castShadow = true
    mesh.receiveShadow = true
  })
  return object
}

export function buildWallPresetPreviewDynamicMesh(
  preset: WallPresetData,
  options: { rectSizeMeters?: number } = {},
): WallDynamicMesh {
  const rectSize = typeof options.rectSizeMeters === 'number' && Number.isFinite(options.rectSizeMeters)
    ? Math.max(0.1, options.rectSizeMeters)
    : 3
  const half = rectSize * 0.5
  const built = buildWallDynamicMeshFromWorldSegments(
    [
      { start: { x: -half, y: 0, z: -half }, end: { x: half, y: 0, z: -half } },
      { start: { x: half, y: 0, z: -half }, end: { x: half, y: 0, z: half } },
      { start: { x: half, y: 0, z: half }, end: { x: -half, y: 0, z: half } },
      { start: { x: -half, y: 0, z: half }, end: { x: -half, y: 0, z: -half } },
    ],
    {
      height: preset.wallProps.height,
      width: preset.wallProps.width,
      thickness: preset.wallProps.thickness,
    },
  )

  if (!built) {
    throw new Error('无法构建墙体预览几何')
  }

  return {
    ...built.definition,
    bodyMaterialConfigId: preset.wallProps.bodyMaterialConfigId ?? preset.materialOrder?.[0] ?? null,
  }
}

export async function buildWallPresetPreviewObject(options: {
  preset: WallPresetData
  loadAssetMesh: (assetId: string) => Promise<THREE.Object3D | null>
  loadWallTexture: (assetId: string) => Promise<THREE.Texture | null>
  materialOverrideOptions?: MaterialTextureAssignmentOptions
}): Promise<THREE.Object3D | null> {
  const definition = buildWallPresetPreviewDynamicMesh(options.preset, { rectSizeMeters: 10 })
  const loadedAssetObjects = new Map<string, THREE.Object3D>()
  const loadedTextures = new Map<string, THREE.Texture>()
  const preserveTextureMaterials = shouldPreserveTextureWallPresetMaterials(options.preset)
  const assetIds = preserveTextureMaterials ? [] : collectWallPresetAssetIds(options.preset)


  for (const assetId of assetIds) {
    const loaded = await options.loadAssetMesh(assetId)

    if (!loaded) {
      continue
    }
    prepareWallPreviewImportedObject(loaded)
    loadedAssetObjects.set(assetId, loaded)

  }

  for (const assetId of collectWallPresetTextureAssetIds(options.preset)) {
    const texture = await options.loadWallTexture(assetId).catch(() => null)
    if (texture) {
      loadedTextures.set(assetId, texture)
    }
  }

  const renderAssets = buildWallRenderAssetsFromPreset(options.preset, loadedAssetObjects, loadedTextures)
  const renderOptions = buildWallRenderOptionsFromPreset(options.preset, definition)


  const wallObject = createWallRenderGroup(definition, renderAssets, renderOptions)
  wallObject.name = options.preset.name || 'Wall Preset Preview'

  if (!preserveTextureMaterials && options.materialOverrideOptions) {
    const nodeMaterials = buildWallNodeMaterialsFromPreset(options.preset)
    if (nodeMaterials.length > 0) {
      const textureRefs = nodeMaterials.flatMap((material) =>
        Object.values(material.textures ?? {}).filter((ref): ref is SceneMaterialTextureRef => Boolean(ref)))
      const resolveTexture = options.materialOverrideOptions.resolveTexture
      const resolvedTextures = resolveTexture
        ? await preloadWallPresetTextures(textureRefs, async (ref) => await resolveTexture(ref))
        : new Map<string, THREE.Texture | null>()
      applyMaterialOverrides(
        wallObject,
        nodeMaterials,
        {
          ...options.materialOverrideOptions,
          resolveTexture: async (ref) => {
            if (!resolveTexture) {
              return null
            }
            return resolvedTextures.get(buildTextureRefKey(ref)) ?? null
          },
        },
      )
      await Promise.resolve()
    }
  }
  loadedTextures.forEach((texture) => texture.dispose())

  return wallObject
}

export async function renderWallPresetThumbnailDataUrl(options: {
  preset: WallPresetData
  loadAssetMesh: (assetId: string) => Promise<THREE.Object3D | null>
  resolveTexture?: (ref: SceneMaterialTextureRef) => Promise<THREE.Texture | null>
  width: number
  height: number
}): Promise<string | null> {
  const materialOverrideOptions: MaterialTextureAssignmentOptions | undefined = options.resolveTexture
    ? { resolveTexture: options.resolveTexture }
    : undefined

  const wallObject = await buildWallPresetPreviewObject({
    preset: options.preset,
    loadAssetMesh: options.loadAssetMesh,
    loadWallTexture: async (assetId) => {
      if (!options.resolveTexture) {
        return null
      }
      return await options.resolveTexture({ assetId })
    },
    materialOverrideOptions,
  })
  if (!wallObject) {
    return null
  }

  const dataUrl = renderObjectThumbnailDataUrl({
    object: wallObject,
    width: options.width,
    height: options.height,
  })

  disposeThumbnailObject(wallObject, {
    preserveMeshUserDataFlag: WALL_PRESET_PREVIEW_SHARED_ASSET_USERDATA_KEY,
  })
  return dataUrl
}
