/**
 * Transport-neutral contract between an embeddable scenery runtime and its
 * host. The runtime never knows about authentication, URLs, or coupon IDs.
 */
export const ALL_CHECKINS_COMPLETED_EVENT = 'system.all-checkins-completed'

export type RewardAwardView = {
  userCouponId: string
  title: string
  description: string
  expiresAt: string
  quantity: number
}

export type RewardAwardFailure = {
  programId: string
  title: string
  reason: 'sold-out' | 'user-limit' | 'inactive' | 'expired'
}

export type RewardReportResult = {
  operationId: string
  accepted: true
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
  reason: 'network' | 'unauthorized' | 'scene-version-stale' | 'invalid-event' | 'server'
  message: string
}

export type RewardReportOutcome = RewardReportResult | RewardReportFailure

export type SceneCheckinIntent = {
  spotId: string
  sceneVersionId: string
  nodeId: string
  operationId: string
}

export type SceneNamedEventIntent = {
  spotId: string
  sceneVersionId: string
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
  checkIn(intent: SceneCheckinIntent): Promise<RewardReportOutcome>
  reportNamedEvent(intent: SceneNamedEventIntent): Promise<RewardReportOutcome>
}

export function isRewardReportSuccess(
  value: RewardReportOutcome | null | undefined,
): value is RewardReportResult {
  return Boolean(value && value.accepted === true)
}
