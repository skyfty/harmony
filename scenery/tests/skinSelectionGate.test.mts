import assert from 'node:assert/strict'
import test from 'node:test'

import {
  SKIN_SELECTION_READY_TIMEOUT_MS,
  shouldWaitForSkinSelection,
} from '../common/skinSelectionGate.ts'

test('waits only for an explicit unresolved skin selection', () => {
  assert.equal(shouldWaitForSkinSelection(false, false), true)
  assert.equal(shouldWaitForSkinSelection(false, true), false)
  assert.equal(shouldWaitForSkinSelection(true, false), false)
  assert.equal(shouldWaitForSkinSelection(undefined, false), false)
})

test('uses a bounded readiness wait', () => {
  assert.equal(SKIN_SELECTION_READY_TIMEOUT_MS, 8000)
})
