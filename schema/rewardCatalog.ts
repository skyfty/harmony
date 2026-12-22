export const REWARD_CATALOG_VERSION = 1 as const
export const ALL_CHECKINS_EVENT_ID = 'system:all-checkins-completed'
export const POINT_EVENT_PREFIX = 'point:'
export const SCRIPT_EVENT_PREFIX = 'script:'

export type RewardCatalogPoint = {
  eventId: string
  nodeId: string
  nodeName: string
}

export type RewardCatalogScript = {
  eventId: string
  behaviorId: string
  nodeId: string
  nodeName: string
  name: string
}

export type RewardCatalogScene = {
  sceneId: string
  sceneName: string
  points: RewardCatalogPoint[]
  scripts: RewardCatalogScript[]
}

export type PublishedRewardCatalog = {
  version: typeof REWARD_CATALOG_VERSION
  packageVersion: number
  generatedAt: string
  scenes: RewardCatalogScene[]
  allCheckinsEventId: typeof ALL_CHECKINS_EVENT_ID
}

export function pointEventId(nodeId: string): string {
  return `${POINT_EVENT_PREFIX}${nodeId}`
}

export function scriptEventId(behaviorIdOrEventId: string): string {
  const stableId = behaviorIdOrEventId.trim()
  return stableId.startsWith(SCRIPT_EVENT_PREFIX) ? stableId : `${SCRIPT_EVENT_PREFIX}${stableId}`
}
