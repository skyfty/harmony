export const GUIDE_ROUTE_RECOVERY_STUCK_SECONDS = 2.5
export const GUIDE_ROUTE_RECOVERY_PROGRESS_M = 0.5

export type GuideRouteRecoveryMonitorState = {
  anchorM: number
  stalledSeconds: number
}

export type GuideRouteRecoveryMonitorResult = {
  state: GuideRouteRecoveryMonitorState
  triggered: boolean
}

export function advanceGuideRouteRecoveryMonitor(
  state: GuideRouteRecoveryMonitorState,
  progress: { traveledM: number; paused: boolean },
  deltaSeconds: number,
): GuideRouteRecoveryMonitorResult {
  if (progress.paused) {
    return {
      state: { anchorM: progress.traveledM, stalledSeconds: 0 },
      triggered: false,
    }
  }
  if (progress.traveledM >= state.anchorM + GUIDE_ROUTE_RECOVERY_PROGRESS_M) {
    return {
      state: { anchorM: progress.traveledM, stalledSeconds: 0 },
      triggered: false,
    }
  }
  const stalledSeconds = state.stalledSeconds
    + Math.min(Math.max(Number.isFinite(deltaSeconds) ? deltaSeconds : 0, 0), 0.25)
  return {
    state: { anchorM: state.anchorM, stalledSeconds },
    triggered: stalledSeconds >= GUIDE_ROUTE_RECOVERY_STUCK_SECONDS,
  }
}
