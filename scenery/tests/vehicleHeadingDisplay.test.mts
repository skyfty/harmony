import assert from 'node:assert/strict'
import test from 'node:test'
import {
  resolveContinuousHeadingDegrees,
  resolveSceneCompassHeadingDegrees,
  resolveVehicleHeadingUpdate,
} from '../common/utils/vehicleHeadingDisplay.ts'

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

test('does not let an inactive vehicle runtime replace the controlled character heading', () => {
  assert.equal(
    resolveSceneCompassHeadingDegrees({
      vehicleSubjectActive: false,
      vehicleHeadingDegrees: null,
      characterControlActive: true,
      characterHeadingDegrees: 47.84279693606925,
    }),
    47.84279693606925,
  )
})

test('uses the active vehicle telemetry ahead of character heading', () => {
  assert.equal(
    resolveSceneCompassHeadingDegrees({
      vehicleSubjectActive: true,
      vehicleHeadingDegrees: 120,
      characterControlActive: true,
      characterHeadingDegrees: 48,
    }),
    120,
  )
  assert.equal(
    resolveSceneCompassHeadingDegrees({
      vehicleSubjectActive: true,
      vehicleHeadingDegrees: null,
      characterControlActive: true,
      characterHeadingDegrees: 48,
    }),
    0,
  )
})

test('subtracts the scene north direction and normalizes the compass angle', () => {
  assert.equal(
    resolveSceneCompassHeadingDegrees({
      vehicleSubjectActive: false,
      characterControlActive: true,
      characterHeadingDegrees: 30,
      northDirectionAngleDegrees: 90,
    }),
    300,
  )
})

test('a static character heading remains stable under throttled frame updates', () => {
  let currentHeading = 0
  let lastCommitAtMs = 0

  for (let nowMs = 100; nowMs <= 500; nowMs += 16) {
    const decision = resolveVehicleHeadingUpdate({
      currentHeading,
      nextHeading: resolveSceneCompassHeadingDegrees({
        vehicleSubjectActive: false,
        vehicleHeadingDegrees: null,
        characterControlActive: true,
        characterHeadingDegrees: 47.84279693606925,
      }),
      lastCommitAtMs,
      nowMs,
      epsilonDegrees: 0.25,
      intervalMs: 50,
    })
    if (decision.reason === 'changed') {
      currentHeading = decision.normalizedHeading
      lastCommitAtMs = nowMs
    }
  }

  assert.ok(Math.abs(currentHeading - 47.84279693606925) < 1e-8)
})

test('unwraps clockwise headings continuously across north', () => {
  let displayHeading = 350
  for (const nextHeading of [355, 359, 0, 5]) {
    displayHeading = resolveContinuousHeadingDegrees(displayHeading, nextHeading)
  }
  assert.equal(displayHeading, 365)
})

test('unwraps counter-clockwise headings continuously across north', () => {
  let displayHeading = 5
  for (const nextHeading of [1, 359, 355]) {
    displayHeading = resolveContinuousHeadingDegrees(displayHeading, nextHeading)
  }
  assert.equal(displayHeading, -5)
})

test('uses the short arc when a throttled sample skips over north', () => {
  const currentHeading = 359.24381950163433
  const nextHeading = 11.766407057809886
  const displayHeading = resolveContinuousHeadingDegrees(currentHeading, nextHeading)
  assert.ok(Math.abs(displayHeading - (currentHeading + 12.522587556175554)) < 1e-8)
})
