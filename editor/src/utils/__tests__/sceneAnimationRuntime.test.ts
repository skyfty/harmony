import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { SceneAnimationRuntimeManager } from '@schema/sceneAnimationRuntime'
import { handleBehaviorPlayAnimationEvent } from '@schema/behaviors/eventHelpers'
import type { BehaviorRuntimeEvent } from '@schema/behaviors/runtime'

describe('SceneAnimationRuntimeManager', () => {
  it('re-evaluates clip compatibility after a late-loaded bone is attached to the same root', () => {
    const root = new THREE.Group()
    root.name = 'CharacterRoot'
    const sitDown = new THREE.AnimationClip('SitDown', 1, [
      new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 1], [0, 1]),
    ])
    Object.assign(root, { animations: [sitDown] })

    const runtime = new SceneAnimationRuntimeManager()
    runtime.sync({
      nodeId: 'character-animation',
      sourceNodeId: 'character-animation',
      runtimeObject: root,
      defaultClipName: '待机',
      autoplay: false,
      loop: false,
      timeScale: 1,
    })

    expect(runtime.playNodeAnimation('character-animation', 'SitDown')).toBeNull()

    const hips = new THREE.Object3D()
    hips.name = 'Hips'
    root.add(hips)

    const action = runtime.playNodeAnimation('character-animation', 'SitDown')
    expect(action).not.toBeNull()
    expect(runtime.get('character-animation')?.activeClipName).toBe('SitDown')
  })

  it('waits for a late animation controller and rebinds before playback', () => {
    const root = new THREE.Group()
    const hips = new THREE.Object3D()
    hips.name = 'Hips'
    root.add(hips)
    Object.assign(root, {
      animations: [
        new THREE.AnimationClip('SitDown', 1, [
          new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 1], [0, 1]),
        ]),
      ],
    })

    const runtime = new SceneAnimationRuntimeManager()
    const retries: Array<() => void> = []
    let bindingsReady = false
    let rebindCount = 0
    const event: Extract<BehaviorRuntimeEvent, { type: 'play-animation' }> = {
      type: 'play-animation',
      nodeId: 'sit-gate',
      action: 'approach',
      sequenceId: 'sequence',
      behaviorSequenceId: 'sit-sequence',
      behaviorId: 'sit-step',
      targetNodeId: 'character-animation',
      clipName: 'SitDown',
      loop: false,
      waitForCompletion: false,
      holdCharacterPose: false,
      poseAnchorNodeId: null,
      poseExitAnchorNodeId: null,
      poseOffset: { x: 0, y: 0, z: 0 },
    }

    handleBehaviorPlayAnimationEvent(event, {
      getController: (nodeId) => runtime.get(nodeId),
      resolveClip: (nodeId, clipName) => runtime.resolveClip(nodeId, clipName),
      rebindAnimationController: () => {
        rebindCount += 1
        if (bindingsReady) {
          runtime.sync({
            nodeId: 'character-animation',
            sourceNodeId: 'character-animation',
            runtimeObject: root,
            defaultClipName: 'SitDown',
            autoplay: false,
            loop: false,
            timeScale: 1,
          })
        }
      },
      playNodeAnimation: (nodeId, clipName, options) => runtime.playNodeAnimation(nodeId, clipName, options),
      stopBehaviorAnimation: () => {},
      isCharacterControllerAnimationNode: () => false,
      acquireCharacterControllerBehaviorOverride: () => {},
      releaseCharacterControllerBehaviorOverride: () => {},
      restartDefaultAnimation: () => {},
      resolveBehaviorToken: () => {},
      activeBehaviorAnimations: new Map(),
      warnNoTarget: () => {},
      warnTargetUnavailable: () => {},
      warnClipNotFound: () => {},
      warnFailedToStart: () => {},
      warnFailedToStop: () => {},
      scheduleAnimationRetry: (callback) => {
        retries.push(callback)
        return retries.length
      },
      cancelAnimationRetry: () => {},
    })

    expect(runtime.has('character-animation')).toBe(false)
    expect(retries).toHaveLength(1)

    bindingsReady = true
    retries.shift()?.()

    expect(rebindCount).toBe(2)
    expect(runtime.get('character-animation')?.activeClipName).toBe('SitDown')
  })

  it('preserves active playback for retained nodes while pruning stale controllers', () => {
    const root = new THREE.Group()
    const bone = new THREE.Object3D()
    bone.name = 'Hips'
    root.add(bone)
    Object.assign(root, {
      animations: [
        new THREE.AnimationClip('Sit', 1, [
          new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 1], [0, 1]),
        ]),
      ],
    })
    const runtime = new SceneAnimationRuntimeManager()
    runtime.sync({
      nodeId: 'animation',
      sourceNodeId: 'animation',
      runtimeObject: root,
      defaultClipName: 'Sit',
      autoplay: false,
      loop: false,
      timeScale: 1,
    })
    runtime.playNodeAnimation('animation', 'Sit')
    expect(runtime.get('animation')?.activeClipName).toBe('Sit')

    expect(runtime.retainNodeIds(['animation'])).toEqual([])
    expect(runtime.get('animation')?.activeClipName).toBe('Sit')

    expect(runtime.retainNodeIds([])).toEqual(['animation'])
    expect(runtime.has('animation')).toBe(false)
  })
})
