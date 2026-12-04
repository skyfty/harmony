export const CHECKIN_HEART_MAX_COLUMNS = 6

export type CheckinHeartItem = {
  nodeId: string
  checked: boolean
}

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
