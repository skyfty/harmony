import type { SceneAssetRegistryEntry } from '@schema/core'

export type AssetCatalogContentHashEntry = {
  id: string
  contentHash?: string | null
}

export type AssetCatalogWithContentHashes = Record<
  string,
  readonly AssetCatalogContentHashEntry[] | null | undefined
>

function normalizeOptionalAssetId(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  return raw.length ? raw : null
}

function parsePackageOriginalAssetId(zipPath: string | null | undefined): string | null {
  const normalizedZipPath = normalizeOptionalAssetId(zipPath)
  if (!normalizedZipPath) {
    return null
  }
  const separator = normalizedZipPath.indexOf('::')
  if (separator <= 0 || separator >= normalizedZipPath.length - 2) {
    return null
  }
  return normalizeOptionalAssetId(normalizedZipPath.slice(separator + 2))
}

export function buildAssetRegistryAliasMap(
  assetRegistry: Record<string, SceneAssetRegistryEntry> | Record<string, unknown> | null | undefined,
): Map<string, string> {
  const aliases = new Map<string, string>()
  if (!assetRegistry || typeof assetRegistry !== 'object') {
    return aliases
  }

  const entries: Array<[string, Record<string, unknown>]> = []
  Object.entries(assetRegistry).forEach(([registryKey, rawEntry]) => {
    const normalizedRegistryKey = normalizeOptionalAssetId(registryKey)
    if (!normalizedRegistryKey || !rawEntry || typeof rawEntry !== 'object') {
      return
    }
    // Canonical registry keys always win over derived aliases, regardless of
    // object insertion order.
    aliases.set(normalizedRegistryKey, normalizedRegistryKey)
    entries.push([normalizedRegistryKey, rawEntry as Record<string, unknown>])
  })

  const addAlias = (alias: string | null, canonicalAssetId: string): void => {
    if (alias && !aliases.has(alias)) {
      aliases.set(alias, canonicalAssetId)
    }
  }

  entries.forEach(([normalizedRegistryKey, entry]) => {
    const serverAssetId = normalizeOptionalAssetId(entry.sourceType === 'server' ? entry.serverAssetId : null)
    addAlias(serverAssetId, normalizedRegistryKey)

    const originalPackageAssetId = parsePackageOriginalAssetId(
      entry.sourceType === 'package' ? normalizeOptionalAssetId(entry.zipPath) : null,
    )
    addAlias(originalPackageAssetId, normalizedRegistryKey)

    // Imported and generated references may use the content hash while the
    // catalog and server API use a separate logical asset id.
    addAlias(normalizeOptionalAssetId(entry.contentHash), normalizedRegistryKey)
  })

  return aliases
}

export function withCatalogContentHashes(
  assetRegistry: Record<string, SceneAssetRegistryEntry> | null | undefined,
  assetCatalog: AssetCatalogWithContentHashes | null | undefined,
): Record<string, SceneAssetRegistryEntry> {
  const registry: Record<string, SceneAssetRegistryEntry> = { ...(assetRegistry ?? {}) }
  if (!assetCatalog || typeof assetCatalog !== 'object') {
    return registry
  }
  Object.values(assetCatalog).forEach((assets) => {
    if (!Array.isArray(assets)) {
      return
    }
    assets.forEach((asset) => {
      const assetId = normalizeOptionalAssetId(asset?.id)
      const contentHash = normalizeOptionalAssetId(asset?.contentHash)
      const entry = assetId ? registry[assetId] : undefined
      if (!assetId || !contentHash || !entry || entry.contentHash) {
        return
      }
      registry[assetId] = {
        ...entry,
        contentHash,
      }
    })
  })
  return registry
}

export function normalizeAssetIdWithRegistry(
  assetId: unknown,
  assetRegistry: Record<string, SceneAssetRegistryEntry> | Record<string, unknown> | null | undefined,
): string | null {
  const normalizedAssetId = normalizeOptionalAssetId(assetId)
  if (!normalizedAssetId) {
    return null
  }
  const aliases = buildAssetRegistryAliasMap(assetRegistry)
  return aliases.get(normalizedAssetId) ?? normalizedAssetId
}

export function normalizeAssetIdsWithRegistry(
  assetIds: Iterable<unknown>,
  assetRegistry: Record<string, SceneAssetRegistryEntry> | Record<string, unknown> | null | undefined,
): string[] {
  const aliases = buildAssetRegistryAliasMap(assetRegistry)
  return Array.from(
    new Set(
      Array.from(assetIds)
        .map((assetId) => {
          const normalizedAssetId = normalizeOptionalAssetId(assetId)
          if (!normalizedAssetId) {
            return null
          }
          return aliases.get(normalizedAssetId) ?? normalizedAssetId
        })
        .filter((assetId): assetId is string => Boolean(assetId)),
    ),
  )
}

export function normalizeMaterialLikeTextureAssetIds<T>(
  value: T,
  assetRegistry: Record<string, SceneAssetRegistryEntry> | Record<string, unknown> | null | undefined,
): T {
  if (!value || typeof value !== 'object') {
    return value
  }

  const record = value as Record<string, unknown>
  const texturesRaw = record.textures
  if (!texturesRaw || typeof texturesRaw !== 'object') {
    return value
  }

  const aliases = buildAssetRegistryAliasMap(assetRegistry)
  let changed = false
  const nextTextures: Record<string, unknown> = { ...(texturesRaw as Record<string, unknown>) }

  Object.entries(texturesRaw as Record<string, unknown>).forEach(([slot, textureRef]) => {
    if (!textureRef || typeof textureRef !== 'object') {
      return
    }
    const refRecord = textureRef as Record<string, unknown>
    const normalizedAssetId = normalizeOptionalAssetId(refRecord.assetId)
    if (!normalizedAssetId) {
      return
    }
    const canonicalAssetId = aliases.get(normalizedAssetId) ?? normalizedAssetId
    if (canonicalAssetId === normalizedAssetId) {
      return
    }
    nextTextures[slot] = {
      ...refRecord,
      assetId: canonicalAssetId,
    }
    changed = true
  })

  if (!changed) {
    return value
  }

  return {
    ...record,
    textures: nextTextures,
  } as T
}
