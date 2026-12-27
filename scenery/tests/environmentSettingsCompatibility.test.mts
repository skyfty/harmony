import assert from 'node:assert/strict'
import test from 'node:test'
import { cloneEnvironmentSettings } from '../../schema/dist/environmentSettingsUtils.js'

test('legacy physics settings are ignored and do not survive normalization', () => {
  const normalized = cloneEnvironmentSettings({
    physicsEnabled: true,
    physicsEngine: 'cannon',
    gravityStrength: 12,
    collisionFriction: 0.4,
  } as never)

  assert.equal('physicsEnabled' in normalized, false)
  assert.equal('physicsEngine' in normalized, false)
  assert.equal(normalized.gravityStrength, 12)
  assert.equal(normalized.collisionFriction, 0.4)
})
