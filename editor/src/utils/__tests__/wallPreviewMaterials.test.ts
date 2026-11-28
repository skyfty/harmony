import * as THREE from 'three'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  WALL_COMPONENT_TYPE,
  resolveWallComponentPropsFromMesh,
  type WallComponentProps,
} from '@schema/components'
import type { SceneNode } from '@schema/core'
import { buildWallDynamicMeshFromWorldSegments } from '@/stores/wallUtils'
import { BUILTIN_AIR_WALL_PRESET } from '@/stores/wallPresetActions'
import { buildWallPreviewObjectFromNode } from '@/utils/wallFloorPreviewBuilder'
import { buildWallPresetPreviewObject } from '@/utils/wallPresetSceneGraphPreview'
import { configureThumbnailRenderer } from '@/utils/objectThumbnailRenderer'
import { loadTextureFromFile } from '@/utils/textureAsset'
import type { WallPresetData } from '@/utils/wallPreset'
import { applyWallPresetPreviewMaterialOverrides } from '@/utils/wallPresetNodeMaterials'

vi.mock('@/utils/textureAsset', () => ({
  loadTextureFromFile: vi.fn(),
}))

function makeTexture(width = 2, height = 1): THREE.Texture {
  const texture = new THREE.Texture()
  texture.image = { width, height }
  texture.needsUpdate = true
  return texture
}

function makeWallDefinition() {
  const built = buildWallDynamicMeshFromWorldSegments(
    [{ start: { x: 0, y: 0, z: 0 }, end: { x: 4, y: 0, z: 0 } }],
    { height: 1, width: 0.2, thickness: 0.2 },
  )
  if (!built) {
    throw new Error('Failed to build wall fixture')
  }
  return built.definition
}

function makeTextureWallPreset(): WallPresetData {
  return {
    ...BUILTIN_AIR_WALL_PRESET,
    name: 'Texture Wall Preview',
    wallProps: {
      ...BUILTIN_AIR_WALL_PRESET.wallProps,
      wallRenderMode: 'texture',
      bodyMaterialConfigId: 'body-config',
      bodyTextureAssetId: 'body-texture',
      bodyHeightMeters: 0.14,
      bodyVerticalAnchor: 'top',
      postTextureAssetId: 'post-texture',
      postSpacingMeters: 2,
      postWidthMeters: 0.4,
      postHeightMeters: 1,
    },
    materialOrder: ['body-config'],
    materialPatches: {
      'body-config': {
        id: 'body-config',
        name: 'Body',
        type: 'MeshStandardMaterial',
        props: {
          color: '#cfd2d6',
          metalness: 0,
          roughness: 1,
        },
      },
    },
  }
}

function findWallPart(root: THREE.Object3D, part: 'body' | 'post'): THREE.Mesh {
  let match: THREE.Mesh | null = null
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!match && mesh.isMesh && mesh.userData.wallTexturePart === part) {
      match = mesh
    }
  })
  if (!match) {
    throw new Error(`Missing wall ${part} mesh`)
  }
  return match
}

describe('wall thumbnail material ownership', () => {
  beforeEach(() => {
    vi.mocked(loadTextureFromFile).mockReset()
  })

  it('keeps generated body and post textures on prefab previews', async () => {
    const definition = makeWallDefinition()
    const baseProps = resolveWallComponentPropsFromMesh(definition)
    const wallProps: WallComponentProps = {
      ...baseProps,
      wallRenderMode: 'texture',
      bodyMaterialConfigId: 'body-config',
      bodyTextureAssetId: 'body-texture',
      bodyHeightMeters: 0.14,
      bodyVerticalAnchor: 'top',
      postTextureAssetId: 'post-texture',
      postSpacingMeters: 2,
      postWidthMeters: 0.4,
      postHeightMeters: 1,
    }
    const node = {
      id: 'texture-wall-node',
      name: 'Texture Wall',
      nodeType: 'Mesh',
      dynamicMesh: definition,
      components: {
        [WALL_COMPONENT_TYPE]: {
          id: 'wall-component',
          type: WALL_COMPONENT_TYPE,
          enabled: true,
          props: wallProps,
        },
      },
      materials: [{
        id: 'body-config',
        name: 'Body',
        type: 'MeshStandardMaterial',
        color: '#cfd2d6',
        metalness: 0,
        roughness: 1,
      }],
    } as unknown as SceneNode
    const bodyTexture = makeTexture(2, 1)
    const postTexture = makeTexture(1, 4)
    vi.mocked(loadTextureFromFile).mockImplementation(async (file: File) =>
      file.name.includes('post') ? postTexture : bodyTexture)

    const wallObject = await buildWallPreviewObjectFromNode({
      node,
      resolveAssetFile: async (assetId) => new File([new Uint8Array([1])], `${assetId}.png`, { type: 'image/png' }),
      materialOverrideOptions: { resolveTexture: async () => null },
    })

    expect(wallObject).toBeInstanceOf(THREE.Group)
    const bodyMaterial = findWallPart(wallObject!, 'body').material as THREE.MeshLambertMaterial
    const postMaterial = findWallPart(wallObject!, 'post').material as THREE.MeshLambertMaterial
    expect(bodyMaterial).toBeInstanceOf(THREE.MeshLambertMaterial)
    expect(postMaterial).toBeInstanceOf(THREE.MeshLambertMaterial)
    expect(bodyMaterial.map?.image).toBe(bodyTexture.image)
    expect(postMaterial.map?.image).toBe(postTexture.image)
    expect(bodyMaterial.color.getHexString()).toBe('ffffff')
  })

  it('skips preset node material patches for texture walls', async () => {
    const preset = makeTextureWallPreset()
    const bodyTexture = makeTexture(2, 1)
    const postTexture = makeTexture(1, 4)
    const wallObject = await buildWallPresetPreviewObject({
      preset,
      loadAssetMesh: async () => null,
      loadWallTexture: async (assetId) => assetId === 'body-texture' ? bodyTexture : postTexture,
      materialOverrideOptions: { resolveTexture: async () => null },
    })

    expect(wallObject).toBeInstanceOf(THREE.Group)
    const bodyMaterial = findWallPart(wallObject!, 'body').material as THREE.MeshLambertMaterial
    const postMaterial = findWallPart(wallObject!, 'post').material as THREE.MeshLambertMaterial
    expect(bodyMaterial).toBeInstanceOf(THREE.MeshLambertMaterial)
    expect(postMaterial).toBeInstanceOf(THREE.MeshLambertMaterial)
    expect(bodyMaterial.map?.image).toBe(bodyTexture.image)
    expect(postMaterial.map?.image).toBe(postTexture.image)
  })

  it('keeps generated texture materials in wall drag previews', () => {
    const preset = makeTextureWallPreset()
    const texture = makeTexture(2, 1)
    const material = new THREE.MeshLambertMaterial({
      map: texture,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    mesh.userData.wallTexturePart = 'body'
    const preview = new THREE.Group()
    preview.add(mesh)

    applyWallPresetPreviewMaterialOverrides(preview, preset, {
      resolveTexture: async () => null,
    })

    expect(mesh.material).toBe(material)
    expect((mesh.material as THREE.MeshLambertMaterial).map).toBe(texture)
  })

  it('restores generated texture materials after switching from a material wall preset', () => {
    const texture = makeTexture(2, 1)
    const originalMaterial = new THREE.MeshLambertMaterial({
      map: texture,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), originalMaterial)
    mesh.userData.materialConfigId = 'body-config'
    const preview = new THREE.Group()
    preview.add(mesh)
    const materialPreset: WallPresetData = {
      ...BUILTIN_AIR_WALL_PRESET,
      name: 'Material Wall Preview',
      wallProps: {
        ...BUILTIN_AIR_WALL_PRESET.wallProps,
        wallRenderMode: 'stretch',
        bodyMaterialConfigId: 'body-config',
      },
      materialOrder: ['body-config'],
      materialPatches: {
        'body-config': {
          id: 'body-config',
          name: 'Body',
          type: 'MeshStandardMaterial',
          props: {
            color: '#ff0000',
            metalness: 0,
            roughness: 1,
          },
        },
      },
    }

    applyWallPresetPreviewMaterialOverrides(preview, materialPreset, {
      resolveTexture: async () => null,
    })
    expect(mesh.material).toBeInstanceOf(THREE.MeshStandardMaterial)
    expect((mesh.material as unknown as THREE.MeshStandardMaterial).color.getHexString()).toBe('ff0000')

    applyWallPresetPreviewMaterialOverrides(preview, makeTextureWallPreset(), {
      resolveTexture: async () => null,
    })
    expect(mesh.material).toBeInstanceOf(THREE.MeshLambertMaterial)
    expect((mesh.material as THREE.MeshLambertMaterial).map).toBe(texture)
  })

  it('still applies meaningful node materials to non-texture wall presets', async () => {
    const preset: WallPresetData = {
      ...BUILTIN_AIR_WALL_PRESET,
      name: 'Material Wall Preview',
      wallProps: {
        ...BUILTIN_AIR_WALL_PRESET.wallProps,
        wallRenderMode: 'stretch',
        bodyMaterialConfigId: 'body-config',
        bodyTextureAssetId: null,
        postTextureAssetId: null,
      },
      materialOrder: ['body-config'],
      materialPatches: {
        'body-config': {
          id: 'body-config',
          name: 'Body',
          type: 'MeshStandardMaterial',
          props: {
            color: '#ff0000',
            metalness: 0,
            roughness: 1,
          },
        },
      },
    }
    const wallObject = await buildWallPresetPreviewObject({
      preset,
      loadAssetMesh: async () => null,
      loadWallTexture: async () => null,
      materialOverrideOptions: { resolveTexture: async () => null },
    })

    const mesh = wallObject!.children.find(
      (child): child is THREE.Mesh => (child as THREE.Mesh).isMesh,
    )
    expect(mesh?.material).toBeInstanceOf(THREE.MeshStandardMaterial)
    expect((mesh!.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('ff0000')
  })

  it('uses the editor color pipeline for thumbnails', () => {
    const renderer = {
      outputColorSpace: THREE.LinearSRGBColorSpace,
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 0,
      shadowMap: { enabled: false },
    } as unknown as THREE.WebGLRenderer

    configureThumbnailRenderer(renderer)

    expect(renderer.outputColorSpace).toBe(THREE.SRGBColorSpace)
    expect(renderer.toneMapping).toBe(THREE.CineonToneMapping)
    expect(renderer.toneMappingExposure).toBe(1)
    expect(renderer.shadowMap.enabled).toBe(true)
  })
})
