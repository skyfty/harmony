import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import { collectSceneNodeDependencyAssetIds } from '@/utils/sceneAssetCollectors'

describe('scene asset dependency collection', () => {
  it('ignores editor-only source material bookkeeping when loading runtime dependencies', () => {
    const nodes = [{
      id: 'imported-model',
      name: 'Imported Model',
      nodeType: 'Mesh',
      materials: [{
        id: '__scene_default_material__',
        name: 'Glass',
        type: 'MeshStandardMaterial',
        color: '#ffffff',
        sourceMaterialAssetId: 'deleted-material-asset',
        textureAssetIds: ['glass-texture'],
        textureOverrides: ['albedo'],
        textures: {
          albedo: {
            assetId: 'glass-texture',
            name: 'glass.png',
          },
          normal: null,
          metalness: null,
          roughness: null,
          ao: null,
          emissive: null,
          displacement: null,
        },
      }],
    } as unknown as SceneNode]

    const dependencies = collectSceneNodeDependencyAssetIds(nodes)

    expect(dependencies.has('glass-texture')).toBe(true)
    expect(dependencies.has('deleted-material-asset')).toBe(false)
  })

  it('ignores derived surface-image and instancing metadata but keeps authored user-data assets', () => {
    const nodes = [{
      id: 'metadata-node',
      name: 'Metadata Node',
      nodeType: 'Mesh',
      userData: {
        instancedAssetId: 'derived-instanced-asset',
        __surfaceImage: {
          assetId: 'stale-surface-image',
        },
        authoredDependencyAssetId: 'authored-user-data-asset',
      },
    } as unknown as SceneNode]

    const dependencies = collectSceneNodeDependencyAssetIds(nodes)

    expect(dependencies.has('derived-instanced-asset')).toBe(false)
    expect(dependencies.has('stale-surface-image')).toBe(false)
    expect(dependencies.has('authored-user-data-asset')).toBe(true)
  })
})
