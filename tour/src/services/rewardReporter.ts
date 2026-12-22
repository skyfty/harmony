import type {
  RewardReportOutcome,
  SceneCheckinIntent,
  SceneEntryIntent,
  SceneNamedEventIntent,
  SceneRewardReporter,
} from '@harmony/schema/rewardProtocol'
import {
  reportRewardEntry,
  reportRewardPoint,
  reportRewardScript,
  rewardFailureFromError,
} from '@/api/mini/rewards'

async function report(work: () => Promise<RewardReportOutcome>): Promise<RewardReportOutcome> {
  try {
    return await work()
  } catch (error) {
    return rewardFailureFromError(error)
  }
}

/** Host-owned bridge; SceneryViewer receives semantic results but no transport. */
export function createTourRewardReporter(): SceneRewardReporter {
  return {
    enterScene(intent: SceneEntryIntent) {
      return report(() => reportRewardEntry(intent))
    },
    checkIn(intent: SceneCheckinIntent) {
      return report(() => reportRewardPoint(intent))
    },
    reportNamedEvent(intent: SceneNamedEventIntent) {
      return report(() => reportRewardScript(intent))
    },
  }
}
