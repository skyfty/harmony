import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CHECKIN_HEART_MAX_COLUMNS,
  resolveCheckinHeartItems,
  resolveCheckinHeartRowCount,
  resolveScenicSpotHeartItems,
  shouldTriggerSimulatedAllCheckinsReward,
} from '../common/utils/checkinHeartStrip.ts'

test('check-in hearts preserve scene order and unique node ids', () => {
  assert.deepEqual(
    resolveCheckinHeartItems(['spot-b', 'spot-a', 'spot-b'], ['spot-a']),
    [
      { nodeId: 'spot-b', checked: false },
      { nodeId: 'spot-a', checked: true },
    ],
  )
})

test('check-in hearts ignore completed ids outside the current scene', () => {
  assert.deepEqual(
    resolveCheckinHeartItems(['spot-a', 'spot-b'], ['foreign', 'spot-b']),
    [
      { nodeId: 'spot-a', checked: false },
      { nodeId: 'spot-b', checked: true },
    ],
  )
})

test('check-in hearts normalize empty values safely', () => {
  assert.deepEqual(resolveCheckinHeartItems(null, ['spot-a']), [])
  assert.deepEqual(resolveCheckinHeartItems(['  ', 'spot-a'], null), [
    { nodeId: 'spot-a', checked: false },
  ])
})

test('check-in heart rows wrap every requested point', () => {
  assert.equal(resolveCheckinHeartRowCount(0), 0)
  assert.equal(resolveCheckinHeartRowCount(1), 1)
  assert.equal(resolveCheckinHeartRowCount(CHECKIN_HEART_MAX_COLUMNS), 1)
  assert.equal(resolveCheckinHeartRowCount(CHECKIN_HEART_MAX_COLUMNS + 1), 2)
  assert.equal(resolveCheckinHeartRowCount(13), 3)
})

test('scenic spot hearts follow the guide catalog and only light matching check-ins', () => {
  assert.deepEqual(
    resolveScenicSpotHeartItems(
      [{ punchNodeId: 'spot-b' }, { punchNodeId: 'spot-a' }],
      ['spot-a', 'foreign'],
    ),
    [
      { nodeId: 'spot-b', checked: false },
      { nodeId: 'spot-a', checked: true },
    ],
  )
})

test('scenic spot hearts ignore unlinked or repeated catalog entries', () => {
  assert.deepEqual(
    resolveScenicSpotHeartItems(
      [{ punchNodeId: '  ' }, { punchNodeId: 'spot-a' }, { punchNodeId: 'spot-a' }],
      null,
    ),
    [{ nodeId: 'spot-a', checked: false }],
  )
  assert.deepEqual(resolveScenicSpotHeartItems(null, ['spot-a']), [])
})

test('simulated completion requires every point to be activated in the current session', () => {
  assert.equal(
    shouldTriggerSimulatedAllCheckinsReward(
      ['spot-a', 'spot-b', 'spot-c'],
      ['spot-a', 'spot-b', 'spot-c'],
      ['spot-a'],
    ),
    false,
  )
  assert.equal(
    shouldTriggerSimulatedAllCheckinsReward(
      ['spot-a', 'spot-b', 'spot-c'],
      ['spot-a', 'spot-b', 'spot-c'],
      ['spot-a', 'spot-b', 'spot-c'],
    ),
    true,
  )
  assert.equal(shouldTriggerSimulatedAllCheckinsReward([], [], []), false)
})
