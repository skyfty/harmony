export const CHECKIN_HEART_MAX_COLUMNS = 6

export type CheckinHeartItem = {
  nodeId: string
  checked: boolean
}

export type ScenicSpotHeartItem = CheckinHeartItem

function normalizeNodeIds(nodeIds: Iterable<string> | null | undefined): string[] {
  const normalized = new Set<string>()
  if (!nodeIds) {
    return []
  }
  for (const nodeId of nodeIds) {
    if (typeof nodeId !== 'string') {
      continue
    }
    const trimmed = nodeId.trim()
    if (trimmed) {
      normalized.add(trimmed)
    }
  }
  return Array.from(normalized)
}

export function resolveCheckinHeartItems(
  punchNodeIds: Iterable<string> | null | undefined,
  punchedNodeIds: Iterable<string> | null | undefined,
): CheckinHeartItem[] {
  const completed = new Set(normalizeNodeIds(punchedNodeIds))
  return normalizeNodeIds(punchNodeIds).map((nodeId) => ({
    nodeId,
    checked: completed.has(nodeId),
  }))
}

export function resolveScenicSpotHeartItems(
  spots: ReadonlyArray<{ punchNodeId: string }> | null | undefined,
  punchedNodeIds: Iterable<string> | null | undefined,
): ScenicSpotHeartItem[] {
  const completed = new Set(normalizeNodeIds(punchedNodeIds))
  const seen = new Set<string>()
  const items: ScenicSpotHeartItem[] = []
  for (const spot of spots ?? []) {
    const nodeId = typeof spot?.punchNodeId === 'string' ? spot.punchNodeId.trim() : ''
    if (!nodeId || seen.has(nodeId)) {
      continue
    }
    seen.add(nodeId)
    items.push({ nodeId, checked: completed.has(nodeId) })
  }
  return items
}

/**
 * Local reward previews must only complete from punches performed in the
 * current page session. Persisted or preloaded progress may light hearts, but
 * cannot stand in for actions the user did not perform during this preview.
 */
export function shouldTriggerSimulatedAllCheckinsReward(
  allPunchNodeIds: Iterable<string> | null | undefined,
  punchedNodeIds: Iterable<string> | null | undefined,
  sessionPunchedNodeIds: Iterable<string> | null | undefined,
): boolean {
  const allIds = normalizeNodeIds(allPunchNodeIds)
  if (!allIds.length) {
    return false
  }
  const punched = new Set(normalizeNodeIds(punchedNodeIds))
  const sessionPunched = new Set(normalizeNodeIds(sessionPunchedNodeIds))
  return allIds.every((nodeId) => punched.has(nodeId) && sessionPunched.has(nodeId))
}

export function resolveCheckinHeartRowCount(
  total: number,
  maxColumns = CHECKIN_HEART_MAX_COLUMNS,
): number {
  const normalizedTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0
  const normalizedMaxColumns = Number.isFinite(maxColumns)
    ? Math.max(1, Math.floor(maxColumns))
    : CHECKIN_HEART_MAX_COLUMNS
  return normalizedTotal
    ? Math.ceil(normalizedTotal / normalizedMaxColumns)
    : 0
}
