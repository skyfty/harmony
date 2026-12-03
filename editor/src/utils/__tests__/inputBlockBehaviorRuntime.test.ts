import * as THREE from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import type { InputBlockBehaviorParams, SceneBehavior } from '@schema/core'
import {
  createBehaviorTemplate,
  ensureBehaviorParams,
  findBehaviorScript,
} from '@schema/behaviors/definitions'
import {
  registerBehaviorComponent,
  triggerBehaviorAction,
  unregisterBehaviorComponent,
} from '@schema/behaviors/runtime'
import {
  DEFAULT_INPUT_BLOCK_DURATION_SECONDS,
  InputBlockRuntime,
} from '@schema/inputBlockBehaviorRuntime'

const NODE_ID = 'input-block-test-node'

function createInputBlockStep(sequenceId: string): SceneBehavior {
  const step = createBehaviorTemplate('click', 'blockInput', sequenceId)
  step.id = 'input-block-step'
  return step
}

function createPunchStep(sequenceId: string): SceneBehavior {
  const step = createBehaviorTemplate('click', 'punch', sequenceId)
  step.id = 'punch-after-input-block-step'
  return step
}

describe('input block behavior', () => {
  afterEach(() => {
    unregisterBehaviorComponent(NODE_ID)
  })

  it('is listed with a two-second default duration', () => {
    const definition = findBehaviorScript<InputBlockBehaviorParams>('blockInput')
    expect(definition?.label).toBe('屏蔽操作')
    expect(definition?.createDefaultParams()).toEqual({
      durationSeconds: DEFAULT_INPUT_BLOCK_DURATION_SECONDS,
    })
    expect(createBehaviorTemplate('click', 'blockInput', 'input-block-sequence').script).toEqual({
      type: 'blockInput',
      params: { durationSeconds: DEFAULT_INPUT_BLOCK_DURATION_SECONDS },
    })
  })

  it('normalizes invalid durations to zero', () => {
    expect(ensureBehaviorParams({
      type: 'blockInput',
      params: { durationSeconds: -3 },
    })).toEqual({
      type: 'blockInput',
      params: { durationSeconds: 0 },
    })
    expect(ensureBehaviorParams({
      type: 'blockInput',
      params: { durationSeconds: Number.NaN },
    })).toEqual({
      type: 'blockInput',
      params: { durationSeconds: 0 },
    })
  })

  it('continues the sequence without waiting for the block to expire', () => {
    const sequenceId = 'input-block-sequence'
    registerBehaviorComponent(
      NODE_ID,
      [createInputBlockStep(sequenceId), createPunchStep(sequenceId)],
      new THREE.Object3D(),
    )

    const events = triggerBehaviorAction(NODE_ID, 'click', {})

    expect(events.map((event) => event.type)).toEqual([
      'block-input',
      'punch',
      'sequence-complete',
    ])
  })

  it('expires deterministically and lets overlapping blocks extend the deadline', () => {
    const runtime = new InputBlockRuntime()

    expect(runtime.block(2, 1_000)).toBe(3_000)
    expect(runtime.isBlocked(2_999)).toBe(true)
    expect(runtime.isBlocked(3_000)).toBe(false)

    expect(runtime.block(1.5, 2_500)).toBe(4_000)
    expect(runtime.isBlocked(3_999)).toBe(true)
    expect(runtime.isBlocked(4_000)).toBe(false)

    runtime.reset()
    expect(runtime.isBlocked(0)).toBe(false)
  })

  it('treats a zero-duration block as a no-op', () => {
    const runtime = new InputBlockRuntime()

    expect(runtime.block(0, 1_000)).toBe(1_000)
    expect(runtime.isBlocked(1_000)).toBe(false)
  })
})
