import type { Object3D } from 'three'
import type {
  BehaviorEventType,
  PlaySoundBehaviorParams,
  BubbleBehaviorParams,
  DelayBehaviorParams,
  HideBehaviorParams,
  InfoBoardBehaviorParams,
  LanternBehaviorParams,
  LoadSceneBehaviorParams,
  MoveToBehaviorParams,
  SceneBehavior,
  SceneBehaviorMap,
  ShowAlertBehaviorParams,
  ShowBehaviorParams,
  SpawnPrefabBehaviorParams,
  PlayParticleEffectBehaviorParams,
  StopParticleEffectBehaviorParams,
  BurstParticleEffectBehaviorParams,
  RuntimePrefabInitializationMode,
  RuntimePrefabPlacementOptions,
  WatchBehaviorParams,
  WatchRestorePositionSource,
  ShowPurposeBehaviorButton,
  ShowPurposeBehaviorParams,
  TriggerBehaviorParams,
  PlayAnimationBehaviorParams,
  StopAnimationBehaviorParams,
  DriveBehaviorParams,
  ControlCharacterBehaviorParams,
  OffsetCameraBehaviorParams,
  RestoreCameraBehaviorParams,
  CameraShotBehaviorParams,
  SetCameraFromNodeBehaviorParams,
  SwitchControlNodeBehaviorParams,
  RestoreControlNodeBehaviorParams,
  CouponBehaviorParams,
  PunchBehaviorParams,
  InputBlockBehaviorParams,
  LockCharacterAndMoveBehaviorParams,
} from '../core'
import { normalizeControlNodeTransitionPreset, normalizeWatchRestorePositionSource } from '../core'
import { normalizeSetCameraFromNodeBehaviorParams } from './cameraNodeReferenceRuntime'
import {
  behaviorMapToList,
  cloneBehaviorList,
  ensureBehaviorParams,
  normalizePunchBehaviorParams,
} from './definitions'

export type BehaviorTriggerContext = {
  pointerEvent?: PointerEvent | MouseEvent | TouchEvent
  intersection?: {
    object: Object3D
    point: { x: number; y: number; z: number }
  }
  payload?: Record<string, unknown>
}

export type BehaviorSequenceStatus = 'success' | 'failure' | 'aborted'

export const PROXIMITY_MIN_DISTANCE = 3
export const PROXIMITY_RADIUS_SCALE = 1.25
export const PROXIMITY_EXIT_PADDING = 0.75
export const DEFAULT_OBJECT_RADIUS = 1.2

export type BehaviorRuntimeEvent =
  | {
      type: 'delay'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      seconds: number
      token: string
    }
  | {
      type: 'move-to'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      kinetics: boolean
      token: string
    }
  | {
      type: 'spawn-prefab'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      assetId: string
      targetNodeId: string | null
      initializationMode: RuntimePrefabInitializationMode
      placement: RuntimePrefabPlacementOptions
    }
  | {
      type: 'play-particle-effect'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      componentId: string | null
      restart: boolean
    }
  | {
      type: 'stop-particle-effect'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      componentId: string | null
      softStop: boolean
    }
  | {
      type: 'burst-particle-effect'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      componentId: string | null
      emitterId: string | null
      count: number | null
    }
  | {
      type: 'show-alert'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      params: ShowAlertBehaviorParams
      token: string
    }
  | {
      type: 'show-info-board'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      params: InfoBoardBehaviorParams
    }
  | {
      type: 'hide-info-board'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
    }
  | {
      type: 'show-bubble'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      params: BubbleBehaviorParams
      token: string
    }
  | {
      type: 'play-sound'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string | null
      params: PlaySoundBehaviorParams
      token?: string
    }
  | {
      type: 'watch-node'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string | null
      caging: boolean
      restorePositionSource: WatchRestorePositionSource
      token: string
    }
  | {
      type: 'show-purpose-controls'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      buttons: ShowPurposeBehaviorButton[]
    }
  | {
      type: 'hide-purpose-controls'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
    }
  | {
      type: 'lantern'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      params: LanternBehaviorParams
      token: string
    }
  | {
      type: 'set-visibility'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      visible: boolean
    }
  | {
      type: 'look-level'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      token: string
    }
  | {
      type: 'load-scene'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      sceneId: string
      pushToStack: boolean
    }
  | {
      type: 'exit-scene'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
    }
  | {
      type: 'trigger-behavior'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      targetSequenceId: string | null
    }
  | {
      type: 'play-animation'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      clipName: string | null
      loop: boolean
      waitForCompletion: boolean
      holdCharacterPose?: boolean
      poseAnchorNodeId?: string | null
      poseExitAnchorNodeId?: string | null
      poseOffset?: { x: number; y: number; z: number }
      token?: string
    }
  | {
      type: 'stop-animation'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
    }
  | {
      type: 'vehicle-drive'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      seatNodeId: string | null
      token: string
    }
  | {
      type: 'character-control'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      token: string
    }
  | {
      type: 'camera-offset'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      cameraFollowDistance: number
      cameraFollowHeight: number
      cameraFront: boolean
      token: string
    }
  | {
      type: 'camera-restore'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      token: string
    }
  | {
      type: 'camera-shot'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      params: CameraShotBehaviorParams
      token?: string
    }
  | {
      type: 'set-camera-from-node'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetNodeId: string
      token: string
    }
  | {
      type: 'control-node-switch'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      targetType: SwitchControlNodeBehaviorParams['targetType']
      prefabAssetId: string | null
      transitionPreset: SwitchControlNodeBehaviorParams['transitionPreset']
      token: string
    }
  | {
      type: 'control-node-restore'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      transitionPreset: RestoreControlNodeBehaviorParams['transitionPreset']
      token: string
    }
  | {
      type: 'character-release'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
    }
  | {
      type: 'vehicle-show-cockpit'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
    }
  | {
      type: 'vehicle-hide-cockpit'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
    }
  | {
      type: 'vehicle-debus'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
    }
  | {
      type: 'punch'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      celebrationEffectId: PunchBehaviorParams['celebrationEffectId']
      celebrationOnlyFirst: boolean
      showSuccessPrompt: boolean
      repeatSuccessPrompt: boolean
      successPromptDurationSeconds: number
      punchedAt: string
    }
  | {
      type: 'coupon'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      eventId: string
      eventName: string
      triggeredAt: string
    }
  | {
      type: 'block-input'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      durationSeconds: number
    }
  | {
      type: 'lock-character-and-move'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string
      durationSeconds: number
      targetNodeId: string | null
      releaseAnimationTargetNodeId: string | null
      token: string
    }
  | {
      type: 'sequence-complete'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string | null
      status: BehaviorSequenceStatus
      message?: string
    }
  | {
      type: 'sequence-error'
      nodeId: string
      action: BehaviorEventType
      sequenceId: string
      behaviorSequenceId: string
      behaviorId: string | null
      message: string
    }

export type BehaviorEventResolution =
  | { type: 'continue' }
  | { type: 'abort'; message?: string }
  | { type: 'fail'; message?: string }

type BehaviorSequenceGroup = {
  sequenceId: string
  steps: SceneBehavior[]
}

type BehaviorRegistry = Partial<Record<BehaviorEventType, BehaviorSequenceGroup[]>>

type RegistryEntry = {
  nodeId: string
  behaviors: BehaviorRegistry
  object: Object3D | null
  visible: boolean
}

type BehaviorSequenceState = {
  id: string
  nodeId: string
  action: BehaviorEventType
  behaviorSequenceId: string
  steps: SceneBehavior[]
  index: number
  status: 'running' | 'waiting' | 'done'
}

type PendingTokenState = {
  token: string
  sequenceId: string
  stepIndex: number
}

const registry = new Map<string, RegistryEntry>()
const sequences = new Map<string, BehaviorSequenceState>()
const pendingTokens = new Map<string, PendingTokenState>()

let sequenceCounter = 0
let tokenCounter = 0

export type BehaviorRuntimeListener = {
  onRegistryChanged?: (nodeId: string) => void
  onSequenceFinished?: (event: {
    sequenceId: string
    nodeId: string
    action: BehaviorEventType
    status: BehaviorSequenceStatus
  }) => void
}

const runtimeListeners = new Set<BehaviorRuntimeListener>()

function notifyRegistryChanged(nodeId: string): void {
  runtimeListeners.forEach((listener) => {
    try {
      listener.onRegistryChanged?.(nodeId)
    } catch {
      /* ignore listener errors */
    }
  })
}

export function addBehaviorRuntimeListener(listener: BehaviorRuntimeListener): void {
  runtimeListeners.add(listener)
}

export function removeBehaviorRuntimeListener(listener: BehaviorRuntimeListener): void {
  runtimeListeners.delete(listener)
}

type BehaviorCollection = SceneBehavior[] | SceneBehaviorMap | null | undefined

function toBehaviorList(input: BehaviorCollection): SceneBehavior[] {
  if (Array.isArray(input)) {
    return input
  }
  if (input && typeof input === 'object') {
    return behaviorMapToList(input)
  }
  return []
}

function buildBehaviorRegistry(list: SceneBehavior[] | null | undefined): BehaviorRegistry {
  if (!Array.isArray(list) || !list.length) {
    return {}
  }
  const registry: BehaviorRegistry = {}
  cloneBehaviorList(list).forEach((behavior) => {
    if (!behavior) {
      return
    }
    const action = behavior.action
    const sequenceId = behavior.sequenceId
    const groups = registry[action] ?? (registry[action] = [])
    let group = groups.find((entry) => entry.sequenceId === sequenceId)
    if (!group) {
      if (action !== 'perform' && groups.length) {
        const primary = groups[0]!
        primary.sequenceId = sequenceId
        primary.steps = []
        group = primary
      } else {
        group = { sequenceId, steps: [] }
        groups.push(group)
      }
    }
    if (!group) {
      return
    }
    group.steps.push({
      id: behavior.id,
      name: behavior.name,
      action,
      sequenceId,
      script: ensureBehaviorParams(behavior.script),
    })
  })
  ;(Object.keys(registry) as BehaviorEventType[]).forEach((action) => {
    const groups = registry[action]
    if (!groups) {
      delete registry[action]
      return
    }
    const nonEmpty = groups.filter((group) => group.steps.length)
    if (nonEmpty.length) {
      registry[action] = nonEmpty
    } else {
      delete registry[action]
    }
  })
  return registry
}

function createSequenceId(): string {
  sequenceCounter += 1
  return `seq_${Date.now()}_${sequenceCounter}`
}

function createToken(sequenceId: string, stepIndex: number): string {
  tokenCounter += 1
  return `tok_${sequenceId}_${stepIndex}_${tokenCounter}`
}

function cleanupPendingTokens(sequenceId: string): void {
  const toDelete: string[] = []
  pendingTokens.forEach((entry, key) => {
    if (entry.sequenceId === sequenceId) {
      toDelete.push(key)
    }
  })
  toDelete.forEach((key) => pendingTokens.delete(key))
}

function finalizeSequence(
  state: BehaviorSequenceState,
  status: BehaviorSequenceStatus,
  behaviorId: string | null,
  message?: string,
): BehaviorRuntimeEvent {
  state.status = 'done'
  sequences.delete(state.id)
  cleanupPendingTokens(state.id)
  runtimeListeners.forEach((listener) => {
    try {
      listener.onSequenceFinished?.({
        sequenceId: state.id,
        nodeId: state.nodeId,
        action: state.action,
        status,
      })
    } catch {
      /* ignore listener errors */
    }
  })
  return {
    type: 'sequence-complete',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId,
    status,
    message,
  }
}

function registerBehaviorSequence(
  nodeId: string,
  action: BehaviorEventType,
  behaviorSequenceId: string,
  steps: SceneBehavior[],
): BehaviorSequenceState {
  const sequence: BehaviorSequenceState = {
    id: createSequenceId(),
    nodeId,
    action,
    behaviorSequenceId,
    steps,
    index: 0,
    status: 'running',
  }
  sequences.set(sequence.id, sequence)
  return sequence
}

function createDelayEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as DelayBehaviorParams
  return {
    type: 'delay',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    seconds: Math.max(0, params.seconds ?? 0),
    token,
  }
}

function createMoveToEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as MoveToBehaviorParams
  const fallbackTarget = state.nodeId
  const candidate = typeof params?.targetNodeId === 'string' ? params.targetNodeId.trim() : ''
  const targetNodeId = candidate.length ? candidate : fallbackTarget
  return {
    type: 'move-to',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    kinetics: params?.kinetics === true,
    token,
  }
}

function createSpawnPrefabEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const params = behavior.script.params as SpawnPrefabBehaviorParams
  return {
    type: 'spawn-prefab',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    assetId: params.assetId ?? '',
    targetNodeId: params.targetNodeId ?? state.nodeId,
    initializationMode: params.initializationMode === 'render-only' ? 'render-only' : 'full',
    placement: params.placement ?? { alignment: 'origin', offset: null },
  }
}

function createShowAlertEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as ShowAlertBehaviorParams
  return {
    type: 'show-alert',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    params,
    token,
  }
}

function createShowBubbleEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as BubbleBehaviorParams
  return {
    type: 'show-bubble',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    params,
    token,
  }
}

function createShowInfoBoardEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const params = behavior.script.params as InfoBoardBehaviorParams
  return {
    type: 'show-info-board',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    params,
  }
}

function createHideInfoBoardEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  return {
    type: 'hide-info-board',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
  }
}

function createLanternEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as LanternBehaviorParams
  return {
    type: 'lantern',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    params,
    token,
  }
}

function createWatchEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as WatchBehaviorParams
  const targetNodeId = params.targetNodeId ?? state.nodeId
  const restorePositionSource = normalizeWatchRestorePositionSource(params.restorePositionSource)
  return {
    type: 'watch-node',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    caging: params.caging === true,
    restorePositionSource,
    token,
  }
}

function createShowPurposeEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const params = behavior.script.params as ShowPurposeBehaviorParams | undefined
  const buttons = Array.isArray(params?.buttons)
    ? params.buttons
        .map((button) => ({
          id: typeof button?.id === 'string' && button.id.trim().length ? button.id.trim() : '',
          targetNodeId: typeof button?.targetNodeId === 'string' && button.targetNodeId.trim().length
            ? button.targetNodeId.trim()
            : null,
          targetSequenceId: typeof button?.targetSequenceId === 'string' && button.targetSequenceId.trim().length
            ? button.targetSequenceId.trim()
            : null,
          label: typeof button?.label === 'string' ? button.label.trim() : '',
        }))
        .filter((button) => button.targetNodeId)
    : []
  return {
    type: 'show-purpose-controls',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    buttons,
  }
}

function createHidePurposeEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  return {
    type: 'hide-purpose-controls',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
  }
}

function createLookEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  return {
    type: 'look-level',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    token,
  }
}

function createLoadSceneEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const params = behavior.script.params as LoadSceneBehaviorParams
  return {
    type: 'load-scene',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    sceneId: params?.scene?.trim() ?? '',
    pushToStack: typeof params?.pushToStack === 'boolean' ? params.pushToStack : true,
  }
}

function createExitSceneEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  return {
    type: 'exit-scene',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
  }
}

function createVisibilityEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
  params: ShowBehaviorParams | HideBehaviorParams,
  visible: boolean,
): BehaviorRuntimeEvent {
  const fallbackTarget = state.nodeId
  const targetNodeId = params?.targetNodeId && params.targetNodeId.trim() ? params.targetNodeId : fallbackTarget
  return {
    type: 'set-visibility',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    visible,
  }
}

function createTriggerEvent(state: BehaviorSequenceState, behavior: SceneBehavior): BehaviorRuntimeEvent {
  const params = behavior.script.params as TriggerBehaviorParams | undefined
  const fallbackTarget = state.nodeId
  const targetNodeId = params?.targetNodeId && params.targetNodeId.trim().length ? params.targetNodeId : fallbackTarget
  const sequenceId = params?.sequenceId && params.sequenceId.trim().length ? params.sequenceId : null
  return {
    type: 'trigger-behavior',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    targetSequenceId: sequenceId,
  }
}

function createAnimationEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'play-animation' }> {
  const params = behavior.script.params as PlayAnimationBehaviorParams | undefined
  const fallbackTarget = state.nodeId
  const rawTargetNodeId = params?.targetNodeId && params.targetNodeId.trim().length ? params.targetNodeId : null
  const targetNodeId = rawTargetNodeId ?? fallbackTarget
  const clipName = params?.clipName && params.clipName.trim().length ? params.clipName.trim() : null
  const loop = Boolean(params?.loop)
  const waitForCompletion = loop ? false : Boolean(params?.waitForCompletion)
  const poseOffset = params?.poseOffset
  let token: string | undefined
  if (waitForCompletion) {
    token = createToken(state.id, state.index)
    pendingTokens.set(token, {
      token,
      sequenceId: state.id,
      stepIndex: state.index,
    })
    state.status = 'waiting'
  }
  return {
    type: 'play-animation',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    clipName,
    loop,
    waitForCompletion,
    holdCharacterPose: Boolean(params?.holdCharacterPose),
    poseAnchorNodeId: params?.poseAnchorNodeId?.trim() || null,
    poseExitAnchorNodeId: params?.poseExitAnchorNodeId?.trim() || null,
    poseOffset: {
      x: typeof poseOffset?.x === 'number' && Number.isFinite(poseOffset.x) ? poseOffset.x : 0,
      y: typeof poseOffset?.y === 'number' && Number.isFinite(poseOffset.y) ? poseOffset.y : 0,
      z: typeof poseOffset?.z === 'number' && Number.isFinite(poseOffset.z) ? poseOffset.z : 0,
    },
    token,
  }
}

function createPlayParticleEffectEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'play-particle-effect' }> {
  const params = behavior.script.params as Partial<PlayParticleEffectBehaviorParams> | undefined
  return {
    type: 'play-particle-effect',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId: typeof params?.targetNodeId === 'string' && params.targetNodeId.trim().length ? params.targetNodeId.trim() : state.nodeId,
    componentId: typeof params?.componentId === 'string' && params.componentId.trim().length ? params.componentId.trim() : null,
    restart: params?.restart === true,
  }
}

function createStopParticleEffectEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'stop-particle-effect' }> {
  const params = behavior.script.params as Partial<StopParticleEffectBehaviorParams> | undefined
  return {
    type: 'stop-particle-effect',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId: typeof params?.targetNodeId === 'string' && params.targetNodeId.trim().length ? params.targetNodeId.trim() : state.nodeId,
    componentId: typeof params?.componentId === 'string' && params.componentId.trim().length ? params.componentId.trim() : null,
    softStop: params?.softStop !== false,
  }
}

function createBurstParticleEffectEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'burst-particle-effect' }> {
  const params = behavior.script.params as Partial<BurstParticleEffectBehaviorParams> | undefined
  return {
    type: 'burst-particle-effect',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId: typeof params?.targetNodeId === 'string' && params.targetNodeId.trim().length ? params.targetNodeId.trim() : state.nodeId,
    componentId: typeof params?.componentId === 'string' && params.componentId.trim().length ? params.componentId.trim() : null,
    emitterId: typeof params?.emitterId === 'string' && params.emitterId.trim().length ? params.emitterId.trim() : null,
    count: typeof params?.count === 'number' && Number.isFinite(params.count) ? Math.max(0, Math.trunc(params.count)) : null,
  }
}

function createStopAnimationEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'stop-animation' }> {
  const params = behavior.script.params as StopAnimationBehaviorParams | undefined
  const fallbackTarget = state.nodeId
  const targetNodeId = params?.targetNodeId && params.targetNodeId.trim().length ? params.targetNodeId.trim() : fallbackTarget
  return {
    type: 'stop-animation',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
  }
}

function createPlaySoundEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'play-sound' }> {
  const params = behavior.script.params as PlaySoundBehaviorParams | undefined
  const normalizedParams = ensureBehaviorParams({
    type: 'playSound',
    params: (params ?? {}) as PlaySoundBehaviorParams,
  } as SceneBehavior['script']) as Extract<SceneBehavior['script'], { type: 'playSound' }>
  const soundParams = normalizedParams.params
  const fallbackTarget = state.nodeId
  const rawTargetNodeId = soundParams.targetNodeId && soundParams.targetNodeId.trim().length
    ? soundParams.targetNodeId.trim()
    : null
  const targetNodeId = soundParams.spatial ? (rawTargetNodeId ?? fallbackTarget) : null
  const waitForCompletion = soundParams.command === 'play'
    && soundParams.playbackMode === 'once'
    && soundParams.waitForCompletion
  let token: string | undefined
  if (waitForCompletion) {
    token = createToken(state.id, state.index)
    pendingTokens.set(token, {
      token,
      sequenceId: state.id,
      stepIndex: state.index,
    })
    state.status = 'waiting'
  }
  return {
    type: 'play-sound',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    params: soundParams,
    token,
  }
}

function createDriveVehicleEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'vehicle-drive' }> {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as DriveBehaviorParams | undefined
  const fallbackTarget = state.nodeId
  const targetNodeId = params?.targetNodeId && params.targetNodeId.trim().length ? params.targetNodeId : fallbackTarget
  const seatNodeId = params?.seatNodeId && params.seatNodeId.trim().length ? params.seatNodeId.trim() : null
  return {
    type: 'vehicle-drive',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    seatNodeId,
    token,
  }
}

function createControlCharacterEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'character-control' }> {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as ControlCharacterBehaviorParams | undefined
  const fallbackTarget = state.nodeId
  const targetNodeId = params?.targetNodeId && params.targetNodeId.trim().length ? params.targetNodeId.trim() : fallbackTarget
  return {
    type: 'character-control',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    token,
  }
}

function createCameraOffsetEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'camera-offset' }> {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as Partial<OffsetCameraBehaviorParams> | undefined
  const fallbackTarget = state.nodeId
  const targetNodeId = params?.targetNodeId && params.targetNodeId.trim().length ? params.targetNodeId.trim() : fallbackTarget
  return {
    type: 'camera-offset',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    cameraFollowDistance: typeof params?.cameraFollowDistance === 'number' && Number.isFinite(params.cameraFollowDistance)
      ? Math.max(0.1, params.cameraFollowDistance)
      : 4.2,
    cameraFollowHeight: typeof params?.cameraFollowHeight === 'number' && Number.isFinite(params.cameraFollowHeight)
      ? Math.max(0, params.cameraFollowHeight)
      : 3.2,
    cameraFront: params?.cameraFront === true,
    token,
  }
}

function createCameraRestoreEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'camera-restore' }> {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as Partial<RestoreCameraBehaviorParams> | undefined
  const fallbackTarget = state.nodeId
  const targetNodeId = params?.targetNodeId && params.targetNodeId.trim().length ? params.targetNodeId.trim() : fallbackTarget
  return {
    type: 'camera-restore',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId,
    token,
  }
}

function createCameraShotEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'camera-shot' }> {
  const params = behavior.script.params as CameraShotBehaviorParams
  const waitForCompletion = params.waitForCompletion !== false
  let token: string | undefined
  if (waitForCompletion) {
    token = createToken(state.id, state.index)
    pendingTokens.set(token, {
      token,
      sequenceId: state.id,
      stepIndex: state.index,
    })
    state.status = 'waiting'
  }
  return {
    type: 'camera-shot',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    params,
    token,
  }
}

function createSetCameraFromNodeEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'set-camera-from-node' }> {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = normalizeSetCameraFromNodeBehaviorParams(
    behavior.script.params as Partial<SetCameraFromNodeBehaviorParams> | undefined,
  )
  return {
    type: 'set-camera-from-node',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetNodeId: params.targetNodeId ?? state.nodeId,
    token,
  }
}

function createSwitchControlNodeEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'control-node-switch' }> {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, { token, sequenceId: state.id, stepIndex: state.index })
  state.status = 'waiting'
  const params = behavior.script.params as Partial<SwitchControlNodeBehaviorParams> | undefined
  const targetType = params?.targetType === 'character' || params?.targetType === 'ship' || params?.targetType === 'aircraft'
    ? params.targetType
    : 'vehicle'
  return {
    type: 'control-node-switch',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    targetType,
    prefabAssetId: typeof params?.prefabAssetId === 'string' && params.prefabAssetId.trim().length
      ? params.prefabAssetId.trim()
      : null,
    transitionPreset: normalizeControlNodeTransitionPreset(params?.transitionPreset),
    token,
  }
}

function createRestoreControlNodeEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'control-node-restore' }> {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, { token, sequenceId: state.id, stepIndex: state.index })
  state.status = 'waiting'
  return {
    type: 'control-node-restore',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    transitionPreset: normalizeControlNodeTransitionPreset((behavior.script.params as Partial<RestoreControlNodeBehaviorParams> | undefined)?.transitionPreset),
    token,
  }
}

function createReleaseCharacterEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'character-release' }> {
  void behavior
  return {
    type: 'character-release',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
  }
}

function createDebusVehicleEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'vehicle-debus' }> {
  return {
    type: 'vehicle-debus',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
  }
}

function createShowCockpitEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'vehicle-show-cockpit' }> {
  return {
    type: 'vehicle-show-cockpit',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
  }
}

function createHideCockpitEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'vehicle-hide-cockpit' }> {
  return {
    type: 'vehicle-hide-cockpit',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
  }
}

function createPunchEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'punch' }> {
  const params = behavior.script.params as Partial<PunchBehaviorParams> | undefined
  const celebration = normalizePunchBehaviorParams(params)
  return {
    type: 'punch',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    celebrationEffectId: celebration.celebrationEffectId,
    celebrationOnlyFirst: celebration.celebrationOnlyFirst,
    showSuccessPrompt: celebration.showSuccessPrompt,
    repeatSuccessPrompt: celebration.repeatSuccessPrompt,
    successPromptDurationSeconds: celebration.successPromptDurationSeconds,
    punchedAt: new Date().toISOString(),
  }
}

function createCouponEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'coupon' }> {
  const params = behavior.script.params as Partial<CouponBehaviorParams> | undefined
  return {
    type: 'coupon',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    eventId: typeof params?.eventId === 'string' && params.eventId.trim().length
      ? params.eventId.trim()
      : behavior.id,
    eventName: typeof params?.eventName === 'string' ? params.eventName.trim() : '',
    triggeredAt: new Date().toISOString(),
  }
}

function createInputBlockEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'block-input' }> {
  const params = behavior.script.params as Partial<InputBlockBehaviorParams> | undefined
  return {
    type: 'block-input',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    durationSeconds: Math.max(0, params?.durationSeconds ?? 0),
  }
}

function createLockCharacterAndMoveEvent(
  state: BehaviorSequenceState,
  behavior: SceneBehavior,
): Extract<BehaviorRuntimeEvent, { type: 'lock-character-and-move' }> {
  const token = createToken(state.id, state.index)
  pendingTokens.set(token, {
    token,
    sequenceId: state.id,
    stepIndex: state.index,
  })
  state.status = 'waiting'
  const params = behavior.script.params as Partial<LockCharacterAndMoveBehaviorParams> | undefined
  return {
    type: 'lock-character-and-move',
    nodeId: state.nodeId,
    action: state.action,
    sequenceId: state.id,
    behaviorSequenceId: state.behaviorSequenceId,
    behaviorId: behavior.id,
    durationSeconds: Math.max(0, params?.durationSeconds ?? 0),
    targetNodeId: typeof params?.targetNodeId === 'string' && params.targetNodeId.trim().length
      ? params.targetNodeId.trim()
      : null,
    releaseAnimationTargetNodeId:
      typeof params?.releaseAnimationTargetNodeId === 'string'
      && params.releaseAnimationTargetNodeId.trim().length
        ? params.releaseAnimationTargetNodeId.trim()
        : null,
    token,
  }
}

function advanceSequence(state: BehaviorSequenceState): BehaviorRuntimeEvent[] {
  const events: BehaviorRuntimeEvent[] = []
  while (state.status === 'running' && state.index < state.steps.length) {
    const behavior = state.steps[state.index]
    if (!behavior) {
      events.push({
        type: 'sequence-error',
        nodeId: state.nodeId,
        action: state.action,
        sequenceId: state.id,
        behaviorSequenceId: state.behaviorSequenceId,
        behaviorId: null,
        message: 'Encountered missing behavior step.',
      })
      events.push(finalizeSequence(state, 'failure', null, 'Missing behavior step'))
      return events
    }
    const { script } = behavior
    switch (script.type) {
      case 'delay':
        events.push(createDelayEvent(state, behavior))
        return events
      case 'moveTo':
        events.push(createMoveToEvent(state, behavior))
        return events
      case 'spawnPrefab': {
        const params = script.params as SpawnPrefabBehaviorParams
        if (!params.assetId) {
          events.push({
            type: 'sequence-error',
            nodeId: state.nodeId,
            action: state.action,
            sequenceId: state.id,
            behaviorSequenceId: state.behaviorSequenceId,
            behaviorId: behavior.id,
            message: 'Spawn prefab behavior requires a prefab asset.',
          })
          events.push(finalizeSequence(state, 'failure', behavior.id, 'Missing prefab asset'))
          return events
        }
        events.push(createSpawnPrefabEvent(state, behavior))
        state.index += 1
        continue
      }
      case 'playParticleEffect':
        events.push(createPlayParticleEffectEvent(state, behavior))
        state.index += 1
        continue
      case 'stopParticleEffect':
        events.push(createStopParticleEffectEvent(state, behavior))
        state.index += 1
        continue
      case 'burstParticleEffect':
        events.push(createBurstParticleEffectEvent(state, behavior))
        state.index += 1
        continue
      case 'showAlert':
        events.push(createShowAlertEvent(state, behavior))
        return events
      case 'showInfoBoard':
        events.push(createShowInfoBoardEvent(state, behavior))
        state.index += 1
        continue
      case 'bubble':
        events.push(createShowBubbleEvent(state, behavior))
        return events
      case 'playSound': {
        const event = createPlaySoundEvent(state, behavior)
        events.push(event)
        if (event.token) {
          return events
        }
        state.index += 1
        continue
      }
      case 'lantern':
        events.push(createLanternEvent(state, behavior))
        return events
      case 'hideInfoBoard':
        events.push(createHideInfoBoardEvent(state, behavior))
        state.index += 1
        continue
      case 'watch':
        events.push(createWatchEvent(state, behavior))
        return events
      case 'showPurpose':
        events.push(createShowPurposeEvent(state, behavior))
        state.index += 1
        continue
      case 'hidePurpose':
        events.push(createHidePurposeEvent(state, behavior))
        state.index += 1
        continue
      case 'show': {
        const params = script.params as ShowBehaviorParams
        events.push(createVisibilityEvent(state, behavior, params, true))
        state.index += 1
        continue
      }
      case 'hide': {
        const params = script.params as HideBehaviorParams
        events.push(createVisibilityEvent(state, behavior, params, false))
        state.index += 1
        continue
      }
      case 'look':
        events.push(createLookEvent(state, behavior))
        return events
      case 'loadScene':
        events.push(createLoadSceneEvent(state, behavior))
        events.push(finalizeSequence(state, 'success', behavior.id))
        return events
      case 'exitScene':
        events.push(createExitSceneEvent(state, behavior))
        events.push(finalizeSequence(state, 'success', behavior.id))
        return events
      case 'trigger':
        events.push(createTriggerEvent(state, behavior))
        state.index += 1
        continue
      case 'playAnimation': {
        const event = createAnimationEvent(state, behavior)
        events.push(event)
        if (event.waitForCompletion) {
          return events
        }
        state.index += 1
        continue
      }
      case 'stopAnimation':
        events.push(createStopAnimationEvent(state, behavior))
        state.index += 1
        continue
      case 'showCockpit':
        events.push(createShowCockpitEvent(state, behavior))
        state.index += 1
        continue
      case 'hideCockpit':
        events.push(createHideCockpitEvent(state, behavior))
        state.index += 1
        continue
      case 'drive':
        events.push(createDriveVehicleEvent(state, behavior))
        return events
      case 'controlCharacter':
        events.push(createControlCharacterEvent(state, behavior))
        return events
      case 'offsetCamera':
        events.push(createCameraOffsetEvent(state, behavior))
        return events
      case 'restoreCamera':
        events.push(createCameraRestoreEvent(state, behavior))
        return events
      case 'cameraShot': {
        const event = createCameraShotEvent(state, behavior)
        events.push(event)
        if (event.token) {
          return events
        }
        state.index += 1
        continue
      }
      case 'setCameraFromNode':
        events.push(createSetCameraFromNodeEvent(state, behavior))
        return events
      case 'switchControlNode':
        events.push(createSwitchControlNodeEvent(state, behavior))
        return events
      case 'restoreControlNode':
        events.push(createRestoreControlNodeEvent(state, behavior))
        return events
      case 'releaseCharacter':
        events.push(createReleaseCharacterEvent(state, behavior))
        state.index += 1
        continue
      case 'debus':
        events.push(createDebusVehicleEvent(state, behavior))
        state.index += 1
        continue
      case 'punch':
        events.push(createPunchEvent(state, behavior))
        state.index += 1
        continue
      case 'coupon':
        events.push(createCouponEvent(state, behavior))
        state.index += 1
        continue
      case 'blockInput':
        events.push(createInputBlockEvent(state, behavior))
        state.index += 1
        continue
      case 'lockCharacterAndMove':
        events.push(createLockCharacterAndMoveEvent(state, behavior))
        return events
      default:
        break
    }
    state.index += 1
  }
  if (state.status === 'running') {
    events.push(finalizeSequence(state, 'success', null))
  }
  return events
}

function cancelSequencesForNode(nodeId: string): void {
  const affected = Array.from(sequences.values()).filter((sequence) => sequence.nodeId === nodeId)
  affected.forEach((sequence) => {
    const event = finalizeSequence(sequence, 'aborted', null, 'Behavior component updated')
    // No consumer is currently subscribed to these implicit cancellations, so we discard the event.
    void event
  })
}

export function resetBehaviorRuntime(): void {
  registry.clear()
  sequences.clear()
  pendingTokens.clear()
}

export function registerBehaviorComponent(
  nodeId: string,
  behaviors: BehaviorCollection = [],
  object: Object3D | null,
  options: { visible?: boolean } = {},
): void {
  cancelSequencesForNode(nodeId)
  registry.set(nodeId, {
    nodeId,
    behaviors: buildBehaviorRegistry(toBehaviorList(behaviors)),
    object,
    visible: options.visible ?? true,
  })
  notifyRegistryChanged(nodeId)
}

export function updateBehaviorComponent(nodeId: string, behaviors: BehaviorCollection): void {
  const entry = registry.get(nodeId)
  if (!entry) {
    registerBehaviorComponent(nodeId, behaviors, null)
    return
  }
  cancelSequencesForNode(nodeId)
  entry.behaviors = buildBehaviorRegistry(toBehaviorList(behaviors))
  notifyRegistryChanged(nodeId)
}

export function updateBehaviorObject(nodeId: string, object: Object3D | null): void {
  const entry = registry.get(nodeId)
  if (!entry) {
    return
  }
  entry.object = object
  if (object) {
    entry.visible = object.visible
  }
}

export function updateBehaviorVisibility(nodeId: string, visible: boolean): void {
  const entry = registry.get(nodeId)
  if (!entry) {
    return
  }
  entry.visible = visible
}

export function getBehaviorNodeVisible(nodeId: string): boolean {
  const entry = registry.get(nodeId)
  if (!entry) {
    return true
  }
  return entry.visible !== false
}

export function unregisterBehaviorComponent(nodeId: string): void {
  cancelSequencesForNode(nodeId)
  registry.delete(nodeId)
  notifyRegistryChanged(nodeId)
}

export function listInteractableObjects(): Object3D[] {
  const objects: Object3D[] = []
  registry.forEach((entry) => {
    if (entry.object && entry.visible !== false) {
      objects.push(entry.object)
    }
  })
  return objects
}

export function listRegisteredBehaviorActions(nodeId: string): BehaviorEventType[] {
  const entry = registry.get(nodeId)
  if (!entry) {
    return []
  }
  const actions: BehaviorEventType[] = []
  ;(Object.keys(entry.behaviors) as BehaviorEventType[]).forEach((action) => {
    const groups = entry.behaviors[action]
    if (groups?.some((group) => group.steps.length > 0)) {
      actions.push(action)
    }
  })
  return actions
}

export function triggerBehaviorAction(
  nodeId: string,
  action: BehaviorEventType,
  _context: BehaviorTriggerContext,
  options: { sequenceId?: string } = {},
): BehaviorRuntimeEvent[] {
  const entry = registry.get(nodeId)
  if (!entry) {
    return []
  }
  const groups = entry.behaviors[action]
  if (!groups || !groups.length) {
    return []
  }
  const targetSequence = options.sequenceId
    ? groups.find((group) => group.sequenceId === options.sequenceId)
    : groups[0]
  if (!targetSequence || !targetSequence.steps.length) {
    return []
  }
  const sequence = registerBehaviorSequence(
    nodeId,
    action,
    targetSequence.sequenceId,
    cloneBehaviorList(targetSequence.steps),
  )
  return advanceSequence(sequence)
}

export function resolveBehaviorEvent(token: string, resolution: BehaviorEventResolution): BehaviorRuntimeEvent[] {
  const pending = pendingTokens.get(token)
  if (!pending) {
    return []
  }
  pendingTokens.delete(token)
  const state = sequences.get(pending.sequenceId)
  if (!state || state.status !== 'waiting' || state.index !== pending.stepIndex) {
    return []
  }
  const currentBehavior = state.steps[state.index]
  if (!currentBehavior) {
    return []
  }
  if (resolution.type === 'abort') {
    return [finalizeSequence(state, 'aborted', currentBehavior.id || null, resolution.message)]
  }
  if (resolution.type === 'fail') {
    return [finalizeSequence(state, 'failure', currentBehavior.id || null, resolution.message)]
  }
  state.status = 'running'
  state.index += 1
  return advanceSequence(state)
}

export function hasRegisteredBehaviors(): boolean {
  for (const entry of registry.values()) {
    const hasBehaviors = Object.values(entry.behaviors).some((groups) =>
      groups?.some((group) => group.steps.length > 0),
    )
    if (hasBehaviors && entry.object) {
      return true
    }
  }
  return false
}
