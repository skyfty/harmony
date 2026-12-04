import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CHECKIN_HEART_MAX_COLUMNS,
  resolveCheckinHeartItems,
  resolveCheckinHeartRowCount,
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
