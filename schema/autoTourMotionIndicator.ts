export type AutoTourMotionIndicatorPhase = 'hidden' | 'moving' | 'paused'

export type AutoTourMotionIndicator = {
  phase: AutoTourMotionIndicatorPhase
  visible: boolean
  label: string
}

export const AUTO_TOUR_MOVING_LABEL = '自动导航中'
export const AUTO_TOUR_PAUSED_LABEL = '自动导航已暂停'

export function resolveAutoTourMotionIndicator(
  active: boolean,
  paused: boolean,
): AutoTourMotionIndicator {
  if (!active) {
    return {
      phase: 'hidden',
      visible: false,
      label: '',
    }
  }
  return paused
    ? {
        phase: 'paused',
        visible: true,
        label: AUTO_TOUR_PAUSED_LABEL,
      }
    : {
        phase: 'moving',
        visible: true,
        label: AUTO_TOUR_MOVING_LABEL,
      }
}
