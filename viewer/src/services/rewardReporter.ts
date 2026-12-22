import type {
  RewardReportOutcome,
  SceneCheckinIntent,
  SceneEntryIntent,
  SceneNamedEventIntent,
  SceneRewardReporter,
} from '@harmony/schema/rewardProtocol'
import { miniRequest } from '@harmony/utils/mini-client'

function failure(error: unknown): Extract<RewardReportOutcome, { accepted: false }> {
  const message = error instanceof Error ? error.message : '活动服务暂时不可用'
  return {
    accepted: false,
    reason: /401|unauthorized|登录/i.test(message) ? 'unauthorized' : 'server',
    message,
  }
}

export function getViewerRewardContext(spotId: string) {
  return miniRequest<{
    spotId: string
    packageId: string
    packageVersion: number
    catalogVersion: number
    events: Array<{ eventId: string; active: boolean }>
  } | null>('/rewards/context', { query: { spotId } })
}

async function report(path: string, intent: unknown): Promise<RewardReportOutcome> {
  try {
    return await miniRequest(path, { method: 'POST', body: intent })
  } catch (error) {
    return failure(error)
  }
}

/** Host-owned transport. SceneryViewer never imports this module. */
export const viewerRewardReporter: SceneRewardReporter = {
  enterScene(intent: SceneEntryIntent) {
    return report('/rewards/events/entry', intent)
  },
  checkIn(intent: SceneCheckinIntent) {
    return report('/rewards/events/points', intent)
  },
  reportNamedEvent(intent: SceneNamedEventIntent) {
    return report('/rewards/events/named', intent)
  },
}
