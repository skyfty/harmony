import { describe, expect, it } from 'vitest'

import {
  MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES,
  NonPhysicsCollisionTraceBuffer,
} from '../nonPhysicsCollisionTrace'
import type { HarmonyPreviewCollisionTraceEntry } from '@schema/editorAgentProtocol'

function createTraceEntry(sequence: number): HarmonyPreviewCollisionTraceEntry {
  return {
    nodeId: 'character',
    timestampMs: sequence,
    input: {
      moveX: 0,
      moveZ: 1,
      jump: false,
      gait: 'walk',
    },
    cameraForward: { x: 0, y: 0, z: -1 },
    moveDirection: { x: 0, y: 0, z: -1 },
    beforePosition: { x: 0, y: 1, z: 0 },
    afterPosition: { x: 0, y: 1, z: -0.1 },
    positionDelta: { x: 0, y: 0, z: -0.1 },
    velocity: { x: 0, y: 0, z: -3 },
    grounded: true,
    support: {
      nodeId: 'landing',
      meshName: 'Landing',
      pointY: 0,
      normalY: 1,
      distance: 1,
    },
    collisionCount: 0,
    collisions: [],
    verticalCorrection: 0,
  }
}

describe('NonPhysicsCollisionTraceBuffer', () => {
  it('keeps only the newest bounded trace entries', () => {
    const trace = new NonPhysicsCollisionTraceBuffer()
    for (let index = 0; index < MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES + 3; index += 1) {
      trace.append(createTraceEntry(index))
    }

    const snapshot = trace.snapshot()

    expect(snapshot.characterTrace).toHaveLength(MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES)
    expect(snapshot.characterTrace[0]?.timestampMs).toBe(3)
    expect(snapshot.characterTrace[MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES - 1]?.timestampMs)
      .toBe(MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES + 2)
    expect(snapshot.traceRevision).toBe(MAX_NON_PHYSICS_COLLISION_TRACE_ENTRIES + 3)
  })

  it('clears the trace and its revision', () => {
    const trace = new NonPhysicsCollisionTraceBuffer()
    trace.append(createTraceEntry(1))
    trace.reset()

    expect(trace.snapshot()).toEqual({
      traceRevision: 0,
      characterTrace: [],
    })
  })
})
