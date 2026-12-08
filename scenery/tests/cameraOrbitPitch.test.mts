import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveOrbitPolarAngle } from '../common/cameraOrbitPitch.ts'

test('orbit pitch uses the camera-to-target offset', () => {
  const angle = resolveOrbitPolarAngle(
    { x: 0, y: 3, z: 4 },
    { x: 0, y: 1, z: 0 },
  )

  assert.notEqual(angle, null)
  assert.ok(angle! < Math.PI / 2)
})

test('orbit pitch has no result for coincident positions', () => {
  assert.equal(
    resolveOrbitPolarAngle(
      { x: 4, y: 2, z: -3 },
      { x: 4, y: 2, z: -3 },
    ),
    null,
  )
})
