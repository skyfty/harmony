import type { Context } from 'koa'
import { parseRealSceneLocation, recordExactRealSceneCheckin } from '@/services/realSceneCheckinService'

type RealSceneCheckinBody = {
  sceneId?: unknown
  latitude?: unknown
  longitude?: unknown
}

export async function submitRealSceneCheckin(ctx: Context): Promise<void> {
  const userId = typeof ctx.state.miniAuthUser?.id === 'string'
    ? ctx.state.miniAuthUser.id.trim()
    : ''
  if (!userId) {
    ctx.throw(401, 'Real-scene check-in requires sign-in')
    return
  }

  const { id } = ctx.params as { id?: string }
  const body = (ctx.request.body ?? {}) as RealSceneCheckinBody
  const sceneId = typeof body.sceneId === 'string' ? body.sceneId.trim() : ''
  const location = parseRealSceneLocation(body)
  if (!id || !sceneId || !location) {
    ctx.throw(400, 'Invalid real-scene check-in input')
    return
  }

  const result = await recordExactRealSceneCheckin({
    userId,
    sceneSpotId: id,
    sceneId,
    location,
  })
  ctx.body = {
    checkedIn: result.checkedIn,
    newlyCheckedIn: result.outcome === 'checked_in',
    reason: result.outcome,
  }
}
