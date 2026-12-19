import assert from 'node:assert/strict'
import test from 'node:test'

import type { AutoTourNotice } from '../../schema/autoTourNotice.ts'
import {
  ViewerTransientPromptScheduler,
  type ViewerTransientPromptTimerHost,
} from '../common/utils/viewerTransientPromptScheduler.ts'

class FakeTimerHost implements ViewerTransientPromptTimerHost {
  nowMs = 0
  private nextHandle = 1
  private readonly jobs = new Map<number, { atMs: number; callback: () => void }>()

  now = (): number => this.nowMs

  schedule = (callback: () => void, delayMs: number): number => {
    const handle = this.nextHandle++
    this.jobs.set(handle, {
      atMs: this.nowMs + Math.max(0, delayMs),
      callback,
    })
    return handle
  }

  cancel = (handle: unknown): void => {
    this.jobs.delete(handle as number)
  }

  advance(milliseconds: number): void {
    const targetMs = this.nowMs + milliseconds
    while (true) {
      const next = Array.from(this.jobs.entries())
        .filter(([, job]) => job.atMs <= targetMs)
        .sort((left, right) => left[1].atMs - right[1].atMs)[0]
      if (!next) {
        break
      }
      const [handle, job] = next
      this.jobs.delete(handle)
      this.nowMs = job.atMs
      job.callback()
    }
    this.nowMs = targetMs
  }
}

function punch(durationMs: number) {
  return {
    eyebrow: '完成',
    title: '目标打卡点',
    status: '打卡成功',
    message: '目标打卡点打卡成功',
    durationMs,
  }
}

function tour(
  phase: AutoTourNotice['phase'],
  sessionId = 1,
  durationMs = 2500,
): AutoTourNotice {
  return {
    phase,
    sessionId,
    durationMs,
    eyebrow: phase === 'started' ? '开始' : '到达',
    title: phase === 'started' ? '自动导览' : '到达目的地',
    status: phase === 'started' ? '导览已开始' : '导览已结束',
    message: phase === 'started' ? '自动导览已开始' : '已到达目的地，导览已结束',
  }
}

function createScheduler(timerHost = new FakeTimerHost(), blocked = false) {
  return {
    timerHost,
    scheduler: new ViewerTransientPromptScheduler({
      timerHost,
      behaviorBubbleBlocked: blocked,
    }),
  }
}

test('same-frame arrival and punch show punch first, then a full arrival prompt', () => {
  const { scheduler, timerHost } = createScheduler()

  scheduler.submitTourNotice(tour('completed'))
  scheduler.submitPunch(punch(1000))
  assert.equal(scheduler.getActivePrompt()?.kind, 'punch')

  timerHost.advance(1000)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')

  timerHost.advance(2499)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')
  timerHost.advance(1)
  assert.equal(scheduler.getActivePrompt(), null)
})

test('arrival waits for a long punch without losing or shortening its display', () => {
  const { scheduler, timerHost } = createScheduler()

  scheduler.submitPunch(punch(5000))
  scheduler.submitTourNotice(tour('completed'))
  timerHost.advance(4999)
  assert.equal(scheduler.getActivePrompt()?.kind, 'punch')

  timerHost.advance(1)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')
  timerHost.advance(2499)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')
  timerHost.advance(1)
  assert.equal(scheduler.getActivePrompt(), null)
})

test('a punch preempts an active arrival and restarts it afterward', () => {
  const { scheduler, timerHost } = createScheduler()

  scheduler.submitTourNotice(tour('completed'))
  timerHost.advance(150)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')

  timerHost.advance(100)
  scheduler.submitPunch(punch(800))
  assert.equal(scheduler.getActivePrompt()?.kind, 'punch')

  timerHost.advance(800)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')
  timerHost.advance(2500)
  assert.equal(scheduler.getActivePrompt(), null)
})

test('a new punch replaces an active or waiting punch', () => {
  const { scheduler, timerHost } = createScheduler()

  scheduler.submitPunch({ ...punch(1000), title: '第一个打卡点' })
  timerHost.advance(400)
  scheduler.submitPunch({ ...punch(700), title: '第二个打卡点' })
  assert.equal(scheduler.getActivePrompt()?.title, '第二个打卡点')

  timerHost.advance(699)
  assert.equal(scheduler.getActivePrompt()?.title, '第二个打卡点')
  timerHost.advance(1)
  assert.equal(scheduler.getActivePrompt(), null)
})

test('completion discards a waiting or active start notice for the same tour', () => {
  const { scheduler, timerHost } = createScheduler()

  scheduler.submitPunch(punch(1000))
  scheduler.submitTourNotice(tour('started', 7))
  scheduler.submitTourNotice(tour('completed', 7))
  timerHost.advance(1000)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')

  scheduler.clear()
  scheduler.submitTourNotice(tour('started', 8))
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-start')
  scheduler.submitTourNotice(tour('completed', 8))
  assert.equal(scheduler.getActivePrompt(), null)
  timerHost.advance(149)
  assert.equal(scheduler.getActivePrompt(), null)
  timerHost.advance(1)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')
})

test('authored behavior bubbles defer tours, while punches replace them as before', () => {
  const { scheduler, timerHost } = createScheduler()

  scheduler.setBehaviorBubbleBlocked(true)
  scheduler.submitTourNotice(tour('completed'))
  timerHost.advance(1000)
  assert.equal(scheduler.getActivePrompt(), null)

  scheduler.setBehaviorBubbleBlocked(false)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')

  scheduler.submitPunch(punch(1000))
  assert.equal(scheduler.getActivePrompt()?.kind, 'punch')
  scheduler.setBehaviorBubbleBlocked(true)
  assert.equal(scheduler.getActivePrompt(), null)
})

test('an authored behavior bubble restarts an interrupted tour prompt at full duration', () => {
  const { scheduler, timerHost } = createScheduler()

  scheduler.submitTourNotice(tour('completed'))
  timerHost.advance(150)
  timerHost.advance(1000)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')

  scheduler.setBehaviorBubbleBlocked(true)
  assert.equal(scheduler.getActivePrompt(), null)
  timerHost.advance(5000)
  assert.equal(scheduler.getActivePrompt(), null)

  scheduler.setBehaviorBubbleBlocked(false)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')
  timerHost.advance(2499)
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-complete')
  timerHost.advance(1)
  assert.equal(scheduler.getActivePrompt(), null)
})

test('cancellation and zero-duration punches leave no queued tour prompt', () => {
  const { scheduler, timerHost } = createScheduler()

  scheduler.submitTourNotice(tour('completed', 11))
  scheduler.cancelTour(11)
  timerHost.advance(1000)
  assert.equal(scheduler.getActivePrompt(), null)

  scheduler.submitTourNotice(tour('started', 12))
  scheduler.submitPunch(punch(0))
  assert.equal(scheduler.getActivePrompt()?.kind, 'tour-start')
  scheduler.clear()
  timerHost.advance(1000)
  assert.equal(scheduler.getActivePrompt(), null)
})
