import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AUTO_TOUR_MOVING_LABEL,
  AUTO_TOUR_PAUSED_LABEL,
  resolveAutoTourMotionIndicator,
} from '../../schema/autoTourMotionIndicator.ts'

test('the motion indicator is hidden without an accepted tour session', () => {
  assert.deepEqual(resolveAutoTourMotionIndicator(false, false), {
    phase: 'hidden',
    visible: false,
    label: '',
  })
  assert.deepEqual(resolveAutoTourMotionIndicator(false, true), {
    phase: 'hidden',
    visible: false,
    label: '',
  })
})

test('an active tour shows moving navigation copy', () => {
  assert.deepEqual(resolveAutoTourMotionIndicator(true, false), {
    phase: 'moving',
    visible: true,
    label: AUTO_TOUR_MOVING_LABEL,
  })
  assert.equal(AUTO_TOUR_MOVING_LABEL, '自动导航中')
})

test('pausing an active tour keeps the indicator visible with paused copy', () => {
  assert.deepEqual(resolveAutoTourMotionIndicator(true, true), {
    phase: 'paused',
    visible: true,
    label: AUTO_TOUR_PAUSED_LABEL,
  })
  assert.equal(AUTO_TOUR_PAUSED_LABEL, '自动导航已暂停')
})
