import type { SceneAssetRegistryEntry, SceneNode } from '@schema/core'
import type { StoredSceneDocument } from '@/types/stored-scene-document'
import {
  extractSurfaceImageMetadataFromUserData,
} from '@/utils/surfaceImageDecal'
import { inspectSceneAssetResolution } from '@/utils/sceneAssetDiagnostics'

export type DerivedAssetReferenceField =
  | 'userData.__surfaceImage.assetId'
  | 'userData.instancedAssetId'

export interface DerivedAssetReferenceRepair {
  nodeId: string
  nodeName: string | null
  field: DerivedAssetReferenceField
  fromAssetId: string
  toAssetId: string
}

export interface UnresolvedDerivedAssetReference {
  nodeId: string
  nodeName: string | null
  assetId: string
  reason:
    | 'missing-albedo-reference'
    | 'albedo-reference-unresolved'
    | 'source-asset-reference-unresolved'
    | 'legacy-reference-still-required'
}

export interface DerivedAssetReferenceRepairScan {
  repairs: DerivedAssetReferenceRepair[]
  unresolved: UnresolvedDerivedAssetReference[]
}

function collectNodes(nodes: SceneNode[]): SceneNode[] {
  const output: SceneNode[] = []
  const visit = (list: SceneNode[]) => {
    list.forEach((node) => {
      output.push(node)
      if (node.children?.length) {
        visit(node.children)
      }
    })
  }
  visit(nodes)
  return output
}

export function scanDerivedAssetReferenceRepairs(
  scene: StoredSceneDocument,
  options: {
    nodeIds?: Iterable<string> | null
    assetRegistry?: Record<string, SceneAssetRegistryEntry>
  } = {},
): DerivedAssetReferenceRepairScan {
  const requestedNodeIds = new Set(
    Array.from(options.nodeIds ?? [])
      .map((nodeId) => typeof nodeId === 'string' ? nodeId.trim() : '')
      .filter(Boolean),
  )
  const assetRegistry = options.assetRegistry ?? scene.assetRegistry ?? {}
  const repairs: DerivedAssetReferenceRepair[] = []
  const unresolved: UnresolvedDerivedAssetReference[] = []
  const resolutionCache = new Map<string, ReturnType<typeof inspectSceneAssetResolution>>()
  const inspect = (assetId: string) => {
    const normalizedAssetId = assetId.trim()
    const cached = resolutionCache.get(normalizedAssetId)
    if (cached) {
      return cached
    }
    const resolution = inspectSceneAssetResolution(
      scene,
      normalizedAssetId,
      assetRegistry,
      { includeReferences: false },
    )
    resolutionCache.set(normalizedAssetId, resolution)
    return resolution
  }

  collectNodes(scene.nodes ?? []).forEach((node) => {
    if (requestedNodeIds.size && !requestedNodeIds.has(node.id)) {
      return
    }
    const surfaceImage = extractSurfaceImageMetadataFromUserData(node.userData)
    if (surfaceImage) {
      const currentResolution = inspect(surfaceImage.assetId)
      if (!currentResolution.runtimeValid) {
        const albedoAssetId = node.materials?.[0]?.textures?.albedo?.assetId?.trim() ?? ''
        if (!albedoAssetId) {
          unresolved.push({
            nodeId: node.id,
            nodeName: node.name ?? null,
            assetId: surfaceImage.assetId,
            reason: 'missing-albedo-reference',
          })
        } else {
          const albedoResolution = inspect(albedoAssetId)
          const nextAssetId = albedoResolution.canonicalAssetId.trim()
          if (
            !albedoResolution.runtimeValid
            || !albedoResolution.catalogAsset
            || !nextAssetId
            || nextAssetId === surfaceImage.assetId
          ) {
            unresolved.push({
              nodeId: node.id,
              nodeName: node.name ?? null,
              assetId: surfaceImage.assetId,
              reason: 'albedo-reference-unresolved',
            })
          } else {
            repairs.push({
              nodeId: node.id,
              nodeName: node.name ?? null,
              field: 'userData.__surfaceImage.assetId',
              fromAssetId: surfaceImage.assetId,
              toAssetId: nextAssetId,
            })
          }
        }
      }
    }

    const instancedAssetId = typeof node.userData?.instancedAssetId === 'string'
      ? node.userData.instancedAssetId.trim()
      : ''
    if (
      instancedAssetId
      && !inspect(instancedAssetId).runtimeValid
    ) {
      const sourceAssetId = node.sourceAssetId?.trim() ?? ''
      if (!sourceAssetId) {
        unresolved.push({
          nodeId: node.id,
          nodeName: node.name ?? null,
          assetId: instancedAssetId,
          reason: 'source-asset-reference-unresolved',
        })
        return
      }
      const sourceResolution = inspect(sourceAssetId)
      const nextAssetId = sourceResolution.canonicalAssetId.trim()
      if (
        !sourceResolution.runtimeValid
        || !sourceResolution.catalogAsset
        || !nextAssetId
        || nextAssetId === instancedAssetId
      ) {
        unresolved.push({
          nodeId: node.id,
          nodeName: node.name ?? null,
          assetId: instancedAssetId,
          reason: 'source-asset-reference-unresolved',
        })
        return
      }
      repairs.push({
        nodeId: node.id,
        nodeName: node.name ?? null,
        field: 'userData.instancedAssetId',
        fromAssetId: instancedAssetId,
        toAssetId: nextAssetId,
      })
    }
  })

  return { repairs, unresolved }
}
