import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { CameraShotBehaviorParams } from '@schema/core'
import {
  applyCameraShotBezierEase,
  cloneCameraShotBehaviorParams,
  createCameraShotTimeline,
  createDefaultCameraShotBehaviorParams,
  measureCameraShotDurationSeconds,
  normalizeCameraShotBehaviorParams,
  type CameraShotPose,
} from '@schema/behaviors/cameraShotRuntime'
import { createBehaviorTemplate } from '@schema/behaviors/definitions'
import {
  registerBehaviorComponent,
  resetBehaviorRuntime,
  resolveBehaviorEvent,
  triggerBehaviorAction,
} from '@schema/behaviors/runtime'

function pose(
  x: number,
  lookAtX: number,
  fov = 60,
): CameraShotPose {
  const position = new THREE.Vector3(x, 1, 0)
  const target = new THREE.Vector3(lookAtX, 1, 0)
  const object = new THREE.Object3D()
  object.position.copy(position)
  object.lookAt(target)
  return {
    position,
    quaternion: object.quaternion.clone(),
    target,
    fov,
    near: 0.1,
    far: 1000,
    zoom: 1,
  }
}

function createParams(overrides: Partial<CameraShotBehaviorParams> = {}): CameraShotBehaviorParams {
  const defaults = createDefaultCameraShotBehaviorParams()
  defaults.keyframes = [
    {
      viewPointNodeId: 'start',
      holdSeconds: 0,
      lookAtMode: 'viewPoint',
      lookAtNodeId: null,
    },
    {
      viewPointNodeId: 'end',
      holdSeconds: 0,
      lookAtMode: 'viewPoint',
      lookAtNodeId: null,
    },
  ]
  defaults.segments = [{
    durationSeconds: 2,
    easing: 'linear',
    customBezier: null,
    pathMode: 'linear',
    startControlOffset: { x: 0, y: 0, z: 0 },
    endControlOffset: { x: 0, y: 0, z: 0 },
  }]
  return normalizeCameraShotBehaviorParams({ ...defaults, ...overrides })
}

describe('cameraShotRuntime', () => {
  it('creates a runnable default behavior template and normalizes segment cardinality', () => {
    const template = createBehaviorTemplate('click', 'cameraShot')
    expect(template.script.type).toBe('cameraShot')
    if (template.script.type !== 'cameraShot') {
      throw new Error('unexpected script type')
    }
    expect(template.script.params.keyframes).toHaveLength(2)
    expect(template.script.params.segments).toHaveLength(1)

    const normalized = normalizeCameraShotBehaviorParams({
      ...template.script.params,
      keyframes: [
        ...template.script.params.keyframes,
        {
          viewPointNodeId: 'third',
          holdSeconds: 0,
          lookAtMode: 'viewPoint',
          lookAtNodeId: null,
        },
      ],
      segments: [],
    })
    expect(normalized.segments).toHaveLength(2)
  })

  it('samples linear position, orientation and projection between View Points', () => {
    const params = createParams()
    const timeline = createCameraShotTimeline(params, {
      startPose: pose(-2, 0, 50),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 4, 55) : pose(10, 4, 65),
      resolveLookAtNode: () => null,
    })
    const midpoint = timeline.sampleAt(1)
    expect(midpoint.position.x).toBeCloseTo(5, 4)
    expect(midpoint.fov).toBeCloseTo(60, 4)
    expect(midpoint.progress).toBeGreaterThan(0.49)
    expect(timeline.sampleAt(2).finished).toBe(true)
  })

  it('supports live look-at targets while the camera moves', () => {
    const params = createParams()
    params.keyframes[0]!.lookAtMode = 'node'
    params.keyframes[1]!.lookAtMode = 'node'
    params.keyframes[0]!.lookAtNodeId = 'actor'
    params.keyframes[1]!.lookAtNodeId = 'actor'
    const actor = new THREE.Vector3(5, 1, 5)
    const timeline = createCameraShotTimeline(params, {
      startPose: pose(-2, 0),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 4) : pose(10, 10),
      resolveLookAtNode: () => actor,
    })
    const sample = timeline.sampleAt(1)
    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(sample.quaternion)
    const expected = actor.clone().sub(sample.position).normalize()
    expect(direction.dot(expected)).toBeGreaterThan(0.999)
  })

  it('applies finite repeats and yoyo to the main path', () => {
    const params = createParams({ repeatCount: 1, yoyo: true })
    const timeline = createCameraShotTimeline(params, {
      startPose: pose(-2, 0),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 4) : pose(10, 4),
      resolveLookAtNode: () => null,
    })
    expect(measureCameraShotDurationSeconds(params)).toBe(4)
    expect(timeline.sampleAt(3).position.x).toBeCloseTo(5, 4)
    expect(timeline.sampleAt(4).position.x).toBeCloseTo(0, 4)
  })

  it('maps custom cubic-bezier timing deterministically', () => {
    expect(applyCameraShotBezierEase(0, [0.42, 0, 0.58, 1])).toBe(0)
    expect(applyCameraShotBezierEase(1, [0.42, 0, 0.58, 1])).toBe(1)
    expect(applyCameraShotBezierEase(0.5, [0.42, 0, 0.58, 1])).toBeCloseTo(0.5, 3)
  })

  it('keeps shake deterministic for the same seed', () => {
    const params = createParams()
    params.shake = {
      preset: 'impact',
      positionAmplitudeMeters: 0.2,
      rotationAmplitudeDegrees: 0.5,
      frequencyHz: 12,
      decaySeconds: 1,
      seed: 17,
    }
    const timelineA = createCameraShotTimeline(params, {
      startPose: pose(-2, 0),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 4) : pose(10, 4),
      resolveLookAtNode: () => null,
    })
    const timelineB = createCameraShotTimeline(params, {
      startPose: pose(-2, 0),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 4) : pose(10, 4),
      resolveLookAtNode: () => null,
    })
    const sampleA = timelineA.sampleAt(0.4)
    const sampleB = timelineB.sampleAt(0.4)
    expect(sampleA.position.toArray()).toEqual(sampleB.position.toArray())
    expect(sampleA.quaternion.toArray()).toEqual(sampleB.quaternion.toArray())
  })

  it('fails safely without valid View Point geometry', () => {
    const params = createParams()
    const start = pose(-2, 0)
    const timeline = createCameraShotTimeline(params, {
      startPose: start,
      resolveViewPoint: () => null,
      resolveLookAtNode: () => null,
    })
    const sample = timeline.sampleAt(1)
    expect(timeline.hasValidGeometry).toBe(false)
    expect(sample.finished).toBe(true)
    expect(sample.position.toArray()).toEqual(start.position.toArray())
  })

  it('clamps normalized playback controls into supported ranges', () => {
    const normalized = normalizeCameraShotBehaviorParams({
      ...createParams(),
      playbackRate: 99,
      repeatCount: 5000,
      shake: {
        preset: 'wind',
        positionAmplitudeMeters: -1,
        rotationAmplitudeDegrees: 100,
        frequencyHz: 0,
        decaySeconds: -2,
        seed: 3,
      },
    })
    expect(normalized.playbackRate).toBe(4)
    expect(normalized.repeatCount).toBe(1000)
    expect(normalized.shake.positionAmplitudeMeters).toBe(0)
    expect(normalized.shake.frequencyHz).toBe(0.01)
  })

  it('deep-clones nested Camera Shot data without sharing keyframes or handles', () => {
    const params = createParams()
    params.segments[0]!.pathMode = 'bezier'
    const clone = cloneCameraShotBehaviorParams(params)
    params.keyframes[0]!.holdSeconds = 9
    params.segments[0]!.startControlOffset.x = 7
    expect(clone.keyframes[0]!.holdSeconds).not.toBe(9)
    expect(clone.segments[0]!.startControlOffset.x).not.toBe(7)
  })

  it('caps oversized keyframe lists at the supported maximum', () => {
    const normalized = normalizeCameraShotBehaviorParams({
      ...createParams(),
      keyframes: Array.from({ length: 70 }, (_, index) => ({
        viewPointNodeId: `vp-${index}`,
        holdSeconds: 0,
        lookAtMode: 'viewPoint' as const,
        lookAtNodeId: null,
      })),
      segments: [],
    })
    expect(normalized.keyframes).toHaveLength(64)
    expect(normalized.segments).toHaveLength(63)
  })

  it('emits a wait token for Camera Shot and advances after completion', () => {
    resetBehaviorRuntime()
    const template = createBehaviorTemplate('click', 'cameraShot')
    registerBehaviorComponent('behavior-node', [template], new THREE.Object3D())
    const events = triggerBehaviorAction('behavior-node', 'click', {})
    const shot = events.find((event) => event.type === 'camera-shot')
    expect(shot?.type).toBe('camera-shot')
    if (!shot || shot.type !== 'camera-shot' || !shot.token) {
      throw new Error('expected a waiting Camera Shot event')
    }
    const followUps = resolveBehaviorEvent(shot.token, { type: 'continue' })
    expect(followUps.some((event) => event.type === 'sequence-complete')).toBe(true)
    resetBehaviorRuntime()
  })

  it('does not block the behavior sequence when waitForCompletion is disabled', () => {
    resetBehaviorRuntime()
    const template = createBehaviorTemplate('click', 'cameraShot')
    if (template.script.type !== 'cameraShot') {
      throw new Error('unexpected script type')
    }
    template.script.params.waitForCompletion = false
    registerBehaviorComponent('behavior-node', [template], new THREE.Object3D())
    const events = triggerBehaviorAction('behavior-node', 'click', {})
    const shot = events.find((event) => event.type === 'camera-shot')
    expect(shot?.type).toBe('camera-shot')
    if (!shot || shot.type !== 'camera-shot') {
      throw new Error('expected Camera Shot event')
    }
    expect(shot.token).toBeUndefined()
    expect(events.some((event) => event.type === 'sequence-complete')).toBe(true)
    resetBehaviorRuntime()
  })

  it('supports auto-smoothed paths through three keyframes', () => {
    const params = createParams()
    params.keyframes.push({
      viewPointNodeId: 'mid',
      holdSeconds: 0,
      lookAtMode: 'viewPoint',
      lookAtNodeId: null,
    })
    params.segments[0]!.pathMode = 'autoSmooth'
    params.segments.push({
      durationSeconds: 2,
      easing: 'linear',
      customBezier: null,
      pathMode: 'autoSmooth',
      startControlOffset: { x: 0, y: 0, z: 0 },
      endControlOffset: { x: 0, y: 0, z: 0 },
    })
    const timeline = createCameraShotTimeline(params, {
      startPose: pose(-2, 0),
      resolveViewPoint: (nodeId) => {
        if (nodeId === 'start') return pose(0, 0)
        if (nodeId === 'end') return pose(0, 0)
        return pose(5, 10)
      },
      resolveLookAtNode: () => null,
    })
    const sample = timeline.sampleAt(1)
    expect(Math.abs(sample.position.x - 2.5)).toBeGreaterThan(0.1)
    expect(Number.isFinite(sample.position.y)).toBe(true)
  })

  it('uses editable Bezier control offsets', () => {
    const params = createParams()
    params.segments[0]!.pathMode = 'bezier'
    params.segments[0]!.startControlOffset = { x: 0, y: 8, z: 0 }
    params.segments[0]!.endControlOffset = { x: 0, y: 8, z: 0 }
    const timeline = createCameraShotTimeline(params, {
      startPose: pose(-2, 0),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 0) : pose(10, 0),
      resolveLookAtNode: () => null,
    })
    const midpoint = timeline.sampleAt(1)
    expect(midpoint.position.x).toBeCloseTo(5, 3)
    expect(midpoint.position.y).toBeGreaterThan(4)
  })

  it('forces legacy smooth entries to cut at the first keyframe', () => {
    const params = createParams()
    params.keyframes[0]!.holdSeconds = 1
    params.opening = {
      mode: 'transition',
      durationSeconds: 1,
      easing: 'linear',
    }
    const timeline = createCameraShotTimeline(params, {
      startPose: pose(-4, 0, 45),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 4, 55) : pose(10, 4, 65),
      resolveLookAtNode: () => null,
    })
    const start = timeline.sampleAt(0)
    expect(start.position.x).toBeCloseTo(0, 3)
    expect(start.fov).toBeCloseTo(55, 3)
    expect(timeline.sampleAt(0.5).position.x).toBeCloseTo(0, 3)
    const firstHold = timeline.sampleAt(1)
    expect(firstHold.position.x).toBeCloseTo(0, 3)
    expect(timeline.totalDurationSeconds).toBe(3)
    expect(measureCameraShotDurationSeconds(params)).toBe(3)
    expect(normalizeCameraShotBehaviorParams(params).opening).toEqual({
      mode: 'cut',
      durationSeconds: 0,
      easing: 'linear',
    })
  })

  it('applies playbackRate and custom global time remapping', () => {
    const base = createParams()
    base.playbackRate = 2
    const fastTimeline = createCameraShotTimeline(base, {
      startPose: pose(-2, 0),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 0) : pose(10, 0),
      resolveLookAtNode: () => null,
    })
    expect(fastTimeline.sampleAt(0.5).position.x).toBeCloseTo(5, 3)

    const warped = createParams({
      timeWarp: {
        enabled: true,
        cubicBezier: [0.42, 0, 1, 1],
      },
    })
    const warpedTimeline = createCameraShotTimeline(warped, {
      startPose: pose(-2, 0),
      resolveViewPoint: (nodeId) => nodeId === 'start' ? pose(0, 0) : pose(10, 0),
      resolveLookAtNode: () => null,
    })
    const warpedMidpoint = warpedTimeline.sampleAt(1)
    expect(warpedMidpoint.position.x).toBeLessThan(5)
  })
})
