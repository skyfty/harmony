import * as THREE from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import type { LockCharacterAndMoveBehaviorParams, SceneBehavior } from '@schema/core'
import {
  createBehaviorTemplate,
  ensureBehaviorParams,
  findBehaviorScript,
} from '@schema/behaviors/definitions'
import {
  registerBehaviorComponent,
  resetBehaviorRuntime,
  resolveBehaviorEvent,
  triggerBehaviorAction,
} from '@schema/behaviors/runtime'
import {
  CharacterControlLockRuntime,
  DEFAULT_LOCK_CHARACTER_AND_MOVE_DURATION_SECONDS,
  normalizeLockCharacterAndMoveBehaviorParams,
} from '@schema/lockCharacterAndMoveRuntime'

const NODE_ID = 'lock-character-and-move-test-node'

function createLockCharacterAndMoveStep(sequenceId: string): SceneBehavior {
  const step = createBehaviorTemplate('click', 'lockCharacterAndMove', sequenceId)
  step.id = 'lock-character-and-move-step'
  step.script = {
    type: 'lockCharacterAndMove',
    params: {
      durationSeconds: 10,
      targetNodeId: 'exit-anchor',
      releaseAnimationTargetNodeId: 'character-animation',
    },
  }
  return step
}

describe('lock character and move behavior', () => {
  afterEach(() => {
    resetBehaviorRuntime()
  })

  it('is listed with a ten-second configurable default', () => {
    const definition = findBehaviorScript<LockCharacterAndMoveBehaviorParams>('lockCharacterAndMove')
    expect(definition?.label).toBe('锁定角色并移动')
    expect(definition?.createDefaultParams()).toEqual({
      durationSeconds: DEFAULT_LOCK_CHARACTER_AND_MOVE_DURATION_SECONDS,
      targetNodeId: null,
      releaseAnimationTargetNodeId: null,
    })
  })

  it('normalizes invalid durations and node ids', () => {
    expect(normalizeLockCharacterAndMoveBehaviorParams({
      durationSeconds: -2,
      targetNodeId: '  ',
      releaseAnimationTargetNodeId: undefined,
    })).toEqual({
      durationSeconds: 0,
      targetNodeId: null,
      releaseAnimationTargetNodeId: null,
    })
    expect(ensureBehaviorParams({
      type: 'lockCharacterAndMove',
      params: {
        durationSeconds: Number.NaN,
        targetNodeId: ' exit ',
        releaseAnimationTargetNodeId: ' animation ',
      },
    })).toEqual({
      type: 'lockCharacterAndMove',
      params: {
        durationSeconds: 10,
        targetNodeId: 'exit',
        releaseAnimationTargetNodeId: 'animation',
      },
    })
  })

  it('holds the behavior sequence until the host completes the move', () => {
    const sequenceId = 'lock-character-and-move-sequence'
    registerBehaviorComponent(
      NODE_ID,
      [createLockCharacterAndMoveStep(sequenceId)],
      new THREE.Object3D(),
    )

    const events = triggerBehaviorAction(NODE_ID, 'click', {})
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'lock-character-and-move',
      durationSeconds: 10,
      targetNodeId: 'exit-anchor',
      releaseAnimationTargetNodeId: 'character-animation',
    })
    const token = events[0]?.type === 'lock-character-and-move' ? events[0].token : ''
    expect(token).toBeTruthy()
    expect(resolveBehaviorEvent(token, { type: 'continue' })).toEqual([
      expect.objectContaining({
        type: 'sequence-complete',
        sequenceId: events[0]?.sequenceId,
        status: 'success',
      }),
    ])
  })

  it('keeps the character lock active before the deadline and releases exactly at it', () => {
    const runtime = new CharacterControlLockRuntime()
    const deadline = runtime.block('sequence', 'token', 10, 1_000)

    expect(deadline).toBe(11_000)
    expect(runtime.isBlocked(1_000)).toBe(true)
    expect(runtime.isBlocked(10_999)).toBe(true)
    expect(runtime.isBlocked(11_000)).toBe(false)
    expect(runtime.hasActiveSequence('sequence')).toBe(false)

    runtime.block('sequence', 'token', 10, 1_000)
    runtime.release('sequence')
    expect(runtime.isBlocked(1_001)).toBe(false)
  })
})
