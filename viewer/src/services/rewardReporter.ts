import type {
  RewardReportOutcome,
  SceneCheckinIntent,
  SceneNamedEventIntent,
  SceneRewardReporter,
} from '@harmony/schema/rewardProtocol'
import { miniRequest } from '@harmony/utils/mini-client'

type RewardFailure = Extract<RewardReportOutcome, { accepted: false }>

function failure(error: unknown): RewardFailure {
  const message = error instanceof Error ? error.message : '活动服务暂时不可用'
  const unauthorized = /401|unauthorized|登录/i.test(message)
  return {
    accepted: false,
    reason: unauthorized ? 'unauthorized' : 'server',
    message,
  }
}

export async function getViewerRewardContext(spotId: string) {
  return miniRequest<{
    spotId: string
    sceneVersionId: string
    version: number
    checkinPointIds: string[]
    namedEvents: Array<{ key: string; name: string }>
  } | null>('/rewards/context', { query: { spotId } })
}

/** Viewer host adapter: all authentication and HTTP stay outside SceneryViewer. */
export const viewerRewardReporter: SceneRewardReporter = {
  async checkIn(intent: SceneCheckinIntent): Promise<RewardReportOutcome> {
    try {
      return await miniRequest('/rewards/events/checkins', { method: 'POST', body: intent })
    } catch (error) {
      return failure(error)
    }
  },
  async reportNamedEvent(intent: SceneNamedEventIntent): Promise<RewardReportOutcome> {
    try {
      return await miniRequest('/rewards/events/named', { method: 'POST', body: intent })
    } catch (error) {
      return failure(error)
    }
  },
}
