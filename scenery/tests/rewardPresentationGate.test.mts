import assert from 'node:assert/strict'
import test from 'node:test'

import { RewardPresentationGate } from '../common/utils/rewardPresentationGate.ts'

test('an all-check-ins reward waits for an active heart animation', () => {
  const gate = new RewardPresentationGate<string>()
  const activation = gate.beginHeartActivation()

  assert.equal(gate.requestPresentation('all-checkins', true), null)
  assert.equal(gate.completeHeartActivation(activation), 'all-checkins')
  assert.equal(gate.completeHeartActivation(activation), null)
})

test('a reward confirmed after the heart animation is presented immediately', () => {
  const gate = new RewardPresentationGate<string>()
  const activation = gate.beginHeartActivation()

  assert.equal(gate.completeHeartActivation(activation), null)
  assert.equal(gate.requestPresentation('all-checkins', true), 'all-checkins')
})

test('ordinary rewards do not wait for or discard a deferred all-check-ins reward', () => {
  const gate = new RewardPresentationGate<string>()
  const activation = gate.beginHeartActivation()

  assert.equal(gate.requestPresentation('all-checkins', true), null)
  assert.equal(gate.requestPresentation('ordinary', false), 'ordinary')
  assert.equal(gate.completeHeartActivation(activation), 'all-checkins')
})

test('a deferred reward waits until every active heart animation completes', () => {
  const gate = new RewardPresentationGate<string>()
  const first = gate.beginHeartActivation()
  const second = gate.beginHeartActivation()

  assert.equal(gate.requestPresentation('all-checkins', true), null)
  assert.equal(gate.completeHeartActivation(first), null)
  assert.equal(gate.completeHeartActivation(second), 'all-checkins')
})

test('cancelled and stale activation completions cannot release a reward', () => {
  const gate = new RewardPresentationGate<string>()
  const cancelled = gate.beginHeartActivation()
  const replacement = gate.beginHeartActivation()

  gate.cancelHeartActivation(cancelled)
  assert.equal(gate.requestPresentation('all-checkins', true), null)
  assert.equal(gate.completeHeartActivation(cancelled), null)
  assert.equal(gate.completeHeartActivation(replacement), 'all-checkins')
})

test('reset discards a deferred reward with the old scene animation', () => {
  const gate = new RewardPresentationGate<string>()
  const activation = gate.beginHeartActivation()

  assert.equal(gate.requestPresentation('all-checkins', true), null)
  gate.reset()
  assert.equal(gate.completeHeartActivation(activation), null)
  assert.equal(gate.requestPresentation('next-scene', true), 'next-scene')
})
