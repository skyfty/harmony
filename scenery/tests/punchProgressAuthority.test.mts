import assert from 'node:assert/strict'
import test from 'node:test'

import {
  hasServerAuthoritativePunchProgress,
  resolveHydratedPunchedNodeIds,
} from '../common/punchProgressAuthority.ts'

test('an empty server snapshot overrides stale browser punch history', () => {
  assert.equal(hasServerAuthoritativePunchProgress([]), true)
  assert.deepEqual(resolveHydratedPunchedNodeIds({
    serverNodeIds: [],
    browserStoredNodeIds: ['point-a', 'point-b', 'point-c'],
  }), [])
})

test('a populated server snapshot is the only authoritative source', () => {
  assert.deepEqual(resolveHydratedPunchedNodeIds({
    serverNodeIds: ['point-b'],
    browserStoredNodeIds: ['point-a', 'point-b', 'point-c'],
  }), ['point-b'])
})

test('local browser progress is used only when the host has no server source', () => {
  assert.equal(hasServerAuthoritativePunchProgress(undefined), false)
  assert.deepEqual(resolveHydratedPunchedNodeIds({
    serverNodeIds: undefined,
    browserStoredNodeIds: ['point-a', 'point-a ', '', 'point-b'],
  }), ['point-a', 'point-b'])
})
