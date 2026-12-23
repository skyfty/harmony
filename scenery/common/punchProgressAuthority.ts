export type PunchProgressHydrationOptions = {
  /**
   * Server-progress prop supplied by the host. An empty array is still an
   * authoritative snapshot and must not be replaced by browser history.
   * Undefined means the host has no server progress source (editor preview).
   */
  serverNodeIds?: readonly string[] | null
  browserStoredNodeIds?: readonly string[] | null
}

function normalizeNodeIds(nodeIds: readonly string[] | null | undefined): string[] {
  const normalized = new Set<string>()
  nodeIds?.forEach((nodeId) => {
    if (typeof nodeId !== 'string') {
      return
    }
    const trimmed = nodeId.trim()
    if (trimmed) {
      normalized.add(trimmed)
    }
  })
  return Array.from(normalized)
}

export function hasServerAuthoritativePunchProgress(
  serverNodeIds: readonly string[] | null | undefined,
): boolean {
  return Array.isArray(serverNodeIds)
}

export function resolveHydratedPunchedNodeIds(options: PunchProgressHydrationOptions): string[] {
  if (hasServerAuthoritativePunchProgress(options.serverNodeIds)) {
    return normalizeNodeIds(options.serverNodeIds)
  }
  return normalizeNodeIds([
    ...(options.serverNodeIds ?? []),
    ...(options.browserStoredNodeIds ?? []),
  ])
}
