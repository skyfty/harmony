import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveKinematicCharacterYawFromWorldQuaternion } from '../../schema/kinematicCharacterOrientation.ts'

test('resolves authored forward-axis headings', () => {
  const identity = { x: 0, y: 0, z: 0, w: 1 }
  assert.ok(Math.abs(resolveKinematicCharacterYawFromWorldQuaternion(identity, '+z')) < 1e-6)
  assert.ok(Math.abs(resolveKinematicCharacterYawFromWorldQuaternion(identity, '+x') - Math.PI / 2) < 1e-6)
})

test('rotates the authored forward vector by the world quaternion', () => {
  const halfTurn = { x: 0, y: 1, z: 0, w: 0 }
  assert.ok(Math.abs(Math.abs(resolveKinematicCharacterYawFromWorldQuaternion(halfTurn, '+z')) - Math.PI) < 1e-6)
})

test('uses a stable fallback when forward is vertical', () => {
  const pitch = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }
  assert.equal(resolveKinematicCharacterYawFromWorldQuaternion(pitch, '+z'), Math.PI)
})
