/**
 * Transport-neutral contract between SceneryViewer and its host. The viewer
 * never knows authentication, URLs, coupon IDs or stock.
 */
export const ALL_CHECKINS_COMPLETED_EVENT_ID = 'system:all-checkins-completed'

export type RewardAwardView = {
  userCouponId: string
  couponId: string
  title: string
  description: string
  expiresAt: string
}

export type RewardAwardFailure = {
  couponId: string
  title: string
  reason: 'sold-out' | 'expired' | 'unavailable'
}

export type RewardReportResult = {
  operationId: string
  accepted: true
  /** Whether this report reached the irreversible all-check-ins milestone. */
  rewardKind?: 'all-checkins-completed' | 'coupon'
  awarded: RewardAwardView[]
  failed: RewardAwardFailure[]
  checkin?: {
    nodeId: string
    completedNodeIds: string[]
    totalNodeIds: string[]
  }
}

export type RewardReportFailure = {
  accepted: false
  reason: 'network' | 'unauthorized' | 'package-stale' | 'invalid-event' | 'server'
  message: string
}

export type RewardReportOutcome = RewardReportResult | RewardReportFailure

export type SceneEntryIntent = {
  spotId: string
  packageId: string
  operationId: string
}

export type SceneCheckinIntent = {
  spotId: string
  packageId: string
  eventId: string
  nodeId: string
  operationId: string
}

export type SceneNamedEventIntent = {
  spotId: string
  packageId: string
  eventId: string
  eventName: string
  source: {
    nodeId: string
    behaviorId: string
    behaviorSequenceId: string
    sequenceId: string
    action: string
  }
  operationId: string
}

export type SceneRewardReporter = {
  enterScene(intent: SceneEntryIntent): Promise<RewardReportOutcome>
  checkIn(intent: SceneCheckinIntent): Promise<RewardReportOutcome>
  reportNamedEvent(intent: SceneNamedEventIntent): Promise<RewardReportOutcome>
}

export function isRewardReportSuccess(
  value: RewardReportOutcome | null | undefined,
): value is RewardReportResult {
  return Boolean(value && value.accepted === true)
}
