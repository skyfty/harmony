export type GuideWaypointMenuAvailability = {
  visible: boolean
  actionable: boolean
}

export function resolveGuideWaypointMenuAvailability(options: {
  destinationCount: number
  watchExclusiveUiActive: boolean
}): GuideWaypointMenuAvailability {
  const destinationCount = Number.isFinite(options.destinationCount)
    ? Math.max(0, Math.floor(options.destinationCount))
    : 0
  const visible = destinationCount > 0
  return {
    visible,
    actionable: visible && !options.watchExclusiveUiActive,
  }
}
