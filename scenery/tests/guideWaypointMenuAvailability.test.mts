import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveGuideWaypointMenuAvailability } from '../common/utils/guideWaypointMenuAvailability.ts'

test('guide waypoint entry is available without consulting the current actor', () => {
  assert.deepEqual(
    resolveGuideWaypointMenuAvailability({
      destinationCount: 2,
      watchExclusiveUiActive: false,
    }),
    {
      visible: true,
      actionable: true,
    },
  )
})

test('guide waypoint entry stays hidden when the scene has no destinations', () => {
  assert.deepEqual(
    resolveGuideWaypointMenuAvailability({
      destinationCount: 0,
      watchExclusiveUiActive: false,
    }),
    {
      visible: false,
      actionable: false,
    },
  )
})

test('watch-exclusive UI suppresses the guide waypoint entry', () => {
  assert.deepEqual(
    resolveGuideWaypointMenuAvailability({
      destinationCount: 1,
      watchExclusiveUiActive: true,
    }),
    {
      visible: true,
      actionable: false,
    },
  )
})

test('invalid destination counts are treated as empty', () => {
  assert.deepEqual(
    resolveGuideWaypointMenuAvailability({
      destinationCount: Number.NaN,
      watchExclusiveUiActive: false,
    }),
    {
      visible: false,
      actionable: false,
    },
  )
})
