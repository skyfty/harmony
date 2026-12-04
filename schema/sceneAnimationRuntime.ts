import * as THREE from 'three'
import {
  collectAnimationClips,
  mergeAnimationClipsWithExternalPrecedence,
  findAnimationClipByName,
  sanitizeAnimationClipName,
} from './runtimeAnimationCatalog'

export interface AnimationRuntimeRegistration {
  nodeId: string
  sourceNodeId: string
  runtimeObject: THREE.Object3D | null
  /**
   * 外部动画资产的 clip。同名 clip 会覆盖模型内置动画（外部优先）；
   * 没有外部 clip 时完全使用内置动画。
   */
  externalClips?: THREE.AnimationClip[]
  defaultClipName: string | null
  autoplay: boolean
  loop: boolean
  timeScale: number
}

export interface AnimationPlaybackOptions {
  loop?: boolean
  timeScale?: number
  /** Cross-fade from the currently active action instead of hard-cutting. */
  fadeSeconds?: number
  /** Keep normalized progress when changing between locomotion clips. */
  syncPhase?: boolean
}

export interface AnimationRuntimePresentation {
  clipName: string | null
  time: number
  duration: number
  loop: boolean
  timeScale: number
  normalizedTime: number | null
}

type AnimationRuntimeController = {
  nodeId: string
  sourceNodeId: string
  runtimeObject: THREE.Object3D
  mixer: THREE.AnimationMixer
  clips: THREE.AnimationClip[]
  defaultClipName: string | null
  autoplay: boolean
  defaultLoop: boolean
  defaultTimeScale: number
  activeAction: THREE.AnimationAction | null
  activeClipName: string | null
  activeLoop: boolean
  activeTimeScale: number
  fadeOutActions: Map<THREE.AnimationAction, number>
  externalClipSignature: string | null
  skippedClipLogKeys: Set<string>
}

function collectRuntimeNodeNames(root: THREE.Object3D): Set<string> {
  // Runtime models can attach their skeleton after the animation controller
  // is created. Re-scan on each play attempt so retries can observe late bones.
  const names = new Set<string>()
  // 与 THREE.PropertyBinding 一致：目标节点可能是 mixer root 自身。
  if (typeof root?.name === 'string' && root.name.trim().length > 0) {
    names.add(root.name.trim())
  }
  root.traverse((object) => {
    const name = object?.name
    if (typeof name === 'string' && name.trim().length > 0) {
      names.add(name.trim())
    }
  })
  return names
}

/**
 * Returns every animation track that cannot resolve to a node in the supplied
 * runtime hierarchy. A bounded animation model can use this before its clips
 * are bound so incompatible retargeting is reported without mutating scene
 * state.
 */
export function findUnresolvedAnimationTrackTargets(
  root: THREE.Object3D,
  clip: THREE.AnimationClip,
): string[] {
  if (!root || !root.isObject3D || !clip) {
    return ['<invalid animation target>']
  }
  const tracks = Array.isArray(clip.tracks) ? clip.tracks : []
  if (!tracks.length) {
    return ['<clip has no tracks>']
  }
  const nodeNames = collectRuntimeNodeNames(root)
  const unresolved = new Set<string>()
  tracks.forEach((track) => {
    const rawName = typeof track?.name === 'string' ? track.name : ''
    if (!rawName) {
      unresolved.add('<empty track name>')
      return
    }
    const parsed = THREE.PropertyBinding.parseTrackName(rawName)
    // 空 nodeName 表示目标即 mixer root 本身。GLTF/FBX 骨骼动画通常都会写出节点名；
    // 只有 root 是可动画对象（SkinnedMesh 等）且存在对应 property 时才可能真正绑定，
    // 此处不额外放行，避免"以为能播"的假阳性。
    if (!parsed.nodeName) {
      unresolved.add(`<${rawName}: missing node name>`)
      return
    }
    if (!nodeNames.has(parsed.nodeName)) {
      unresolved.add(parsed.nodeName)
    }
  })
  return Array.from(unresolved)
}

export function isAnimationClipPlayableForRoot(
  root: THREE.Object3D,
  clip: THREE.AnimationClip,
): boolean {
  return findUnresolvedAnimationTrackTargets(root, clip).length === 0
}

function isAnimationClipPlayable(mixer: THREE.AnimationMixer, clip: THREE.AnimationClip): boolean {
  if (!mixer || !clip) {
    return false
  }
  const root = mixer.getRoot()
  if (!root || !(root as THREE.Object3D).isObject3D) {
    return false
  }
  return isAnimationClipPlayableForRoot(root as THREE.Object3D, clip)
}

function formatAnimationSkipMessage(nodeId: string, clipName: string | null): string {
  const name = clipName || '<未命名>'
  return `[AnimationRuntime] 节点 ${nodeId} 的动画 clip "${name}" 目标节点不在当前模型层级中，已跳过播放（真实模型加载/同步后会重试）`
}

function normalizeAnimationLoop(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') {
    return value
  }
  if (value === 1 || value === '1' || value === 'true') {
    return true
  }
  if (value === 0 || value === '0' || value === 'false') {
    return false
  }
  return fallback
}

function normalizeAnimationTimeScale(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(numeric) ? numeric : fallback
}

function playAnimationClip(
  mixer: THREE.AnimationMixer,
  clip: THREE.AnimationClip,
  options: AnimationPlaybackOptions = {},
  playbackGuard?: { nodeId: string; skippedClipLogKeys: Set<string> },
): THREE.AnimationAction | null {
  if (!isAnimationClipPlayable(mixer, clip)) {
    const key = `${sanitizeAnimationClipName(clip.name) ?? clip.uuid}`
    if (playbackGuard && !playbackGuard.skippedClipLogKeys.has(key)) {
      playbackGuard.skippedClipLogKeys.add(key)
      console.warn(formatAnimationSkipMessage(playbackGuard.nodeId, sanitizeAnimationClipName(clip.name)))
    }
    return null
  }
  const action = mixer.clipAction(clip)
  action.reset()
  action.enabled = true
  if (options.loop) {
    action.setLoop(THREE.LoopRepeat, Number.POSITIVE_INFINITY)
    action.clampWhenFinished = false
  } else {
    action.setLoop(THREE.LoopOnce, 0)
    action.clampWhenFinished = true
  }
  action.timeScale = normalizeAnimationTimeScale(options.timeScale, 1)
  action.play()
  return action
}

export class SceneAnimationRuntimeManager {
  private readonly controllers = new Map<string, AnimationRuntimeController>()

  get(nodeId: string): Readonly<AnimationRuntimeController> | null {
    return this.controllers.get(nodeId) ?? null
  }

  /** Number of registered node animation controllers; lets hosts skip idle frames. */
  get size(): number {
    return this.controllers.size
  }

  has(nodeId: string): boolean {
    return this.controllers.has(nodeId)
  }

  listMixers(): THREE.AnimationMixer[] {
    return Array.from(this.controllers.values(), (controller) => controller.mixer)
  }

  reset(): void {
    this.controllers.forEach((controller) => {
      try {
        controller.mixer.stopAllAction()
      } catch {
        /* ignore */
      }
      controller.fadeOutActions.clear()
    })
    this.controllers.clear()
  }

  unregister(nodeId: string): void {
    const controller = this.controllers.get(nodeId)
    if (!controller) {
      return
    }
    try {
      controller.mixer.stopAllAction()
    } catch {
      /* ignore */
    }
    controller.fadeOutActions.clear()
    this.controllers.delete(nodeId)
  }

  retainNodeIds(nodeIds: Iterable<string>): string[] {
    const retained = new Set(nodeIds)
    const removedNodeIds: string[] = []
    this.controllers.forEach((_controller, nodeId) => {
      if (!retained.has(nodeId)) {
        removedNodeIds.push(nodeId)
      }
    })
    removedNodeIds.forEach((nodeId) => this.unregister(nodeId))
    return removedNodeIds
  }

  sync(registration: AnimationRuntimeRegistration): void {
    const builtInClips = registration.runtimeObject ? collectAnimationClips(registration.runtimeObject) : []
    const externalClips = Array.isArray(registration.externalClips)
      ? registration.externalClips.filter((clip): clip is THREE.AnimationClip => Boolean(clip))
      : []
    const clips = mergeAnimationClipsWithExternalPrecedence(builtInClips, externalClips)
    const nextExternalClipSignature = externalClips
      .map((clip) => sanitizeAnimationClipName(clip.name) ?? clip.uuid)
      .join('\u0001')
    if (!registration.runtimeObject || !clips.length) {
      this.unregister(registration.nodeId)
      return
    }

    const existing = this.controllers.get(registration.nodeId) ?? null
    const nextDefaultClipName = sanitizeAnimationClipName(registration.defaultClipName)
    const nextDefaultLoop = normalizeAnimationLoop(registration.loop, true)
    const nextDefaultTimeScale = normalizeAnimationTimeScale(registration.timeScale, 1)

    if (
      existing
      && existing.runtimeObject === registration.runtimeObject
      && existing.sourceNodeId === registration.sourceNodeId
      && existing.externalClipSignature === nextExternalClipSignature
    ) {
      try {
        existing.mixer.stopAllAction()
      } catch {
        /* ignore */
      }
      existing.clips = clips
      existing.defaultClipName = nextDefaultClipName
      existing.autoplay = registration.autoplay
      existing.defaultLoop = nextDefaultLoop
      existing.defaultTimeScale = nextDefaultTimeScale
      existing.activeAction = null
      existing.activeClipName = null
      existing.activeLoop = false
      existing.activeTimeScale = 1
      existing.fadeOutActions.clear()
      this.restoreDefaultNodeAnimation(registration.nodeId)
      return
    }

    this.unregister(registration.nodeId)

    const mixer = new THREE.AnimationMixer(registration.runtimeObject)
    const controller: AnimationRuntimeController = {
      nodeId: registration.nodeId,
      sourceNodeId: registration.sourceNodeId,
      runtimeObject: registration.runtimeObject,
      mixer,
      clips,
      defaultClipName: nextDefaultClipName,
      autoplay: registration.autoplay,
      defaultLoop: nextDefaultLoop,
      defaultTimeScale: nextDefaultTimeScale,
      activeAction: null,
      activeClipName: null,
      activeLoop: false,
      activeTimeScale: 1,
      fadeOutActions: new Map(),
      externalClipSignature: nextExternalClipSignature,
      skippedClipLogKeys: new Set<string>(),
    }
    this.controllers.set(registration.nodeId, controller)
    this.restoreDefaultNodeAnimation(registration.nodeId)
  }

  update(deltaSeconds: number): void {
    this.controllers.forEach((controller) => {
      controller.mixer.update(deltaSeconds)
      controller.fadeOutActions.forEach((remainingSeconds, action) => {
        const nextRemaining = remainingSeconds - Math.max(0, deltaSeconds)
        if (nextRemaining <= 0) {
          action.stop()
          controller.fadeOutActions.delete(action)
        } else {
          controller.fadeOutActions.set(action, nextRemaining)
        }
      })
    })
  }

  resolveClip(nodeId: string, requestedClipName: string | null | undefined): THREE.AnimationClip | null {
    const controller = this.controllers.get(nodeId)
    if (!controller) {
      return null
    }
    const requested = findAnimationClipByName(controller.clips, requestedClipName)
    if (requested) {
      return requested
    }
    const defaultClip = findAnimationClipByName(controller.clips, controller.defaultClipName)
    if (defaultClip) {
      return defaultClip
    }
    return controller.clips[0] ?? null
  }

  playNodeAnimation(
    nodeId: string,
    requestedClipName: string | null | undefined,
    options: AnimationPlaybackOptions = {},
  ): THREE.AnimationAction | null {
    const controller = this.controllers.get(nodeId)
    if (!controller) {
      return null
    }
    const clip = this.resolveClip(nodeId, requestedClipName)
    if (!clip) {
      return null
    }
    if (!isAnimationClipPlayable(controller.mixer, clip)) {
      const key = `${sanitizeAnimationClipName(clip.name) ?? clip.uuid}`
      if (!controller.skippedClipLogKeys.has(key)) {
        controller.skippedClipLogKeys.add(key)
        const root = controller.mixer.getRoot() as THREE.Object3D
        const unresolvedTargets = findUnresolvedAnimationTrackTargets(root, clip)
        console.warn(`${formatAnimationSkipMessage(nodeId, sanitizeAnimationClipName(clip.name))} ${JSON.stringify({
          unresolvedTargets: unresolvedTargets.slice(0, 12),
          availableTargets: Array.from(collectRuntimeNodeNames(root)).slice(0, 24),
        })}`)
      }
      return null
    }
    const previousAction = controller.activeAction
    const previousClip = previousAction?.getClip() ?? null
    const previousNormalizedTime = previousAction && previousClip && previousClip.duration > 1e-6
      ? previousAction.time / previousClip.duration
      : null
    const fadeSeconds = Number.isFinite(options.fadeSeconds)
      ? Math.max(0, options.fadeSeconds ?? 0)
      : 0
    if (fadeSeconds <= 0) {
      controller.mixer.stopAllAction()
      controller.fadeOutActions.clear()
    }
    const action = playAnimationClip(controller.mixer, clip, options, {
      nodeId,
      skippedClipLogKeys: controller.skippedClipLogKeys,
    })
    if (!action) {
      controller.activeAction = null
      controller.activeClipName = null
      controller.activeLoop = false
      controller.activeTimeScale = 1
      return null
    }
    controller.fadeOutActions.delete(action)
    if (
      options.syncPhase === true
      && previousNormalizedTime != null
      && Number.isFinite(previousNormalizedTime)
      && Number.isFinite(clip.duration)
      && clip.duration > 1e-6
    ) {
      action.time = THREE.MathUtils.euclideanModulo(previousNormalizedTime, 1) * clip.duration
    }
    if (previousAction && previousAction !== action && fadeSeconds > 0) {
      previousAction.crossFadeTo(action, fadeSeconds, false)
      controller.fadeOutActions.set(previousAction, fadeSeconds)
    }
    controller.activeAction = action
    controller.activeClipName = sanitizeAnimationClipName(clip.name)
    controller.activeLoop = Boolean(options.loop)
    controller.activeTimeScale = normalizeAnimationTimeScale(action.timeScale, 1)
    return action
  }

  setNodeAnimationTimeScale(
    nodeId: string,
    timeScale: number,
  ): boolean {
    const controller = this.controllers.get(nodeId)
    if (!controller?.activeAction || !Number.isFinite(timeScale)) {
      return false
    }
    const normalized = Math.max(0, timeScale)
    controller.activeAction.timeScale = normalized
    controller.activeTimeScale = normalized
    return true
  }

  stopNodeAnimation(nodeId: string, options: { restoreDefault?: boolean } = {}): void {
    const controller = this.controllers.get(nodeId)
    if (!controller) {
      return
    }
    try {
      controller.mixer.stopAllAction()
    } catch {
      /* ignore */
    }
    controller.fadeOutActions.clear()
    controller.activeAction = null
    controller.activeClipName = null
    controller.activeLoop = false
    controller.activeTimeScale = 1
    if (options.restoreDefault) {
      this.restoreDefaultNodeAnimation(nodeId)
    }
  }

  restoreDefaultNodeAnimation(
    nodeId: string,
    options: Pick<AnimationPlaybackOptions, 'fadeSeconds'> = {},
  ): THREE.AnimationAction | null {
    const controller = this.controllers.get(nodeId)
    if (!controller) {
      return null
    }
    if (!controller.autoplay) {
      this.stopNodeAnimation(nodeId)
      return null
    }
    const defaultClip = this.resolveClip(nodeId, controller.defaultClipName)
    if (!defaultClip) {
      this.stopNodeAnimation(nodeId)
      return null
    }
    return this.playNodeAnimation(nodeId, sanitizeAnimationClipName(defaultClip.name), {
      loop: controller.defaultLoop,
      timeScale: controller.defaultTimeScale,
      fadeSeconds: options.fadeSeconds,
    })
  }

  getPresentation(nodeId: string): AnimationRuntimePresentation | null {
    const controller = this.controllers.get(nodeId)
    const action = controller?.activeAction ?? null
    if (!controller) {
      return null
    }
    const clip = findAnimationClipByName(controller.clips, controller.activeClipName)
      ?? action?.getClip()
      ?? findAnimationClipByName(controller.clips, controller.defaultClipName)
      ?? controller.clips[0]
      ?? null
    if (!clip) {
      return null
    }
    const duration = Number.isFinite(clip.duration) && clip.duration > 0 ? clip.duration : 0
    const time = action && Number.isFinite(action.time) ? action.time : 0
    const timeScale = action && Number.isFinite(action.timeScale) ? action.timeScale : controller.activeTimeScale
    return {
      clipName: sanitizeAnimationClipName(clip.name),
      time,
      duration,
      loop: action ? controller.activeLoop : controller.defaultLoop,
      timeScale,
      normalizedTime: duration > 0 ? time / duration : null,
    }
  }
}
