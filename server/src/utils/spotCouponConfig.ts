export type SpotCouponCatalogEvent = {
  eventId: string
  kind: 'all-checkins' | 'script'
  displayName: string
  sceneId: string
  sceneName: string
  nodeId: string
  nodeName: string
  active: boolean
}

type StoredSpotCouponEvent = {
  eventId: string
  couponIds: ReadonlyArray<string | { toString(): string }>
  activeInCurrentPackage?: boolean
}

export function isSpotCouponEventBindingActive(
  binding: Pick<StoredSpotCouponEvent, 'activeInCurrentPackage'>,
): boolean {
  // Older bindings saved by currentSpotCouponEventBindings omitted this field.
  // Treat the omission as active so deploying the read fix repairs those
  // configurations without requiring an admin to save them again.
  return binding.activeInCurrentPackage !== false
}

export function currentSpotCouponEventBindings(
  events: ReadonlyArray<SpotCouponCatalogEvent>,
  storedEvents: ReadonlyArray<StoredSpotCouponEvent>,
) {
  const storedById = new Map(storedEvents.map((entry) => [entry.eventId, entry]))

  return events.flatMap((event) => {
    if (!event.active) return []
    const { active: _active, ...identity } = event
    return [{
      ...identity,
      couponIds: (storedById.get(event.eventId)?.couponIds ?? []).map(String),
      activeInCurrentPackage: true,
    }]
  })
}
