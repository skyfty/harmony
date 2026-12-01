export type PurposeControlEntryLike<TButton extends { id: string }> = {
  nodeId: string
  buttons: TButton[]
}

/**
 * Removes one triggered action from purpose controls. The whole entry is
 * removed when its final button is consumed.
 */
export function removePurposeControlButton<
  TButton extends { id: string },
  TEntry extends PurposeControlEntryLike<TButton>,
>(
  entries: readonly TEntry[],
  nodeId: string,
  buttonId: string,
): TEntry[] {
  const normalizedNodeId = nodeId.trim()
  const normalizedButtonId = buttonId.trim()
  if (!normalizedNodeId || !normalizedButtonId) {
    return [...entries]
  }
  const nextEntries: TEntry[] = []
  entries.forEach((entry) => {
    if (entry.nodeId !== normalizedNodeId) {
      nextEntries.push(entry)
      return
    }
    const buttons = entry.buttons.filter((button) => button.id !== normalizedButtonId)
    if (buttons.length) {
      nextEntries.push({ ...entry, buttons })
    }
  })
  return nextEntries
}
