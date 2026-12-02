import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import type { StoredSceneDocument } from '@/types/stored-scene-document'
import { scanDerivedAssetReferenceRepairs } from '../sceneAssetReferenceRepair'

function createScene(overrides: Partial<StoredSceneDocument> = {}): StoredSceneDocument {
  return {
    id: 'scene-asset-repair',
    name: 'Asset Repair',
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    nodes: [],
    environment: {},
    groundSettings: {},
    assetCatalog: {},
    assetRegistry: {},
    ...overrides,
  } as StoredSceneDocument
}

function createSurfaceImageNode(assetId: string, albedoAssetId?: string): SceneNode {
  return {
    id: 'surface-image',
    name: 'Surface Image 01',
    nodeType: 'Mesh',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    visible: true,
    userData: {
      __surfaceImage: {
        version: 1,
        assetId,
        targetNodeId: 'target',
        attachmentMode: 'world',
        widthMeters: 1,
        heightMeters: 1,
      },
    },
    materials: albedoAssetId
      ? [{
        id: 'material',
        type: 'MeshBasicMaterial',
        textures: {
          albedo: { assetId: albedoAssetId },
        },
      }]
      : [],
  } as unknown as SceneNode
}

const serverRegistry = {
  'server-image': {
    sourceType: 'server' as const,
    serverAssetId: 'server-image',
    resolvedUrl: 'https://assets.example.test/server.png',
    assetType: 'image' as const,
  },
}

const serverCatalog = {
  images: [{
    id: 'server-image',
    name: 'server.png',
    type: 'image' as const,
    downloadUrl: 'https://assets.example.test/server.png',
    previewColor: '#ffffff',
    gleaned: false,
  }],
}

describe('derived asset reference repair', () => {
  it('repairs a stale metadata id from the resolved albedo texture', () => {
    const scene = createScene({
      nodes: [createSurfaceImageNode('sha256-stale', 'server-image')],
      assetCatalog: serverCatalog,
      assetRegistry: serverRegistry,
    })

    expect(scanDerivedAssetReferenceRepairs(scene)).toEqual({
      repairs: [{
        nodeId: 'surface-image',
        nodeName: 'Surface Image 01',
        field: 'userData.__surfaceImage.assetId',
        fromAssetId: 'sha256-stale',
        toAssetId: 'server-image',
      }],
      unresolved: [],
    })
  })

  it('does not repair when the current metadata id already resolves', () => {
    const scene = createScene({
      nodes: [createSurfaceImageNode('server-image', 'server-image')],
      assetCatalog: serverCatalog,
      assetRegistry: serverRegistry,
    })

    expect(scanDerivedAssetReferenceRepairs(scene)).toEqual({
      repairs: [],
      unresolved: [],
    })
  })

  it('reports unresolved references instead of guessing a replacement', () => {
    const scene = createScene({
      nodes: [createSurfaceImageNode('sha256-stale', 'missing-image')],
      assetCatalog: serverCatalog,
      assetRegistry: serverRegistry,
    })

    expect(scanDerivedAssetReferenceRepairs(scene)).toEqual({
      repairs: [],
      unresolved: [{
        nodeId: 'surface-image',
        nodeName: 'Surface Image 01',
        assetId: 'sha256-stale',
        reason: 'albedo-reference-unresolved',
      }],
    })
  })

  it('repairs stale instanced metadata from the node source asset', () => {
    const scene = createScene({
      nodes: [{
        id: 'instanced-node',
        name: 'Instanced chair',
        nodeType: 'Group',
        sourceAssetId: 'server-image',
        userData: {
          instanced: true,
          instancedAssetId: 'sha256-stale',
        },
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      } as unknown as SceneNode],
      assetCatalog: serverCatalog,
      assetRegistry: serverRegistry,
    })

    expect(scanDerivedAssetReferenceRepairs(scene)).toEqual({
      repairs: [{
        nodeId: 'instanced-node',
        nodeName: 'Instanced chair',
        field: 'userData.instancedAssetId',
        fromAssetId: 'sha256-stale',
        toAssetId: 'server-image',
      }],
      unresolved: [],
    })
  })
})
