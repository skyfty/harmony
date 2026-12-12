import { describe, expect, it } from 'vitest'
import { shouldStepScenePreviewPhysics } from '@schema/physicsStepPolicy'

function createPolicy(
  overrides: Partial<Parameters<typeof shouldStepScenePreviewPhysics>[0]> = {},
): Parameters<typeof shouldStepScenePreviewPhysics>[0] {
  return {
    dynamicBodyCount: 0,
    kinematicBodyCount: 0,
    vehicleCount: 0,
    physicsCharacterNodeIds: [],
    locallyControlledCharacterNodeIds: new Set(),
    ...overrides,
  }
}

describe('Preview physics step policy', () => {
  it('skips integration for a static-only world', () => {
    expect(shouldStepScenePreviewPhysics(createPolicy())).toBe(false)
  })

  it.each([
    { dynamicBodyCount: 1 },
    { kinematicBodyCount: 1 },
    { vehicleCount: 1 },
  ])('steps when movable physics content exists: %o', (overrides) => {
    expect(shouldStepScenePreviewPhysics(createPolicy(overrides))).toBe(true)
  })

  it('steps for physics-driven characters but not locally controlled characters', () => {
    expect(shouldStepScenePreviewPhysics(createPolicy({
      physicsCharacterNodeIds: ['player'],
      locallyControlledCharacterNodeIds: new Set(),
    }))).toBe(true)
    expect(shouldStepScenePreviewPhysics(createPolicy({
      physicsCharacterNodeIds: ['player'],
      locallyControlledCharacterNodeIds: new Set(['player']),
    }))).toBe(false)
  })
})
