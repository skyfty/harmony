import { describe, expect, it } from 'vitest'
import { requiresImmediateRuntimeModel } from '@schema/sceneGraph'

describe('requiresImmediateRuntimeModel', () => {
  it.each([
    'animationComponent',
    'skinComponent',
    'characterController',
    'colliderMesh',
    'rigidbody',
    'vehicle',
  ])('keeps a node with an enabled %s on the real-model path', (componentType) => {
    expect(requiresImmediateRuntimeModel({
      components: {
        [componentType]: {
          id: `${componentType}-id`,
          type: componentType,
          enabled: true,
          props: {},
        },
      },
    })).toBe(true)
  })

  it('allows lazy placeholders when runtime-sensitive components are absent or disabled', () => {
    expect(requiresImmediateRuntimeModel({ components: {} })).toBe(false)
    expect(requiresImmediateRuntimeModel({
      components: {
        animationComponent: {
          id: 'disabled-animation',
          type: 'animationComponent',
          enabled: false,
          props: {},
        },
      },
    })).toBe(false)
  })
})
