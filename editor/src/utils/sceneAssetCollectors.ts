import type { SceneNode } from '@schema/core'
import { clampSceneNodeInstanceLayout, resolveInstanceLayoutTemplateAssetId } from '@schema/instanceLayout'
import {
  canNodeUseRuntimeModelInstancing,
  refreshRuntimeModelInstancingPolicy,
} from '@schema/runtimeModelInstancing'

const PREFAB_SOURCE_METADATA_KEY = '__prefabAssetId'
const ASSET_REFERENCE_SKIP_KEYS = new Set<string>([
  PREFAB_SOURCE_METADATA_KEY,
  '__surfaceImage',
  'instancedAssetId',
  'sourceMaterialAssetId',
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAssetReferenceKey(key: string | null | undefined): boolean {
  if (!key) {
    return false
  }
  const normalized = key.trim().toLowerCase()
  if (!normalized) {
    return false
  }
  return normalized.includes('assetid')
}

function normalizeAssetIdCandidate(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  let candidate = value.trim()
  if (!candidate) {
    return null
  }
  const assetProtocol = 'asset://'
  if (candidate.startsWith(assetProtocol)) {
    candidate = candidate.slice(assetProtocol.length)
  }
  if (!candidate) {
    return null
  }
  if (candidate.startsWith('embedded://')) {
    return null
  }
  if (/^(?:https?:|data:|blob:)/i.test(candidate)) {
    return null
  }
  if (candidate.length > 256) {
    return null
  }
  return candidate
}

function collectAssetIdCandidate(bucket: Set<string>, value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach((entry) => collectAssetIdCandidate(bucket, entry))
    return
  }
  const normalized = normalizeAssetIdCandidate(value)
  if (normalized) {
    bucket.add(normalized)
  }
}

function collectAssetIdsFromUnknown(value: unknown, bucket: Set<string>): void {
  if (!value) {
    return
  }
  if (Array.isArray(value)) {
    value.forEach((entry) => collectAssetIdsFromUnknown(entry, bucket))
    return
  }
  if (!isPlainObject(value)) {
    return
  }
  Object.entries(value).forEach(([key, entry]) => {
    if (ASSET_REFERENCE_SKIP_KEYS.has(key)) {
      return
    }
    if (isAssetReferenceKey(key)) {
      collectAssetIdCandidate(bucket, entry)
      return
    }
    collectAssetIdsFromUnknown(entry, bucket)
  })
}

export function collectRuntimeModelNodesByAssetId(
  nodes: SceneNode[] | null | undefined,
): Map<string, SceneNode[]> {
  const map = new Map<string, SceneNode[]>()
  if (!Array.isArray(nodes) || !nodes.length) {
    return map
  }
  refreshRuntimeModelInstancingPolicy(nodes)

  const ensureNodeAssetId = (assetId: string, node: SceneNode): void => {
    const normalized = assetId.trim()
    if (!normalized) {
      return
    }
    if (!map.has(normalized)) {
      map.set(normalized, [])
    }
    map.get(normalized)!.push(node)
  }

  const stack: SceneNode[] = [...nodes]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    if ((node.userData as Record<string, unknown> | undefined)?.proceduralLandscapeDem === true) {
      if (Array.isArray(node.children) && node.children.length) {
        stack.push(...node.children)
      }
      continue
    }

    const rawLayout = (node as { instanceLayout?: unknown }).instanceLayout
    const layout = rawLayout
      ? clampSceneNodeInstanceLayout(rawLayout)
      : { mode: 'single' as const, templateAssetId: null }

    if (canNodeUseRuntimeModelInstancing(node)) {
      const runtimeAssetId = resolveInstanceLayoutTemplateAssetId(layout, node.sourceAssetId ?? null)
      if (runtimeAssetId) {
        ensureNodeAssetId(runtimeAssetId, node)
      }
    } else if (typeof node.sourceAssetId === 'string' && node.sourceAssetId.trim().length > 0) {
      ensureNodeAssetId(node.sourceAssetId, node)
    }

    if (Array.isArray(node.children) && node.children.length) {
      stack.push(...node.children)
    }
  }

  return map
}

export function collectSceneNodeDependencyAssetIds(
  nodes: SceneNode[] | null | undefined,
): Set<string> {
  const bucket = new Set<string>()
  if (!Array.isArray(nodes) || !nodes.length) {
    return bucket
  }
  const stack: SceneNode[] = [...nodes]

  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    const isDemTerrainNode = (node.userData as Record<string, unknown> | undefined)?.proceduralLandscapeDem === true
    if (isDemTerrainNode) {
      // The DEM ZIP never becomes a runtime model; proceduralLandscape loads
      // the compact runtime grid from its own URL instead.
      if (Array.isArray(node.children) && node.children.length) {
        stack.push(...node.children)
      }
      continue
    }

    collectAssetIdCandidate(bucket, node.sourceAssetId)
    collectAssetIdCandidate(bucket, node.importMetadata?.assetId)

    const rawLayout = (node as { instanceLayout?: unknown }).instanceLayout
    if (rawLayout) {
      const layout = clampSceneNodeInstanceLayout(rawLayout)
      const templateAssetId = resolveInstanceLayoutTemplateAssetId(layout, node.sourceAssetId)
      collectAssetIdCandidate(bucket, templateAssetId)
    }

    if (Array.isArray(node.materials) && node.materials.length) {
      node.materials.forEach((material) => {
        collectAssetIdsFromUnknown(material, bucket)
      })
    }

    if (node.components) {
      Object.values(node.components).forEach((component) => {
        if (component?.props) {
          collectAssetIdsFromUnknown(component.props, bucket)
        }
      })
    }

    if (node.dynamicMesh) {
      collectAssetIdsFromUnknown(node.dynamicMesh as unknown, bucket)
    }

    if (node.userData) {
      collectAssetIdsFromUnknown(node.userData, bucket)
    }

    if (Array.isArray(node.children) && node.children.length) {
      stack.push(...node.children)
    }
  }

  return bucket
}
