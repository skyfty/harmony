import assert from 'node:assert/strict'
import test from 'node:test'

import { canCommitExternalActorOverride } from '../common/externalActorFallback.ts'

const ready = {
  sourceAvailable: true,
  targetNodeAvailable: true,
  steerHostAvailable: true,
  replacementActorAvailable: true,
  replacementTargetNodeIdAvailable: true,
}

test('commits a user-selected actor only when the complete replacement is usable', () => {
  assert.equal(canCommitExternalActorOverride(ready), true)
  assert.equal(canCommitExternalActorOverride({ ...ready, sourceAvailable: false }), false)
  assert.equal(canCommitExternalActorOverride({ ...ready, targetNodeAvailable: false }), false)
  assert.equal(canCommitExternalActorOverride({ ...ready, steerHostAvailable: false }), false)
  assert.equal(canCommitExternalActorOverride({ ...ready, replacementActorAvailable: false }), false)
  assert.equal(canCommitExternalActorOverride({ ...ready, replacementTargetNodeIdAvailable: false }), false)
})
