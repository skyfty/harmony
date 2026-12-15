import type { GuideRouteTransferArrival } from './components/definitions/guideRouteComponent'

export type GuideRouteTransferArrivalStatus =
  | 'not-required'
  | 'reached'
  | 'too-far'

export function resolveGuideRouteTransferArrivalStatus(options: {
  arrival: GuideRouteTransferArrival | null | undefined
  actorPosition: { x: number; y: number; z: number } | null | undefined
}): GuideRouteTransferArrivalStatus {
  const arrival = options.arrival
  if (!arrival) {
    return 'not-required'
  }
  const position = options.actorPosition
  if (!position) {
    return 'too-far'
  }
  const distance = Math.hypot(
    position.x - arrival.point.x,
    position.y - arrival.point.y,
    position.z - arrival.point.z,
  )
  return distance <= arrival.toleranceM ? 'reached' : 'too-far'
}
