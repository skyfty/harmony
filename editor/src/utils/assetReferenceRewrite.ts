const ASSET_REFERENCE_SKIP_KEYS = new Set<string>(['__prefabAssetId'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAssetReferenceKey(key: string): boolean {
  const normalized = key.trim().toLowerCase()
  return normalized.endsWith('assetid') || normalized.endsWith('assetids')
}

function rewriteAssetReferenceValue(
  value: unknown,
  previousId: string,
  nextId: string,
  visited: WeakSet<object>,
): boolean {
  if (Array.isArray(value)) {
    if (visited.has(value)) {
      return false
    }
    visited.add(value)
    let changed = false
    value.forEach((entry, index) => {
      if (entry === previousId) {
        value[index] = nextId
        changed = true
      } else {
        changed = rewriteAssetReferenceValue(entry, previousId, nextId, visited) || changed
      }
    })
    return changed
  }

  if (!isPlainObject(value) || visited.has(value)) {
    return false
  }
  visited.add(value)

  let changed = false
  Object.entries(value).forEach(([key, entry]) => {
    if (ASSET_REFERENCE_SKIP_KEYS.has(key)) {
      return
    }
    if (isAssetReferenceKey(key)) {
      if (entry === previousId) {
        value[key] = nextId
        changed = true
        return
      }
      changed = rewriteAssetReferenceValue(entry, previousId, nextId, visited) || changed
      return
    }
    changed = rewriteAssetReferenceValue(entry, previousId, nextId, visited) || changed
  })
  return changed
}

/**
 * Rewrites matching asset references in a serializable scene-data subtree.
 *
 * Only values under asset-id-like keys are changed, and only when they exactly
 * match `previousId`. This includes derived bookkeeping such as
 * `__surfaceImage.assetId` while leaving identifiers such as `__prefabAssetId`
 * untouched.
 */
export function rewriteAssetReferenceIds(
  value: unknown,
  previousId: string,
  nextId: string,
): boolean {
  const normalizedPreviousId = typeof previousId === 'string' ? previousId.trim() : ''
  const normalizedNextId = typeof nextId === 'string' ? nextId.trim() : ''
  if (!normalizedPreviousId || !normalizedNextId || normalizedPreviousId === normalizedNextId) {
    return false
  }
  return rewriteAssetReferenceValue(value, normalizedPreviousId, normalizedNextId, new WeakSet())
}
