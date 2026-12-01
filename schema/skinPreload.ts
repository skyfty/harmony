import type { ExternalSkin, SceneNode } from './core'

const SKIN_SLOT_KEYS = [
  'hatAssetId',
  'glassesAssetId',
  'hairAssetId',
  'topAssetId',
  'pantsAssetId',
  'shoesAssetId',
] as const

function normalizeAssetId(value: unknown): string | null {
  const normalized = typeof value === 'string' ? value.trim() : ''
  return normalized.length ? normalized : null
}

function shouldIncludeNode(node: SceneNode): boolean {
  return node.visible !== false && node.editorFlags?.editorOnly !== true
}

/**
 * Collect default skin assets from enabled skin components. This helper is
 * intentionally independent from the Three.js skin runtime so exporters can
 * build the preload manifest without loading runtime geometry.
 */
export function collectSceneSkinPreloadAssetIds(
  nodes: readonly SceneNode[] | null | undefined,
): string[] {
  const result = new Set<string>()
  const stack: SceneNode[] = Array.isArray(nodes) ? [...nodes] : []
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    if (shouldIncludeNode(node)) {
      const component = node.components?.skinComponent as
        | { enabled?: boolean; props?: Record<string, unknown> | null }
        | undefined
      if (component?.enabled !== false && component?.props) {
        SKIN_SLOT_KEYS.forEach((slotKey) => {
          const assetId = normalizeAssetId(component.props?.[slotKey])
          if (assetId) {
            result.add(assetId)
          }
        })
      }
    }
    if (Array.isArray(node.children) && node.children.length) {
      stack.push(...node.children)
    }
  }
  return Array.from(result)
}

/**
 * Resolve the effective runtime skin selection with the same first-selection
 * wins ordering used by SceneryViewer.
 */
export function collectExternalSkinAssetIds(
  skins: readonly ExternalSkin[] | null | undefined,
): string[] {
  const result = new Set<string>()
  const sorted = Array.isArray(skins)
    ? [...skins].sort((left, right) => (left?.sortOrder ?? 0) - (right?.sortOrder ?? 0))
    : []
  const claimedSlots = new Set<string>()
  sorted.forEach((skin) => {
    const slotKey = typeof skin?.slotKey === 'string' ? skin.slotKey.trim() : ''
    const assetId = normalizeAssetId(skin?.prefabUrl)
    if (!slotKey || !assetId || claimedSlots.has(slotKey)) {
      return
    }
    claimedSlots.add(slotKey)
    result.add(assetId)
  })
  return Array.from(result)
}

export function mergeSkinPreloadAssetIds(
  ...groups: Array<readonly string[] | null | undefined>
): string[] {
  const result = new Set<string>()
  groups.forEach((group) => {
    if (!Array.isArray(group)) {
      return
    }
    group.forEach((value) => {
      const assetId = normalizeAssetId(value)
      if (assetId) {
        result.add(assetId)
      }
    })
  })
  return Array.from(result)
}
