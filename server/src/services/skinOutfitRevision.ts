let revision = 0

export function getSkinOutfitRevision(): number {
  return revision
}

/**
 * Invalidates in-process runtime outfit snapshots. Call after any write that can
 * change the effective outfit: character, ownership, saved choice, skin or default.
 */
export function invalidateSkinOutfits(): void {
  revision += 1
}
