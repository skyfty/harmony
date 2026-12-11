type DebugGlobal = typeof globalThis & {
  __HARMONY_NON_PHYSICS_COLLISION_DEBUG__?: unknown
  location?: {
    search?: string
  }
}

const DEBUG_QUERY_KEY = 'debugNonPhysicsCollision'
const DEBUG_PREFIX = '[NonPhysicsCollisionDebug]'
const lastLogAtByEvent = new Map<string, number>()

export function isNonPhysicsCollisionDebugEnabled(): boolean {
  const runtime = globalThis as DebugGlobal
  if (runtime.__HARMONY_NON_PHYSICS_COLLISION_DEBUG__ === true) {
    return true
  }
  return typeof runtime.location?.search === 'string'
    && runtime.location.search.includes(`${DEBUG_QUERY_KEY}=1`)
}

export function isInNonPhysicsCollisionDebugRegion(position: {
  x: number
  y: number
  z: number
}): boolean {
  return position.x >= 405
    && position.x <= 420
    && position.y >= 0
    && position.y <= 25
    && position.z >= -32
    && position.z <= -10
}

export function logNonPhysicsCollisionDebug(
  event: string,
  payload: Record<string, unknown>,
  minimumIntervalMs = 100,
): void {
  if (!isNonPhysicsCollisionDebugEnabled()) {
    return
  }
  const now = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
  const lastLogAt = lastLogAtByEvent.get(event) ?? Number.NEGATIVE_INFINITY
  if (now - lastLogAt < minimumIntervalMs) {
    return
  }
  lastLogAtByEvent.set(event, now)
  console.info(`${DEBUG_PREFIX} ${event} ${JSON.stringify(payload)}`)
}
