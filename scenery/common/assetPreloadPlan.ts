export type EntryLargeAssetBudget = {
  maxEntries: number
  maxBytes: number
}

type PreloadSceneNodeLike = {
  id?: string
  sourceAssetId?: string | null
  position?: { x?: number; z?: number } | null
  children?: PreloadSceneNodeLike[] | null
  components?: Record<string, { props?: Record<string, unknown> | null } | undefined>
}

export function resolveEntryLargeAssetBudget(isWeChatMiniProgram: boolean): EntryLargeAssetBudget {
  return isWeChatMiniProgram
    ? { maxEntries: 8, maxBytes: 24 * 1024 * 1024 }
    : { maxEntries: 16, maxBytes: 64 * 1024 * 1024 }
}

/**
 * Put model assets referenced nearest to the initial controlled character (or
 * the origin when the scene has no player marker) first. This is an approximate
 * document-space ranking, intentionally cheap enough for the loading path.
 */
export function prioritizeEntryLargeAssetIds(
  assetIds: readonly string[],
  nodes: readonly PreloadSceneNodeLike[] | null | undefined,
): string[] {
  const requested = new Set(assetIds.map((assetId) => assetId.trim()).filter(Boolean))
  if (!requested.size || !Array.isArray(nodes) || !nodes.length) {
    return Array.from(requested)
  }

  const positionsByNodeId = new Map<string, { x: number; z: number }>()
  const distanceByAssetId = new Map<string, number>()
  let characterNodeId: string | null = null
  let steerTargetNodeId: string | null = null

  const visit = (node: PreloadSceneNodeLike, parentX: number, parentZ: number): void => {
    const x = parentX + (Number.isFinite(node.position?.x) ? node.position!.x! : 0)
    const z = parentZ + (Number.isFinite(node.position?.z) ? node.position!.z! : 0)
    if (typeof node.id === 'string' && node.id) {
      positionsByNodeId.set(node.id, { x, z })
    }
    if (!characterNodeId && node.components?.characterController) {
      characterNodeId = typeof node.id === 'string' ? node.id : null
    }
    const steerTarget = node.components?.steer?.props?.targetNodeId
    if (!steerTargetNodeId && typeof steerTarget === 'string' && steerTarget.trim()) {
      steerTargetNodeId = steerTarget.trim()
    }
    const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : ''
    if (assetId && requested.has(assetId)) {
      distanceByAssetId.set(assetId, x * x + z * z)
    }
    node.children?.forEach((child) => visit(child, x, z))
  }
  nodes.forEach((node) => visit(node, 0, 0))

  const focus = positionsByNodeId.get(characterNodeId ?? '')
    ?? positionsByNodeId.get(steerTargetNodeId ?? '')
    ?? { x: 0, z: 0 }
  if (focus.x !== 0 || focus.z !== 0) {
    distanceByAssetId.clear()
    const visitDistance = (
      node: PreloadSceneNodeLike,
      parentX: number,
      parentZ: number,
    ): void => {
      const x = parentX + (Number.isFinite(node.position?.x) ? node.position!.x! : 0)
      const z = parentZ + (Number.isFinite(node.position?.z) ? node.position!.z! : 0)
      const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : ''
      if (assetId && requested.has(assetId)) {
        const dx = x - focus.x
        const dz = z - focus.z
        distanceByAssetId.set(assetId, Math.min(distanceByAssetId.get(assetId) ?? Infinity, dx * dx + dz * dz))
      }
      node.children?.forEach((child) => visitDistance(child, x, z))
    }
    nodes.forEach((node) => visitDistance(node, 0, 0))
  }

  const originalOrder = new Map<string, number>()
  assetIds.forEach((assetId, index) => {
    const normalized = assetId.trim()
    if (normalized && !originalOrder.has(normalized)) {
      originalOrder.set(normalized, index)
    }
  })
  return Array.from(requested).sort((left, right) => {
    const distanceDelta = (distanceByAssetId.get(left) ?? Infinity)
      - (distanceByAssetId.get(right) ?? Infinity)
    return distanceDelta || (originalOrder.get(left) ?? 0) - (originalOrder.get(right) ?? 0)
  })
}

export function selectEntryLargeAssetIds(options: {
  assetIds: readonly string[]
  excludedAssetIds?: Iterable<string>
  bytesByAssetId?: ReadonlyMap<string, number>
  budget: EntryLargeAssetBudget
}): string[] {
  const excluded = new Set(options.excludedAssetIds ?? [])
  const selected: string[] = []
  const seen = new Set<string>()
  let selectedBytes = 0

  for (const rawAssetId of options.assetIds) {
    const assetId = typeof rawAssetId === 'string' ? rawAssetId.trim() : ''
    if (!assetId || excluded.has(assetId) || seen.has(assetId)) {
      continue
    }
    if (selected.length >= options.budget.maxEntries) {
      break
    }
    const bytes = Math.max(0, options.bytesByAssetId?.get(assetId) ?? 0)
    if (bytes > 0 && selectedBytes + bytes > options.budget.maxBytes) {
      continue
    }
    selected.push(assetId)
    selectedBytes += bytes
    seen.add(assetId)
  }

  return selected
}
