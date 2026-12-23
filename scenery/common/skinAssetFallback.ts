export const SKIN_ASSET_FALLBACK_SLOTS = [
  'hatAssetId',
  'glassesAssetId',
  'hairAssetId',
  'topAssetId',
  'pantsAssetId',
  'shoesAssetId',
] as const

export type SkinAssetFallbackSlot = typeof SKIN_ASSET_FALLBACK_SLOTS[number]

export type SkinAssetSlotValues = Partial<Record<SkinAssetFallbackSlot, string | null | undefined>>

function normalizeAssetId(value: unknown): string | null {
  const normalized = typeof value === 'string' ? value.trim() : ''
  return normalized || null
}

/**
 * Build the appearance that can actually be rendered for one character.
 *
 * Authored slots remain the fallback. A user override only participates after
 * its asset has loaded, and a failed authored asset is omitted instead of
 * keeping the whole scene in initialization forever.
 */
export function resolveSkinAssetFallback<T extends SkinAssetSlotValues>(
  authored: T | null | undefined,
  acceptedOverrides: SkinAssetSlotValues | null | undefined,
  failedAssetIds: Iterable<string>,
): T {
  const failed = new Set(
    Array.from(failedAssetIds, (assetId) => normalizeAssetId(assetId)).filter((assetId): assetId is string => Boolean(assetId)),
  )
  const result: SkinAssetSlotValues = { ...(authored ?? {}) }
  SKIN_ASSET_FALLBACK_SLOTS.forEach((slotKey) => {
    const authoredAssetId = normalizeAssetId(authored?.[slotKey])
    if (authoredAssetId && failed.has(authoredAssetId)) {
      result[slotKey] = null
    }
    const overrideAssetId = normalizeAssetId(acceptedOverrides?.[slotKey])
    if (overrideAssetId && !failed.has(overrideAssetId)) {
      result[slotKey] = overrideAssetId
    }
  })
  return result as T
}
