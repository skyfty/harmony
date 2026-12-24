import type {
  PhysicsAddRuntimeBodiesCommand,
  PhysicsBackendPreference,
  PhysicsBodyCollisionCommand,
  PhysicsBodyTransformCommand,
  PhysicsBodyVelocityCommand,
  PhysicsBridge,
  PhysicsBridgeInitResult,
  PhysicsCharacterInputCommand,
  PhysicsInitOptions,
  PhysicsRaycastCommand,
  PhysicsRaycastHit,
  PhysicsRemoveRuntimeBodiesCommand,
  PhysicsSceneAsset,
  PhysicsStepFrame,
  PhysicsVehicleInputCommand,
} from '@harmony/physics-core'

export type CreateScenePreviewPhysicsBridgeOptions = {
  /** Retained for source compatibility with old editor integrations. */
  engine?: PhysicsBackendPreference
  /** No longer invoked: previews do not create an engine world. */
  onCannonWorldReady?: (world: any | null) => void
}

const emptyStepFrame = (): PhysicsStepFrame => ({
  frame: 0,
  bodyCount: 0,
  wheelCount: 0,
  bodyTransforms: new Float32Array(),
  wheelTransforms: new Float32Array(),
})

/**
 * Editor previews are fully kinematic. This inert bridge keeps legacy engine
 * lifecycle callers harmless while ensuring no solver package can be loaded.
 */
class KinematicScenePreviewPhysicsBridge implements PhysicsBridge {
  async init(_options: PhysicsInitOptions): Promise<PhysicsBridgeInitResult> {
    return { backend: 'disabled', workerBacked: false }
  }

  async loadScene(_asset: PhysicsSceneAsset): Promise<void> {}
  async step(_deltaMs: number): Promise<PhysicsStepFrame> { return emptyStepFrame() }
  async setBodyTransform(_command: PhysicsBodyTransformCommand): Promise<void> {}
  async setBodyVelocity(_command: PhysicsBodyVelocityCommand): Promise<void> {}
  async setBodyCollisionEnabled(_command: PhysicsBodyCollisionCommand): Promise<void> {}
  async setVehicleInput(_command: PhysicsVehicleInputCommand): Promise<void> {}
  async setCharacterInput(_command: PhysicsCharacterInputCommand): Promise<void> {}
  async addRuntimeBodies(_command: PhysicsAddRuntimeBodiesCommand): Promise<void> {}
  async removeRuntimeBodies(_command: PhysicsRemoveRuntimeBodiesCommand): Promise<void> {}
  async raycast(_command: PhysicsRaycastCommand): Promise<PhysicsRaycastHit | null> { return null }
  async disposeScene(): Promise<void> {}
  async destroy(): Promise<void> {}
}

export function createScenePreviewPhysicsBridge(
  _options: CreateScenePreviewPhysicsBridgeOptions = {},
): PhysicsBridge {
  return new KinematicScenePreviewPhysicsBridge()
}
