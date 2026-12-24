import type { PhysicsBackendPreference, PhysicsBridge } from '@harmony/physics-core'

/** Physics engines were removed; vehicle motion and collision are kinematic. */
export async function createSceneryPhysicsBridge(
  _engine?: PhysicsBackendPreference,
): Promise<PhysicsBridge> {
  throw new Error('Physics bridge creation is disabled in the kinematic runtime.')
}
