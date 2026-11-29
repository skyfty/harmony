import { describe, expect, it } from 'vitest'
import { CannonPhysicsWorld } from '@harmony/physics-cannon'

function createWorldWithWall() {
  const world = new CannonPhysicsWorld()
  world.setWorldSettings({
    gravity: [0, 0, 0],
    fixedTimeStepMs: 1000 / 60,
    maxSubSteps: 1,
  })
  world.loadScene({
    format: 'harmony-physics',
    materials: [],
    shapes: [{
      id: 1,
      kind: 'box',
      halfExtents: [5, 5, 0.25],
    }],
    bodies: [{
      id: 7,
      type: 'static',
      mass: 0,
      materialId: null,
      shapeId: 1,
      transform: {
        position: [0, 2, -4],
        rotation: [0, 0, 0, 1],
      },
    }],
    vehicles: [],
    characters: [],
  })
  return world
}

describe('physics camera probe', () => {
  it('returns the closest static obstacle in front of the camera radius', () => {
    const world = createWorldWithWall()

    const hit = world.cameraProbe({
      origin: [0, 2, 0],
      target: [0, 2, -10],
      radius: 0.3,
      collisionMask: 1,
    })

    expect(hit).not.toBeNull()
    expect(hit?.bodyId).toBe(7)
    expect(hit?.distance).toBeGreaterThan(3)
    expect(hit?.distance).toBeLessThan(4)
  })

  it('does not report ignored bodies', () => {
    const world = createWorldWithWall()

    const hit = world.cameraProbe({
      origin: [0, 2, 0],
      target: [0, 2, -10],
      radius: 0.3,
      collisionMask: 1,
      ignoreBodyIds: [7],
    })

    expect(hit).toBeNull()
  })
})
