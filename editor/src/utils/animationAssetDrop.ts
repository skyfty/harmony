import type { ProjectAsset } from '@/types/project-asset'

export function parseAnimationAssetDragId(
  rawPayload: string | null | undefined,
  fallbackAssetId?: string | null,
): string | null {
  const raw = rawPayload?.trim() ?? ''
  if (raw) {
    try {
      const payload = JSON.parse(raw) as { assetId?: unknown }
      if (typeof payload.assetId === 'string' && payload.assetId.trim()) {
        return payload.assetId.trim()
      }
    } catch {
      // AssetsPanel also exposes the active id through sceneStore while dragging.
    }
  }
  const fallback = fallbackAssetId?.trim() ?? ''
  return fallback || null
}

export function isAnimationAssetDropAsset(
  asset: ProjectAsset | null | undefined,
): asset is ProjectAsset {
  return asset?.type === 'model' || asset?.type === 'mesh'
}

export function appendAnimationAssetId(
  currentAssetIds: readonly string[] | null | undefined,
  assetId: string,
): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  const append = (candidate: unknown) => {
    if (typeof candidate !== 'string') {
      return
    }
    const normalized = candidate.trim()
    if (!normalized || seen.has(normalized)) {
      return
    }
    seen.add(normalized)
    result.push(normalized)
  }
  ;(currentAssetIds ?? []).forEach(append)
  append(assetId)
  return result
}
