import type { CouponBehaviorParams, SceneJsonExportDocument, SceneNode } from './core'
import {
  ALL_CHECKINS_EVENT_ID,
  REWARD_CATALOG_VERSION,
  pointEventId,
  scriptEventId,
  type PublishedRewardCatalog,
  type RewardCatalogPoint,
  type RewardCatalogScene,
  type RewardCatalogScript,
} from './rewardCatalog'

export type RewardCatalogSceneSource = {
  sceneId: string
  sceneName: string
  document: Pick<SceneJsonExportDocument, 'nodes' | 'punchPoints'>
}

function visitNodes(nodes: SceneNode[] | undefined, visitor: (node: SceneNode) => void): void {
  if (!Array.isArray(nodes)) return
  const stack = [...nodes]
  while (stack.length) {
    const node = stack.pop()
    if (!node) continue
    visitor(node)
    if (Array.isArray(node.children) && node.children.length) stack.push(...node.children)
  }
}

export function extractRewardCatalogFromScenes(
  sources: RewardCatalogSceneSource[],
  packageVersion = 1,
  generatedAt = new Date().toISOString(),
): PublishedRewardCatalog {
  const scenes: RewardCatalogScene[] = sources.map((source) => {
    const pointMap = new Map<string, RewardCatalogPoint>()
    const scriptMap = new Map<string, RewardCatalogScript>()
    const addPoint = (nodeId: string, nodeName: string) => {
      const normalized = nodeId.trim()
      if (!normalized) return
      const eventId = pointEventId(normalized)
      const existing = pointMap.get(eventId)
      pointMap.set(eventId, {
        eventId,
        nodeId: normalized,
        nodeName: nodeName.trim() || existing?.nodeName || normalized,
      })
    }
    for (const point of source.document.punchPoints ?? []) {
      if (typeof point?.nodeId === 'string') addPoint(point.nodeId, typeof point.nodeName === 'string' ? point.nodeName : '')
    }
    visitNodes(source.document.nodes, (node) => {
      const behaviors = node.components?.behavior?.props?.behaviors
      if (!Array.isArray(behaviors)) return
      const nodeName = typeof node.name === 'string' ? node.name : ''
      if (behaviors.some((behavior) => behavior.script?.type === 'punch')) {
        addPoint(node.id, nodeName)
      }
      for (const behavior of behaviors) {
        if (behavior.script?.type !== 'coupon') continue
        const params = behavior.script.params as Partial<CouponBehaviorParams> | undefined
        const stableEventId = typeof params?.eventId === 'string' && params.eventId.trim()
          ? params.eventId.trim()
          : behavior.id
        const eventId = scriptEventId(stableEventId)
        const name = typeof params?.eventName === 'string' ? params.eventName.trim() : ''
        scriptMap.set(eventId, {
          eventId,
          behaviorId: behavior.id,
          nodeId: node.id,
          nodeName,
          name,
        })
      }
    })
    return {
      sceneId: source.sceneId,
      sceneName: source.sceneName,
      points: [...pointMap.values()],
      scripts: [...scriptMap.values()],
    }
  })
  return {
    version: REWARD_CATALOG_VERSION,
    packageVersion,
    generatedAt,
    scenes,
    allCheckinsEventId: ALL_CHECKINS_EVENT_ID,
  }
}
