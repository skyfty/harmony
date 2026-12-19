import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AutoTourNoticeTracker,
  DEFAULT_AUTO_TOUR_NOTICE_DURATION_MS,
  resolveAutoTourNoticeContent,
} from '../../schema/autoTourNotice.ts'

test('auto-tour notices use the shared start and arrival copy', () => {
  assert.deepEqual(resolveAutoTourNoticeContent('started'), {
    eyebrow: '开始',
    title: '自动导览',
    status: '导览已开始',
    message: '自动导览已开始',
  })
  assert.deepEqual(resolveAutoTourNoticeContent('completed'), {
    eyebrow: '到达',
    title: '到达目的地',
    status: '导览已结束',
    message: '已到达目的地，导览已结束',
  })
})

test('a completed tour cannot emit a second arrival notice', () => {
  const tracker = new AutoTourNoticeTracker()
  const started = tracker.begin('primary')

  assert.equal(started.phase, 'started')
  assert.equal(started.durationMs, DEFAULT_AUTO_TOUR_NOTICE_DURATION_MS)

  const completed = tracker.complete('primary', started.sessionId)
  assert.equal(completed?.phase, 'completed')
  assert.equal(completed?.sessionId, started.sessionId)
  assert.equal(tracker.complete('primary', started.sessionId), null)
})

test('cancellation stays silent and a replacement tour gets a new session', () => {
  const tracker = new AutoTourNoticeTracker()
  const cancelled = tracker.begin('primary')

  tracker.cancel('primary', cancelled.sessionId)
  assert.equal(tracker.complete('primary', cancelled.sessionId), null)

  const replacement = tracker.begin('primary')
  assert.ok(replacement.sessionId > cancelled.sessionId)
  assert.equal(tracker.complete('primary', cancelled.sessionId), null)

  const completed = tracker.complete('primary', replacement.sessionId)
  assert.equal(completed?.sessionId, replacement.sessionId)
})

test('session ids stay independent for overlapping actors', () => {
  const tracker = new AutoTourNoticeTracker()
  const character = tracker.begin('character:one')
  const vehicle = tracker.begin('vehicle:two')

  assert.notEqual(character.sessionId, vehicle.sessionId)
  assert.equal(tracker.complete('character:one', character.sessionId)?.phase, 'completed')
  assert.equal(tracker.getSessionId('vehicle:two'), vehicle.sessionId)
})
