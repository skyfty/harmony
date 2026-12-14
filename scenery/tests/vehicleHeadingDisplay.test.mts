import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveVehicleHeadingUpdate } from '../common/utils/vehicleHeadingDisplay.ts'

test('commits the first meaningful heading and normalizes it', () => {
  assert.deepEqual(
    resolveVehicleHeadingUpdate({
      currentHeading: 0,
      nextHeading: 370,
      lastCommitAtMs: 0,
      nowMs: 100,
    }),
    {
      normalizedHeading: 10,
      reason: 'changed',
    },
  )
})

test('skips heading changes inside the degree epsilon', () => {
  assert.equal(
    resolveVehicleHeadingUpdate({
      currentHeading: 359.9,
      nextHeading: 0.1,
      lastCommitAtMs: 100,
      nowMs: 200,
      epsilonDegrees: 0.25,
    }).reason,
    'unchanged',
  )
})

test('throttles reactive compass updates to the configured interval', () => {
  assert.equal(
    resolveVehicleHeadingUpdate({
      currentHeading: 20,
      nextHeading: 25,
      lastCommitAtMs: 100,
      nowMs: 149,
      intervalMs: 50,
    }).reason,
    'throttled',
  )
  assert.equal(
    resolveVehicleHeadingUpdate({
      currentHeading: 20,
      nextHeading: 25,
      lastCommitAtMs: 100,
      nowMs: 150,
      intervalMs: 50,
    }).reason,
    'changed',
  )
})
