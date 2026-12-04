import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { PhysicsContactEvent } from '@harmony/physics-core'
import type { SceneNode } from '@schema/core'
import {
  ANIMATION_COMPONENT_TYPE,
  clampAnimationComponentProps,
  DEFAULT_ANIMATION_PLAYBACK_SPEED,
} from '@schema/components/definitions/animationComponent'
import {
  CHARACTER_CONTROLLER_COMPONENT_TYPE,
  clampCharacterControllerComponentProps,
} from '@schema/components/definitions/characterControllerComponent'
import {
  CharacterControllerAnimationRuntimeManager,
  type CharacterControllerAnimationInputState,
  type CharacterControllerMotorGroundState,
} from '@schema/characterControllerAnimationRuntime'
import { SceneAnimationRuntimeManager } from '@schema/sceneAnimationRuntime'
import {
  handleBehaviorPlayAnimationEvent,
  handleBehaviorStopAnimationEvent,
} from '@schema/behaviors/eventHelpers'
import { CharacterPoseLockRuntime } from '@schema/behaviors/characterPoseLockRuntime'

function createNode(
  id: string,
  components: NonNullable<SceneNode['components']>,
): SceneNode {
  return {
    id,
    name: id,
    nodeType: 'Group',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    components,
  }
}

function createAnimationRuntime(): SceneAnimationRuntimeManager {
  const root = new THREE.Group()
  const bone = new THREE.Object3D()
  bone.name = 'bone'
  root.add(bone)
  Object.assign(root, {
    animations: [
      new THREE.AnimationClip('Idol', 1, [
        new THREE.NumberKeyframeTrack('bone.position[x]', [0, 1], [0, 1]),
      ]),
      new THREE.AnimationClip('Walk', 1, [
        new THREE.NumberKeyframeTrack('bone.position[y]', [0, 1], [0, 1]),
      ]),
      new THREE.AnimationClip('Run', 2, [
        new THREE.NumberKeyframeTrack('bone.position[z]', [0, 2], [0, 2]),
      ]),
      new THREE.AnimationClip('Sit', 1, [
        new THREE.NumberKeyframeTrack('bone.position[x]', [0], [1]),
      ]),
    ],
  })

  const runtime = new SceneAnimationRuntimeManager()
  runtime.sync({
    nodeId: 'animation',
    sourceNodeId: 'animation',
    runtimeObject: root,
    defaultClipName: 'Idol',
    autoplay: true,
    loop: true,
    timeScale: DEFAULT_ANIMATION_PLAYBACK_SPEED,
  })
  return runtime
}

function createCharacterMotorState(grounded: boolean): CharacterControllerMotorGroundState {
  return {
    grounded,
    groundNormal: grounded ? [0, 1, 0] : null,
    linearVelocity: [0, 0, 0],
  }
}

describe('CharacterControllerAnimationRuntimeManager', () => {
  it('uses the calibrated playback speed when animation props are missing or invalid', () => {
    expect(clampAnimationComponentProps(null).timeScale).toBe(2)
    expect(clampAnimationComponentProps({ timeScale: Number.NaN }).timeScale).toBe(2)
    expect(clampAnimationComponentProps({ timeScale: 1.25 }).timeScale).toBe(1.25)
  })

  it('plays locomotion when the physics motor is grounded by probe without contacts', () => {
    const nodeAnimationRuntime = createAnimationRuntime()
    const controllerNode = createNode('controller', {
      [CHARACTER_CONTROLLER_COMPONENT_TYPE]: {
        id: 'controller-component',
        type: CHARACTER_CONTROLLER_COMPONENT_TYPE,
        enabled: true,
        props: clampCharacterControllerComponentProps({
          targetNodeId: 'animation',
          animationBindings: [
            { slot: 'idle', clipName: 'Idol' },
            { slot: 'walk', clipName: 'Walk' },
          ],
        }),
      },
    })
    const animationNode = createNode('animation', {
      [ANIMATION_COMPONENT_TYPE]: {
        id: 'animation-component',
        type: ANIMATION_COMPONENT_TYPE,
        enabled: true,
        props: clampAnimationComponentProps({ defaultClipName: 'Idol' }),
      },
    })
    const nodes = new Map([
      [controllerNode.id, controllerNode],
      [animationNode.id, animationNode],
    ])
    const motorState = createCharacterMotorState(true)
    const runtime = new CharacterControllerAnimationRuntimeManager()
    const host = {
      nodeAnimationRuntime,
      iterNodes: () => nodes.entries(),
      resolveNode: (nodeId: string) => nodes.get(nodeId) ?? null,
      resolveInput: () => ({
        moveX: 0,
        moveZ: 0.5,
        turn: 0,
        jump: false,
        crouch: false,
        interact: false,
      }),
      resolveGroundContacts: () => [],
      resolveCharacterMotorState: () => motorState,
    }

    runtime.refresh(host)
    runtime.update(host, 1000)

    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Walk')
  })

  it('uses contact-based grounding when a frame has no character motor state', () => {
    const nodeAnimationRuntime = createAnimationRuntime()
    const controllerNode = createNode('controller', {
      [CHARACTER_CONTROLLER_COMPONENT_TYPE]: {
        id: 'controller-component',
        type: CHARACTER_CONTROLLER_COMPONENT_TYPE,
        enabled: true,
        props: clampCharacterControllerComponentProps({
          targetNodeId: 'animation',
          animationBindings: [
            { slot: 'idle', clipName: 'Idol' },
            { slot: 'walk', clipName: 'Walk' },
          ],
        }),
      },
    })
    const animationNode = createNode('animation', {
      [ANIMATION_COMPONENT_TYPE]: {
        id: 'animation-component',
        type: ANIMATION_COMPONENT_TYPE,
        enabled: true,
        props: clampAnimationComponentProps({ defaultClipName: 'Idol' }),
      },
    })
    const nodes = new Map([
      [controllerNode.id, controllerNode],
      [animationNode.id, animationNode],
    ])
    const runtime = new CharacterControllerAnimationRuntimeManager()
    const contacts: PhysicsContactEvent[] = [{
      bodyIdA: 2,
      bodyIdB: 1,
      normal: [0, 1, 0],
      point: [0, 0, 0],
    }]
    const host = {
      nodeAnimationRuntime,
      iterNodes: () => nodes.entries(),
      resolveNode: (nodeId: string) => nodes.get(nodeId) ?? null,
      resolveInput: () => ({
        moveX: 0,
        moveZ: 0.5,
        turn: 0,
        jump: false,
        crouch: false,
        interact: false,
      }),
      resolveGroundContacts: () => contacts,
    }

    runtime.refresh(host)
    runtime.update(host, 1000)

    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Walk')
  })

  it('uses explicit gait, preserves locomotion phase and warps animation speed', () => {
    const nodeAnimationRuntime = createAnimationRuntime()
    const controllerNode = createNode('controller', {
      [CHARACTER_CONTROLLER_COMPONENT_TYPE]: {
        id: 'controller-component',
        type: CHARACTER_CONTROLLER_COMPONENT_TYPE,
        enabled: true,
        props: clampCharacterControllerComponentProps({
          targetNodeId: 'animation',
          animationBindings: [
            { slot: 'idle', clipName: 'Idol' },
            { slot: 'walk', clipName: 'Walk' },
            { slot: 'run', clipName: 'Run' },
          ],
        }),
      },
    })
    const animationNode = createNode('animation', {
      [ANIMATION_COMPONENT_TYPE]: {
        id: 'animation-component',
        type: ANIMATION_COMPONENT_TYPE,
        enabled: true,
        props: clampAnimationComponentProps({ defaultClipName: 'Idol' }),
      },
    })
    const nodes = new Map([
      [controllerNode.id, controllerNode],
      [animationNode.id, animationNode],
    ])
    const motorState = createCharacterMotorState(true)
    let input: CharacterControllerAnimationInputState = {
      moveX: 0,
      moveZ: 1,
      turn: 0,
      jump: false,
      gait: 'walk',
      crouch: false,
      interact: false,
    }
    const runtime = new CharacterControllerAnimationRuntimeManager()
    const host = {
      nodeAnimationRuntime,
      iterNodes: () => nodes.entries(),
      resolveNode: (nodeId: string) => nodes.get(nodeId) ?? null,
      resolveInput: () => input,
      resolveGroundContacts: () => [],
      resolveCharacterMotorState: () => motorState,
    }

    runtime.refresh(host)
    runtime.update(host, 1000)
    nodeAnimationRuntime.update(0.3)
    const walking = nodeAnimationRuntime.get('animation')
    expect(walking?.activeClipName).toBe('Walk')
    expect(walking?.activeAction?.timeScale).toBeCloseTo(2, 2)

    input = { ...input, gait: 'run' }
    motorState.linearVelocity = [0, 0, 5.2]
    runtime.update(host, 1100)
    const running = nodeAnimationRuntime.get('animation')
    expect(running?.activeClipName).toBe('Run')
    expect(running?.activeAction?.time).toBeCloseTo(1.2, 2)
    expect(running?.activeAction?.timeScale).toBeCloseTo(2, 2)

    motorState.linearVelocity = [0, 0, 3.9]
    runtime.update(host, 1200)
    const slowRunning = nodeAnimationRuntime.get('animation')
    expect(slowRunning?.activeClipName).toBe('Run')
    expect(slowRunning?.activeAction?.timeScale).toBeCloseTo(1.5, 2)

    motorState.linearVelocity = [0, 0, 0.3]
    runtime.update(host, 1300)
    const minimumWarpedRun = nodeAnimationRuntime.get('animation')
    expect(minimumWarpedRun?.activeAction?.timeScale).toBeCloseTo(1.3, 2)
  })

  it('maps an animation child back to its controller and holds a static behavior pose', () => {
    const nodeAnimationRuntime = createAnimationRuntime()
    const controllerNode = createNode('controller', {
      [CHARACTER_CONTROLLER_COMPONENT_TYPE]: {
        id: 'controller-component',
        type: CHARACTER_CONTROLLER_COMPONENT_TYPE,
        enabled: true,
        props: clampCharacterControllerComponentProps({
          targetNodeId: 'animation',
          animationBindings: [
            { slot: 'idle', clipName: 'Idol' },
            { slot: 'walk', clipName: 'Walk' },
          ],
        }),
      },
    })
    const animationNode = createNode('animation', {
      [ANIMATION_COMPONENT_TYPE]: {
        id: 'animation-component',
        type: ANIMATION_COMPONENT_TYPE,
        enabled: true,
        props: clampAnimationComponentProps({ defaultClipName: 'Idol' }),
      },
    })
    const nodes = new Map([
      [controllerNode.id, controllerNode],
      [animationNode.id, animationNode],
    ])
    const motorState = createCharacterMotorState(true)
    const characterRuntime = new CharacterControllerAnimationRuntimeManager()
    const host = {
      nodeAnimationRuntime,
      iterNodes: () => nodes.entries(),
      resolveNode: (nodeId: string) => nodes.get(nodeId) ?? null,
      resolveInput: () => ({
        moveX: 0,
        moveZ: 0,
        turn: 0,
        jump: false,
        crouch: false,
        interact: false,
      }),
      resolveGroundContacts: () => [],
      resolveCharacterMotorState: () => motorState,
    }
    const activeBehaviorAnimations = new Map<string, () => void>()
    const acquiredPoseLocks: string[] = []
    const releasedPoseLocks: string[] = []
    const stopBehaviorAnimation = (token: string) => {
      activeBehaviorAnimations.get(token)?.()
      activeBehaviorAnimations.delete(token)
    }

    characterRuntime.refresh(host)
    characterRuntime.update(host, 1000)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Idol')

    handleBehaviorPlayAnimationEvent({
      type: 'play-animation',
      nodeId: 'seat',
      action: 'perform',
      sequenceId: 'seat-sequence',
      behaviorSequenceId: 'seat-behavior',
      behaviorId: 'seat-play-animation',
      targetNodeId: 'animation',
      clipName: 'Sit',
      loop: false,
      waitForCompletion: true,
      token: 'seat-token',
      holdCharacterPose: true,
      poseAnchorNodeId: 'seat',
      poseExitAnchorNodeId: 'seat-exit',
      poseOffset: { x: 0, y: -0.137, z: 0 },
    }, {
      getController: (nodeId) => nodeAnimationRuntime.get(nodeId),
      resolveClip: (nodeId, clipName) => nodeAnimationRuntime.resolveClip(nodeId, clipName),
      playNodeAnimation: (nodeId, clipName, options) => nodeAnimationRuntime.playNodeAnimation(nodeId, clipName, options),
      stopBehaviorAnimation,
      isCharacterControllerAnimationNode: (nodeId) => characterRuntime.has(nodeId),
      acquireCharacterControllerBehaviorOverride: (nodeId, token, options) => (
        characterRuntime.acquireBehaviorOverride(nodeId, token, options)
      ),
      releaseCharacterControllerBehaviorOverride: (token) => characterRuntime.releaseBehaviorOverride(token),
      acquireCharacterPoseLock: (_nodeId, token, _anchorNodeId, _poseOffset, exitAnchorNodeId) => {
        acquiredPoseLocks.push(token)
        expect(exitAnchorNodeId).toBe('seat-exit')
        return true
      },
      releaseCharacterPoseLock: (token) => releasedPoseLocks.push(token),
      restartDefaultAnimation: (nodeId) => nodeAnimationRuntime.restoreDefaultNodeAnimation(nodeId),
      resolveBehaviorToken: () => {},
      activeBehaviorAnimations,
      warnNoTarget: () => {},
      warnTargetUnavailable: () => {},
      warnClipNotFound: () => {},
      warnFailedToStart: () => {},
      warnFailedToStop: () => {},
    })

    expect(characterRuntime.has('animation')).toBe(true)
    expect(characterRuntime.getBehaviorOverrideTokens('animation')).toEqual(['behavior-animation:animation'])
    expect(acquiredPoseLocks).toEqual(['behavior-animation:animation'])
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Sit')

    characterRuntime.update(host, 1100)
    nodeAnimationRuntime.update(0.016)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Sit')
    nodeAnimationRuntime.update(1.1)
    expect(activeBehaviorAnimations.has('behavior-animation:animation')).toBe(true)
    expect(releasedPoseLocks).toEqual([])

    handleBehaviorStopAnimationEvent({
      type: 'stop-animation',
      nodeId: 'seat',
      action: 'perform',
      sequenceId: 'seat-stop-sequence',
      behaviorSequenceId: 'seat-stop-behavior',
      behaviorId: 'seat-stop-animation',
      targetNodeId: 'animation',
    }, {
      isCharacterControllerAnimationNode: (nodeId) => characterRuntime.has(nodeId),
      getBehaviorOverrideTokens: (nodeId) => characterRuntime.getBehaviorOverrideTokens(nodeId),
      stopBehaviorAnimation,
      scheduleCharacterControllerAnimationResync: (nodeId) => characterRuntime.scheduleResync(nodeId),
      stopNodeAnimation: (nodeId, options) => nodeAnimationRuntime.stopNodeAnimation(nodeId, options),
    })

    expect(characterRuntime.getBehaviorOverrideTokens('animation')).toEqual([])
    expect(releasedPoseLocks).toEqual(['behavior-animation:animation'])
    characterRuntime.update(host, 1200)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Idol')
  })

  it('resumes walk and run when local movement interrupts a behavior pose', () => {
    const nodeAnimationRuntime = createAnimationRuntime()
    const controllerNode = createNode('controller', {
      [CHARACTER_CONTROLLER_COMPONENT_TYPE]: {
        id: 'controller-component',
        type: CHARACTER_CONTROLLER_COMPONENT_TYPE,
        enabled: true,
        props: clampCharacterControllerComponentProps({
          targetNodeId: 'animation',
          animationBindings: [
            { slot: 'idle', clipName: 'Idol' },
            { slot: 'walk', clipName: 'Walk' },
            { slot: 'run', clipName: 'Run' },
          ],
        }),
      },
    })
    const animationNode = createNode('animation', {
      [ANIMATION_COMPONENT_TYPE]: {
        id: 'animation-component',
        type: ANIMATION_COMPONENT_TYPE,
        enabled: true,
        props: clampAnimationComponentProps({ defaultClipName: 'Idol' }),
      },
    })
    const nodes = new Map([
      [controllerNode.id, controllerNode],
      [animationNode.id, animationNode],
    ])
    const motorState = createCharacterMotorState(true)
    const characterRuntime = new CharacterControllerAnimationRuntimeManager()
    const activeBehaviorAnimations = new Map<string, () => void>()
    let input: CharacterControllerAnimationInputState = {
      moveX: 0,
      moveZ: 0,
      turn: 0,
      jump: false,
      crouch: false,
      interact: false,
      gait: 'analog',
      locallyControlled: true,
    }
    const stopBehaviorAnimation = (token: string) => {
      activeBehaviorAnimations.get(token)?.()
      activeBehaviorAnimations.delete(token)
    }
    const host = {
      nodeAnimationRuntime,
      iterNodes: () => nodes.entries(),
      resolveNode: (nodeId: string) => nodes.get(nodeId) ?? null,
      resolveInput: () => input,
      resolveGroundContacts: () => [],
      resolveCharacterMotorState: () => motorState,
      interruptBehaviorAnimations: (_nodeId: string, tokens: readonly string[]) => {
        tokens.forEach(stopBehaviorAnimation)
      },
    }

    characterRuntime.refresh(host)
    characterRuntime.update(host, 1000)
    nodeAnimationRuntime.playNodeAnimation('animation', 'Sit', { loop: false })
    characterRuntime.acquireBehaviorOverride('animation', 'held-sit')
    activeBehaviorAnimations.set('held-sit', () => {
      nodeAnimationRuntime.stopNodeAnimation('animation', { restoreDefault: false })
      characterRuntime.releaseBehaviorOverride('held-sit')
    })

    characterRuntime.update(host, 1100)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Sit')

    input = { ...input, moveZ: 1, gait: 'walk' }
    characterRuntime.update(host, 1200)
    expect(characterRuntime.getBehaviorOverrideTokens('animation')).toEqual([])
    expect(activeBehaviorAnimations.size).toBe(0)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Walk')

    input = { ...input, gait: 'run' }
    characterRuntime.update(host, 1300)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Run')
  })

  it('moves to the configured exit anchor before local movement resumes', () => {
    const nodeAnimationRuntime = createAnimationRuntime()
    const controllerNode = createNode('controller', {
      [CHARACTER_CONTROLLER_COMPONENT_TYPE]: {
        id: 'controller-component',
        type: CHARACTER_CONTROLLER_COMPONENT_TYPE,
        enabled: true,
        props: clampCharacterControllerComponentProps({
          targetNodeId: 'animation',
          animationBindings: [
            { slot: 'idle', clipName: 'Idol' },
            { slot: 'walk', clipName: 'Walk' },
          ],
        }),
      },
    })
    const animationNode = createNode('animation', {
      [ANIMATION_COMPONENT_TYPE]: {
        id: 'animation-component',
        type: ANIMATION_COMPONENT_TYPE,
        enabled: true,
        props: clampAnimationComponentProps({ defaultClipName: 'Idol' }),
      },
    })
    const nodes = new Map([
      [controllerNode.id, controllerNode],
      [animationNode.id, animationNode],
    ])
    const motorState = createCharacterMotorState(true)
    const characterRuntime = new CharacterControllerAnimationRuntimeManager()
    const poseLockRuntime = new CharacterPoseLockRuntime()
    const seatAnchor = new THREE.Object3D()
    seatAnchor.position.set(0, 3, 0)
    const exitAnchor = new THREE.Object3D()
    exitAnchor.position.set(2, 1, 0)
    const characterObject = new THREE.Object3D()
    characterObject.position.set(0, 3, 0)
    const activeBehaviorAnimations = new Map<string, () => void>()
    let input: CharacterControllerAnimationInputState = {
      moveX: 0,
      moveZ: 0,
      turn: 0,
      jump: false,
      crouch: false,
      interact: false,
      gait: 'analog',
      locallyControlled: true,
    }
    const stopBehaviorAnimation = (token: string) => {
      activeBehaviorAnimations.get(token)?.()
      activeBehaviorAnimations.delete(token)
    }
    const host = {
      nodeAnimationRuntime,
      iterNodes: () => nodes.entries(),
      resolveNode: (nodeId: string) => nodes.get(nodeId) ?? null,
      resolveInput: () => input,
      resolveGroundContacts: () => [],
      resolveCharacterMotorState: () => motorState,
      interruptBehaviorAnimations: (_nodeId: string, tokens: readonly string[]) => {
        tokens.forEach(stopBehaviorAnimation)
      },
    }

    characterRuntime.refresh(host)
    characterRuntime.update(host, 1000)
    handleBehaviorPlayAnimationEvent({
      type: 'play-animation',
      nodeId: 'seat',
      action: 'approach',
      sequenceId: 'seat-sequence',
      behaviorSequenceId: 'seat-behavior',
      behaviorId: 'seat-play-animation',
      targetNodeId: 'animation',
      clipName: 'Sit',
      loop: false,
      waitForCompletion: false,
      holdCharacterPose: true,
      poseAnchorNodeId: 'seat',
      poseExitAnchorNodeId: 'seat-exit',
      poseOffset: { x: 0, y: -0.137, z: 0 },
    }, {
      getController: (nodeId) => nodeAnimationRuntime.get(nodeId),
      resolveClip: (nodeId, clipName) => nodeAnimationRuntime.resolveClip(nodeId, clipName),
      playNodeAnimation: (nodeId, clipName, options) => nodeAnimationRuntime.playNodeAnimation(nodeId, clipName, options),
      stopBehaviorAnimation,
      isCharacterControllerAnimationNode: (nodeId) => characterRuntime.has(nodeId),
      acquireCharacterControllerBehaviorOverride: (nodeId, token, options) => {
        characterRuntime.acquireBehaviorOverride(nodeId, token, options)
      },
      releaseCharacterControllerBehaviorOverride: (token) => {
        characterRuntime.releaseBehaviorOverride(token)
      },
      acquireCharacterPoseLock: (nodeId, token, _anchorNodeId, poseOffset, exitAnchorNodeId) => {
        expect(exitAnchorNodeId).toBe('seat-exit')
        return poseLockRuntime.acquire({
          token,
          nodeId,
          anchorObject: seatAnchor,
          exitAnchorObject: exitAnchor,
          fallbackPosition: characterObject.position.clone(),
          fallbackQuaternion: characterObject.quaternion.clone(),
          poseOffset,
          applyWorldPose: (position, quaternion) => {
            characterObject.position.copy(position)
            characterObject.quaternion.copy(quaternion)
          },
        })
      },
      releaseCharacterPoseLock: (token) => {
        const exitPose = poseLockRuntime.resolveExitPose(token, {
          colliderRadius: 0.35,
          colliderHeight: 1.7,
        })
        if (exitPose) {
          characterObject.position.copy(exitPose.position)
          characterObject.quaternion.copy(exitPose.quaternion)
        }
        poseLockRuntime.release(token)
      },
      restartDefaultAnimation: (nodeId) => nodeAnimationRuntime.restoreDefaultNodeAnimation(nodeId),
      resolveBehaviorToken: () => {},
      activeBehaviorAnimations,
      warnNoTarget: () => {},
      warnTargetUnavailable: () => {},
      warnClipNotFound: () => {},
      warnFailedToStart: () => {},
      warnFailedToStop: () => {},
    })

    expect(poseLockRuntime.has('behavior-animation:animation')).toBe(true)
    expect(characterObject.position.y).toBeCloseTo(2.863, 3)

    characterRuntime.update(host, 1100)
    input = { ...input, moveZ: 1, gait: 'walk' }
    characterRuntime.update(host, 1200)

    expect(poseLockRuntime.has('behavior-animation:animation')).toBe(false)
    expect(characterObject.position.x).toBeCloseTo(2, 5)
    expect(characterObject.position.y).toBeCloseTo(1.85, 5)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Walk')
  })

  it('does not let the input that triggered a seated pose cancel it before release', () => {
    const nodeAnimationRuntime = createAnimationRuntime()
    const controllerNode = createNode('controller', {
      [CHARACTER_CONTROLLER_COMPONENT_TYPE]: {
        id: 'controller-component',
        type: CHARACTER_CONTROLLER_COMPONENT_TYPE,
        enabled: true,
        props: clampCharacterControllerComponentProps({
          targetNodeId: 'animation',
          animationBindings: [
            { slot: 'idle', clipName: 'Idol' },
            { slot: 'walk', clipName: 'Walk' },
            { slot: 'run', clipName: 'Run' },
          ],
        }),
      },
    })
    const animationNode = createNode('animation', {
      [ANIMATION_COMPONENT_TYPE]: {
        id: 'animation-component',
        type: ANIMATION_COMPONENT_TYPE,
        enabled: true,
        props: clampAnimationComponentProps({ defaultClipName: 'Idol' }),
      },
    })
    const nodes = new Map([
      [controllerNode.id, controllerNode],
      [animationNode.id, animationNode],
    ])
    const motorState = createCharacterMotorState(true)
    const characterRuntime = new CharacterControllerAnimationRuntimeManager()
    const activeBehaviorAnimations = new Map<string, () => void>()
    const traceEvents: Array<{ step: string; details: Record<string, unknown> }> = []
    let input: CharacterControllerAnimationInputState = {
      moveX: 0,
      moveZ: 1,
      turn: 0,
      jump: false,
      crouch: false,
      interact: false,
      gait: 'walk',
      locallyControlled: true,
    }
    const stopBehaviorAnimation = (token: string) => {
      activeBehaviorAnimations.get(token)?.()
      activeBehaviorAnimations.delete(token)
    }
    const host = {
      nodeAnimationRuntime,
      iterNodes: () => nodes.entries(),
      resolveNode: (nodeId: string) => nodes.get(nodeId) ?? null,
      resolveInput: () => input,
      resolveGroundContacts: () => [],
      resolveCharacterMotorState: () => motorState,
      interruptBehaviorAnimations: (_nodeId: string, tokens: readonly string[]) => {
        tokens.forEach(stopBehaviorAnimation)
      },
      trace: (step: string, details: Record<string, unknown>) => {
        traceEvents.push({ step, details })
      },
    }

    characterRuntime.refresh(host)
    characterRuntime.update(host, 1000)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Walk')

    handleBehaviorPlayAnimationEvent({
      type: 'play-animation',
      nodeId: 'seat',
      action: 'approach',
      sequenceId: 'seat-sequence',
      behaviorSequenceId: 'seat-behavior',
      behaviorId: 'seat-play-animation',
      targetNodeId: 'animation',
      clipName: 'Sit',
      loop: false,
      waitForCompletion: false,
      holdCharacterPose: true,
      poseAnchorNodeId: 'seat',
      poseExitAnchorNodeId: 'seat-exit',
      poseOffset: { x: 0, y: -0.137, z: 0 },
    }, {
      getController: (nodeId) => nodeAnimationRuntime.get(nodeId),
      resolveClip: (nodeId, clipName) => nodeAnimationRuntime.resolveClip(nodeId, clipName),
      playNodeAnimation: (nodeId, clipName, options) => nodeAnimationRuntime.playNodeAnimation(nodeId, clipName, options),
      stopBehaviorAnimation,
      isCharacterControllerAnimationNode: (nodeId) => characterRuntime.has(nodeId),
      acquireCharacterControllerBehaviorOverride: (nodeId, token, options) => {
        characterRuntime.acquireBehaviorOverride(nodeId, token, options)
      },
      releaseCharacterControllerBehaviorOverride: (token) => {
        characterRuntime.releaseBehaviorOverride(token)
      },
      acquireCharacterPoseLock: () => true,
      releaseCharacterPoseLock: () => {},
      restartDefaultAnimation: (nodeId) => nodeAnimationRuntime.restoreDefaultNodeAnimation(nodeId),
      resolveBehaviorToken: () => {},
      activeBehaviorAnimations,
      warnNoTarget: () => {},
      warnTargetUnavailable: () => {},
      warnClipNotFound: () => {},
      warnFailedToStart: () => {},
      warnFailedToStop: () => {},
    })

    characterRuntime.update(host, 1100)
    characterRuntime.update(host, 1200)
    expect(characterRuntime.getBehaviorOverrideTokens('animation')).toEqual(['behavior-animation:animation'])
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Sit')
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: 'character.behaviorOverride.movement.deferred',
      details: expect.objectContaining({
        reason: 'movement-already-held-at-acquire',
      }),
    }))

    input = { ...input, moveZ: 0, gait: 'analog' }
    characterRuntime.update(host, 1250)
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: 'character.behaviorOverride.neutral.armed',
    }))
    input = { ...input, moveZ: 1, gait: 'walk' }
    characterRuntime.update(host, 1260)
    expect(characterRuntime.getBehaviorOverrideTokens('animation')).toEqual(['behavior-animation:animation'])
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Sit')
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: 'character.behaviorOverride.movement.deferred',
      details: expect.objectContaining({
        reason: 'neutral-too-brief',
      }),
    }))

    input = { ...input, moveZ: 0, gait: 'analog' }
    characterRuntime.update(host, 1300)

    input = { ...input, moveZ: 1, gait: 'walk' }
    characterRuntime.update(host, 1400)
    expect(characterRuntime.getBehaviorOverrideTokens('animation')).toEqual([])
    expect(activeBehaviorAnimations.size).toBe(0)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Walk')
    expect(traceEvents).toContainEqual(expect.objectContaining({
      step: 'character.behaviorOverride.movement.interrupted',
    }))
  })

  it('releases a waited one-shot at completion and resumes controller idle', () => {
    const nodeAnimationRuntime = createAnimationRuntime()
    const controllerNode = createNode('controller', {
      [CHARACTER_CONTROLLER_COMPONENT_TYPE]: {
        id: 'controller-component',
        type: CHARACTER_CONTROLLER_COMPONENT_TYPE,
        enabled: true,
        props: clampCharacterControllerComponentProps({
          targetNodeId: 'animation',
          animationBindings: [{ slot: 'idle', clipName: 'Idol' }],
        }),
      },
    })
    const animationNode = createNode('animation', {
      [ANIMATION_COMPONENT_TYPE]: {
        id: 'animation-component',
        type: ANIMATION_COMPONENT_TYPE,
        enabled: true,
        props: clampAnimationComponentProps({ defaultClipName: 'Idol' }),
      },
    })
    const nodes = new Map([
      [controllerNode.id, controllerNode],
      [animationNode.id, animationNode],
    ])
    const motorState = createCharacterMotorState(true)
    const characterRuntime = new CharacterControllerAnimationRuntimeManager()
    const host = {
      nodeAnimationRuntime,
      iterNodes: () => nodes.entries(),
      resolveNode: (nodeId: string) => nodes.get(nodeId) ?? null,
      resolveInput: () => ({
        moveX: 0,
        moveZ: 0,
        turn: 0,
        jump: false,
        crouch: false,
        interact: false,
      }),
      resolveGroundContacts: () => [],
      resolveCharacterMotorState: () => motorState,
    }
    const activeBehaviorAnimations = new Map<string, () => void>()
    const resolvedTokens: string[] = []

    characterRuntime.refresh(host)
    characterRuntime.update(host, 1000)
    handleBehaviorPlayAnimationEvent({
      type: 'play-animation',
      nodeId: 'seat',
      action: 'perform',
      sequenceId: 'wait-sequence',
      behaviorSequenceId: 'wait-behavior',
      behaviorId: 'wait-play-animation',
      targetNodeId: 'animation',
      clipName: 'Walk',
      loop: false,
      waitForCompletion: true,
      token: 'wait-token',
    }, {
      getController: (nodeId) => nodeAnimationRuntime.get(nodeId),
      resolveClip: (nodeId, clipName) => nodeAnimationRuntime.resolveClip(nodeId, clipName),
      playNodeAnimation: (nodeId, clipName, options) => nodeAnimationRuntime.playNodeAnimation(nodeId, clipName, options),
      stopBehaviorAnimation: (token) => activeBehaviorAnimations.get(token)?.(),
      isCharacterControllerAnimationNode: (nodeId) => characterRuntime.has(nodeId),
      acquireCharacterControllerBehaviorOverride: (nodeId, token) => characterRuntime.acquireBehaviorOverride(nodeId, token),
      releaseCharacterControllerBehaviorOverride: (token) => characterRuntime.releaseBehaviorOverride(token),
      restartDefaultAnimation: (nodeId) => nodeAnimationRuntime.restoreDefaultNodeAnimation(nodeId),
      resolveBehaviorToken: (token) => resolvedTokens.push(token),
      activeBehaviorAnimations,
      warnNoTarget: () => {},
      warnTargetUnavailable: () => {},
      warnClipNotFound: () => {},
      warnFailedToStart: () => {},
      warnFailedToStop: () => {},
    })

    characterRuntime.update(host, 1100)
    nodeAnimationRuntime.update(0.2)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Walk')
    expect(characterRuntime.getBehaviorOverrideTokens('animation')).toHaveLength(1)

    nodeAnimationRuntime.update(0.9)
    expect(resolvedTokens).toEqual(['wait-token'])
    expect(characterRuntime.getBehaviorOverrideTokens('animation')).toEqual([])
    characterRuntime.update(host, 1200)
    expect(nodeAnimationRuntime.get('animation')?.activeClipName).toBe('Idol')
  })

  it('retries a pending behavior animation after the model binding becomes ready', () => {
    const root = new THREE.Group()
    const bone = new THREE.Object3D()
    bone.name = 'bone'
    root.add(bone)
    const mixer = new THREE.AnimationMixer(root)
    const clip = new THREE.AnimationClip('Sit', 0, [
      new THREE.NumberKeyframeTrack('bone.position[x]', [0], [1]),
    ])
    const action = mixer.clipAction(clip)
    const activeBehaviorAnimations = new Map<string, () => void>()
    const acquiredTokens: string[] = []
    const releasedTokens: string[] = []
    let retryCallback: (() => void) | null = null
    let playAttempts = 0

    handleBehaviorPlayAnimationEvent({
      type: 'play-animation',
      nodeId: 'seat',
      action: 'perform',
      sequenceId: 'pending-sequence',
      behaviorSequenceId: 'pending-behavior',
      behaviorId: 'pending-play-animation',
      targetNodeId: 'animation',
      clipName: 'Sit',
      loop: false,
      waitForCompletion: false,
    }, {
      getController: () => ({ mixer }),
      resolveClip: () => clip,
      playNodeAnimation: () => {
        playAttempts += 1
        if (playAttempts === 1) {
          return null
        }
        action.play()
        return action
      },
      stopBehaviorAnimation: (token) => {
        activeBehaviorAnimations.get(token)?.()
        activeBehaviorAnimations.delete(token)
      },
      isCharacterControllerAnimationNode: () => true,
      acquireCharacterControllerBehaviorOverride: (_nodeId, token) => {
        if (token) {
          acquiredTokens.push(token)
        }
      },
      releaseCharacterControllerBehaviorOverride: (token) => releasedTokens.push(token),
      restartDefaultAnimation: () => {},
      resolveBehaviorToken: () => {},
      activeBehaviorAnimations,
      warnNoTarget: () => {},
      warnTargetUnavailable: () => {},
      warnClipNotFound: () => {},
      warnFailedToStart: () => {},
      warnFailedToStop: () => {},
      scheduleAnimationRetry: (callback) => {
        retryCallback = callback
        return 1
      },
      cancelAnimationRetry: () => {},
    })

    expect(playAttempts).toBe(1)
    expect(acquiredTokens).toEqual(['behavior-animation:animation'])
    expect(activeBehaviorAnimations.has('behavior-animation:animation')).toBe(true)
    expect(retryCallback).not.toBeNull()

    const invokeRetry = retryCallback as unknown as () => void
    invokeRetry()

    expect(playAttempts).toBe(2)
    expect(action.isRunning()).toBe(true)
    activeBehaviorAnimations.get('behavior-animation:animation')?.()
    expect(releasedTokens).toEqual(['behavior-animation:animation'])
  })
})
