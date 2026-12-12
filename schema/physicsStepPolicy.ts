export type PhysicsStepPolicyInput = {
  dynamicBodyCount: number
  kinematicBodyCount: number
  vehicleCount: number
  physicsCharacterNodeIds: Iterable<string>
  locallyControlledCharacterNodeIds: { has(nodeId: string): boolean }
}

/**
 * A loaded physics world only needs integration when it contains a body that
 * can move. Static-only worlds remain available for raycasts and collision
 * queries without paying the main-thread step cost every render frame.
 */
export function shouldStepScenePreviewPhysics(input: PhysicsStepPolicyInput): boolean {
  if (input.dynamicBodyCount > 0 || input.kinematicBodyCount > 0 || input.vehicleCount > 0) {
    return true
  }
  for (const nodeId of input.physicsCharacterNodeIds) {
    if (!input.locallyControlledCharacterNodeIds.has(nodeId)) {
      return true
    }
  }
  return false
}
