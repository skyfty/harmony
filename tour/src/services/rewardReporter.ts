import type {
  RewardReportOutcome,
  SceneCheckinIntent,
  SceneNamedEventIntent,
  SceneRewardReporter,
} from '@harmony/schema/rewardProtocol'
import {
  reportNamedRewardEvent,
  reportRewardCheckin,
  rewardFailureFromError,
} from '@/api/mini/rewards'

/**
 * The only bridge between SceneViewer and the reward server. Authentication,
 * HTTP retry policy and server DTOs stay in the host application.
 */
export function createTourRewardReporter(): SceneRewardReporter {
  return {
    async checkIn(intent: SceneCheckinIntent): Promise<RewardReportOutcome> {
      try {
        return await reportRewardCheckin(intent)
      } catch (error) {
        return rewardFailureFromError(error)
      }
    },
    async reportNamedEvent(intent: SceneNamedEventIntent): Promise<RewardReportOutcome> {
      try {
        return await reportNamedRewardEvent(intent)
      } catch (error) {
        return rewardFailureFromError(error)
      }
    },
  }
}
