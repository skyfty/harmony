export type ExternalActorCandidateState = {
  sourceAvailable: boolean
  targetNodeAvailable: boolean
  steerHostAvailable: boolean
  replacementActorAvailable: boolean
  replacementTargetNodeIdAvailable: boolean
}

/**
 * A user-selected actor is an optional override. It may only replace the
 * authored scene actor after every part needed to preserve scene controls and
 * identity is available.
 */
export function canCommitExternalActorOverride(state: ExternalActorCandidateState): boolean {
  return Object.values(state).every(Boolean)
}
