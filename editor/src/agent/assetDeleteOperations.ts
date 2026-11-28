import {
  HARMONY_AGENT_MAX_ASSET_IMPORT_FILES,
  type HarmonyAssetDeleteRequest,
  type HarmonyAssetDeleteResult,
} from '@schema/editorAgentProtocol'
import { queryScene } from '@/agent/query'
import { AgentBridgeError } from '@/agent/errors'
import type { useSceneStore } from '@/stores/sceneStore'

type SceneStore = ReturnType<typeof useSceneStore>

function normalizeAssetIds(assetIds: HarmonyAssetDeleteRequest['assetIds']): string[] {
  if (!Array.isArray(assetIds) || assetIds.length === 0) {
    throw new AgentBridgeError('VALIDATION_FAILED', 'assetIds must contain at least one asset id')
  }
  if (assetIds.length > HARMONY_AGENT_MAX_ASSET_IMPORT_FILES) {
    throw new AgentBridgeError(
      'VALIDATION_FAILED',
      `At most ${HARMONY_AGENT_MAX_ASSET_IMPORT_FILES} assets may be deleted at once`,
    )
  }
  const normalized = Array.from(new Set(
    assetIds.map((assetId) => typeof assetId === 'string' ? assetId.trim() : ''),
  ))
  if (normalized.some((assetId) => !assetId)) {
    throw new AgentBridgeError('VALIDATION_FAILED', 'assetIds must only contain non-empty strings')
  }
  return normalized
}

export async function deleteAssetsFromAgent(
  store: SceneStore,
  request: HarmonyAssetDeleteRequest,
): Promise<HarmonyAssetDeleteResult> {
  if (!store.isSceneReady || !store.currentSceneId) {
    throw new AgentBridgeError('SCENE_NOT_READY', 'The editor scene is not ready')
  }
  if (
    typeof request.expectedRevision === 'number'
    && request.expectedRevision !== store.sceneRevision
  ) {
    throw new AgentBridgeError(
      'STALE_REVISION',
      `Expected scene revision ${request.expectedRevision}, current revision is ${store.sceneRevision}`,
      { expectedRevision: request.expectedRevision, currentRevision: store.sceneRevision },
    )
  }

  const assetIds = normalizeAssetIds(request.assetIds)
  const catalogAssets = store.collectCatalogAssetMap()
  const missingAssetIds = assetIds.filter((assetId) => !catalogAssets.has(assetId))
  if (missingAssetIds.length) {
    throw new AgentBridgeError(
      'VALIDATION_FAILED',
      'One or more assets are not present in the current scene catalog',
      { missingAssetIds },
    )
  }
  const internalAssetIds = assetIds.filter((assetId) => catalogAssets.get(assetId)?.internal === true)
  if (internalAssetIds.length) {
    throw new AgentBridgeError(
      'VALIDATION_FAILED',
      'Internal scene assets cannot be deleted through the Agent bridge',
      { internalAssetIds },
    )
  }

  const referencePathsByAssetId: Record<string, string[]> = {}
  for (const assetId of assetIds) {
    const resolution = queryScene(store, {
      assetId,
      includeComponents: false,
      includeMaterials: false,
      includeGeometry: false,
      limit: 100,
    })
    const asset = resolution.assets?.find((entry) =>
      entry.requestedAssetId === assetId || entry.canonicalAssetId === assetId,
    )
    const referencePaths = new Set(asset?.referencePaths ?? [])
    resolution.nodes.forEach((node) => {
      if (node.sourceAssetId === assetId) {
        referencePaths.add(`nodes.${node.name}(${node.id})`)
      }
    })
    if (referencePaths.size) {
      referencePathsByAssetId[assetId] = [...referencePaths]
    }
  }
  if (Object.keys(referencePathsByAssetId).length) {
    throw new AgentBridgeError(
      'ASSET_IN_USE',
      'Assets must be unreferenced before they can be deleted',
      { referencePathsByAssetId },
    )
  }

  const beforeRevision = store.sceneRevision
  const beforeSnapshot = store.snapshotAssetCatalog()
  const deletedAssetIds = await store.deleteProjectAssets(assetIds, {
    autoSave: false,
    retainCache: true,
    captureAssetCatalogHistory: true,
  })
  if (deletedAssetIds.length !== assetIds.length) {
    store.restoreAssetCatalogSnapshot(beforeSnapshot)
    throw new AgentBridgeError(
      'TRANSACTION_FAILED',
      'The asset catalog changed while deleting assets',
      { beforeRevision, requestedAssetIds: assetIds, deletedAssetIds },
    )
  }

  return {
    beforeRevision,
    afterRevision: store.sceneRevision,
    deletedAssetIds,
    retainedCacheAssetIds: deletedAssetIds,
    saved: false,
  }
}
