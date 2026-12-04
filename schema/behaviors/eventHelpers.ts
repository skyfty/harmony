import type * as THREE from 'three'
import type { BehaviorEventResolution, BehaviorRuntimeEvent } from './runtime'

export type ApplyBehaviorVisibilityChangeDeps = {
	getObject: (nodeId: string) => THREE.Object3D | null | undefined
	getNode: (nodeId: string) => { visible?: boolean | null } | null | undefined
	syncObject: (object: THREE.Object3D) => void
	updateBehaviorVisibility: (nodeId: string, visible: boolean) => void
}

export function applyBehaviorVisibilityChange(
	nodeId: string,
	visible: boolean,
	deps: ApplyBehaviorVisibilityChangeDeps,
): void {
	const object = deps.getObject(nodeId)
	if (object) {
		object.visible = visible
		deps.syncObject(object)
	}
	const node = deps.getNode(nodeId)
	if (node) {
		node.visible = visible
	}
	deps.updateBehaviorVisibility(nodeId, visible)
}

export type DispatchPerformBehaviorEventDeps = {
	warnMissingTarget: (message: string) => void
	triggerBehaviorAction: (
		nodeId: string,
		action: 'perform',
		context: { payload: { sourceNodeId: string } },
		options?: { sequenceId?: string },
	) => BehaviorRuntimeEvent[]
	processBehaviorEvents: (events: BehaviorRuntimeEvent[]) => void
}

export function dispatchPerformBehaviorEvent(
	event: Extract<BehaviorRuntimeEvent, { type: 'trigger-behavior' }>,
	deps: DispatchPerformBehaviorEventDeps,
): void {
	const targetNodeId = event.targetNodeId || event.nodeId
	if (!targetNodeId) {
		deps.warnMissingTarget('缺少目标节点')
		return
	}
	const sequenceId = event.targetSequenceId && event.targetSequenceId.trim().length ? event.targetSequenceId : undefined
	const followUps = deps.triggerBehaviorAction(
		targetNodeId,
		'perform',
		{
			payload: {
				sourceNodeId: event.nodeId,
			},
		},
		sequenceId ? { sequenceId } : {},
	)
	deps.processBehaviorEvents(followUps)
}

export type HandleBehaviorDelayEventDeps<TTimer> = {
	activeBehaviorDelayTimers: Map<string, TTimer>
	clearDelayTimer: (token: string) => void
	resolveBehaviorToken: (token: string, resolution: BehaviorEventResolution) => void
	scheduleTimeout: (callback: () => void, delayMs: number) => TTimer
}

export function handleBehaviorDelayEvent<TTimer>(
	event: Extract<BehaviorRuntimeEvent, { type: 'delay' }>,
	deps: HandleBehaviorDelayEventDeps<TTimer>,
): void {
	deps.clearDelayTimer(event.token)
	const durationMs = Math.max(0, event.seconds) * 1000
	const handle = deps.scheduleTimeout(() => {
		deps.activeBehaviorDelayTimers.delete(event.token)
		deps.resolveBehaviorToken(event.token, { type: 'continue' })
	}, durationMs)
	deps.activeBehaviorDelayTimers.set(event.token, handle)
}

export type HandleBehaviorStopAnimationEventDeps = {
	isCharacterControllerAnimationNode: (nodeId: string) => boolean
	getBehaviorOverrideTokens: (nodeId: string) => string[]
	stopBehaviorAnimation: (token: string) => void
	scheduleCharacterControllerAnimationResync: (nodeId: string) => void
	stopNodeAnimation: (nodeId: string, options: { restoreDefault: boolean }) => void
}

function buildBehaviorAnimationPlaybackToken(targetNodeId: string): string {
	return `behavior-animation:${targetNodeId}`
}

export function handleBehaviorStopAnimationEvent(
	event: Extract<BehaviorRuntimeEvent, { type: 'stop-animation' }>,
	deps: HandleBehaviorStopAnimationEventDeps,
): void {
	const targetNodeId = event.targetNodeId || event.nodeId
	if (!targetNodeId) {
		return
	}
	deps.stopBehaviorAnimation(buildBehaviorAnimationPlaybackToken(targetNodeId))
	if (deps.isCharacterControllerAnimationNode(targetNodeId)) {
		const overrideTokens = deps.getBehaviorOverrideTokens(targetNodeId)
		if (overrideTokens.length) {
			overrideTokens.forEach((token) => {
				deps.stopBehaviorAnimation(token)
			})
		} else {
			deps.scheduleCharacterControllerAnimationResync(targetNodeId)
		}
		deps.stopNodeAnimation(targetNodeId, { restoreDefault: false })
		return
	}
	deps.stopNodeAnimation(targetNodeId, { restoreDefault: true })
}

export type HandleBehaviorPlayAnimationEventDeps<TRetryHandle = ReturnType<typeof setTimeout>> = {
	getController: (nodeId: string) => { mixer: THREE.AnimationMixer } | null | undefined
	resolveClip: (nodeId: string, clipName: string | null) => THREE.AnimationClip | null | undefined
	rebindAnimationController?: (nodeId: string, clipName: string | null) => void
	playNodeAnimation: (
		nodeId: string,
		clipName: string | null,
		options: { loop: boolean },
	) => THREE.AnimationAction | null
	stopBehaviorAnimation: (token: string) => void
	isCharacterControllerAnimationNode: (nodeId: string) => boolean
	acquireCharacterControllerBehaviorOverride: (
		nodeId: string,
		token: string | undefined,
		options?: { deferMovementInterruptUntilNeutral?: boolean },
	) => void
	releaseCharacterControllerBehaviorOverride: (token: string) => void
	acquireCharacterPoseLock?: (
		nodeId: string,
		token: string,
		anchorNodeId: string | null,
		poseOffset: { x: number; y: number; z: number },
		exitAnchorNodeId: string | null,
	) => boolean
	releaseCharacterPoseLock?: (token: string) => void
	restartDefaultAnimation: (nodeId: string) => void
	resolveBehaviorToken: (token: string, resolution: BehaviorEventResolution) => void
	activeBehaviorAnimations: Map<string, () => void>
	warnNoTarget: () => void
	warnTargetUnavailable: (targetNodeId: string) => void
	warnClipNotFound: (targetNodeId: string, clipName: string | null) => void
	warnFailedToStart: () => void
	warnFailedToStop: (error: unknown) => void
	warnFailedToLockPose?: () => void
	scheduleAnimationRetry?: (callback: () => void, delayMs: number) => TRetryHandle
	cancelAnimationRetry?: (handle: TRetryHandle) => void
	trace?: (step: string, details: Record<string, unknown>) => void
}

const ANIMATION_RETRY_DELAY_MS = 100
const ANIMATION_RETRY_LIMIT = 100

export function handleBehaviorPlayAnimationEvent<TRetryHandle = ReturnType<typeof setTimeout>>(
	event: Extract<BehaviorRuntimeEvent, { type: 'play-animation' }>,
	deps: HandleBehaviorPlayAnimationEventDeps<TRetryHandle>,
): void {
	const targetNodeId = event.targetNodeId || event.nodeId
	if (!targetNodeId) {
		if (event.token) {
			deps.resolveBehaviorToken(event.token, { type: 'fail', message: 'Animation target missing' })
		}
		deps.warnNoTarget()
		return
	}
	deps.trace?.('behavior.play.start', {
		targetNodeId,
		clipName: event.clipName,
		loop: event.loop,
		waitForCompletion: event.waitForCompletion,
		holdCharacterPose: Boolean(event.holdCharacterPose),
		poseAnchorNodeId: event.poseAnchorNodeId ?? null,
		poseExitAnchorNodeId: event.poseExitAnchorNodeId ?? null,
	})
	const playbackToken = buildBehaviorAnimationPlaybackToken(targetNodeId)
	deps.stopBehaviorAnimation(playbackToken)
	let controller: { mixer: THREE.AnimationMixer } | null = null
	let clip: THREE.AnimationClip | null = null
	let mixer: THREE.AnimationMixer | null = null
	let isCharacterControlledTarget = false
	let shouldLockCharacterPose = false
	let behaviorOverrideAcquired = false
	let poseLockAcquired = false
	let action: THREE.AnimationAction | null = null
	let retryHandle: TRetryHandle | null = null
	let retryCount = 0
	let failureReason: 'target-unavailable' | 'clip-unavailable' | 'pose-lock-unavailable' | 'playback-failed' = 'playback-failed'

	const releaseBehaviorOwnership = () => {
		if (behaviorOverrideAcquired) {
			deps.releaseCharacterControllerBehaviorOverride(playbackToken)
			behaviorOverrideAcquired = false
		}
		if (poseLockAcquired) {
			deps.releaseCharacterPoseLock?.(playbackToken)
			poseLockAcquired = false
		}
	}

	const onFinished = (payload: THREE.Event & { action?: THREE.AnimationAction }) => {
		if (payload.action !== action) {
			return
		}
		mixer?.removeEventListener('finished', onFinished)
		if (shouldLockCharacterPose) {
			deps.trace?.('behavior.play.finished.hold-pose', {
				targetNodeId,
				playbackToken,
			})
			if (event.token) {
				deps.resolveBehaviorToken(event.token, { type: 'continue' })
			}
			return
		}
		deps.activeBehaviorAnimations.delete(playbackToken)
		releaseBehaviorOwnership()
		deps.trace?.('behavior.play.finished.released', {
			targetNodeId,
			playbackToken,
		})
		if (!isCharacterControlledTarget) {
			deps.restartDefaultAnimation(targetNodeId)
		}
		if (event.token) {
			deps.resolveBehaviorToken(event.token, { type: 'continue' })
		}
	}
	const cancel = () => {
		if (retryHandle != null) {
			deps.cancelAnimationRetry?.(retryHandle)
			retryHandle = null
		}
		mixer?.removeEventListener('finished', onFinished)
		try {
			action?.stop()
		} catch (error) {
			deps.warnFailedToStop(error)
		}
		releaseBehaviorOwnership()
	}
	deps.activeBehaviorAnimations.set(playbackToken, cancel)

	const failPlayback = () => {
		deps.activeBehaviorAnimations.delete(playbackToken)
		releaseBehaviorOwnership()
		if (event.token) {
			deps.resolveBehaviorToken(event.token, {
				type: 'fail',
				message: failureReason === 'target-unavailable'
					? 'Animation target not available'
					: failureReason === 'clip-unavailable'
						? (event.clipName ? `Animation clip "${event.clipName}" not found` : 'No animation clips available')
						: failureReason === 'pose-lock-unavailable'
							? 'Unable to lock character pose.'
							: 'Unable to start animation.',
			})
		}
		deps.trace?.('behavior.play.failed', {
			targetNodeId,
			failureReason,
			retryCount,
		})
		if (failureReason === 'target-unavailable') {
			deps.warnTargetUnavailable(targetNodeId)
		} else if (failureReason === 'clip-unavailable') {
			deps.warnClipNotFound(targetNodeId, event.clipName)
		} else if (failureReason === 'pose-lock-unavailable') {
			deps.warnFailedToLockPose?.()
		} else {
			deps.warnFailedToStart()
		}
	}

	const scheduleRetry = () => {
		if (retryCount < ANIMATION_RETRY_LIMIT && deps.scheduleAnimationRetry) {
			retryCount += 1
			if (retryCount === 1 || retryCount === 2 || retryCount % 10 === 0) {
				deps.trace?.('behavior.play.retry', {
					targetNodeId,
					clipName: event.clipName,
					failureReason,
					retryCount,
					retryLimit: ANIMATION_RETRY_LIMIT,
				})
			}
			retryHandle = deps.scheduleAnimationRetry(attemptPlayback, ANIMATION_RETRY_DELAY_MS)
			return
		}
		failPlayback()
	}

	const preparePlayback = (): boolean => {
		deps.rebindAnimationController?.(targetNodeId, event.clipName)
		controller = deps.getController(targetNodeId) ?? null
		if (!controller) {
			failureReason = 'target-unavailable'
			return false
		}
		clip = deps.resolveClip(targetNodeId, event.clipName) ?? null
		if (!clip) {
			failureReason = 'clip-unavailable'
			return false
		}
		mixer = controller.mixer
		isCharacterControlledTarget = deps.isCharacterControllerAnimationNode(targetNodeId)
		shouldLockCharacterPose = Boolean(event.holdCharacterPose) && isCharacterControlledTarget
		deps.trace?.('behavior.play.prepare', {
			targetNodeId,
			clipName: clip.name,
			playbackToken,
			isCharacterControlledTarget,
			holdCharacterPose: Boolean(event.holdCharacterPose),
			shouldLockCharacterPose,
			deferMovementInterruptUntilNeutral: shouldLockCharacterPose,
		})
		if (isCharacterControlledTarget && !behaviorOverrideAcquired) {
			deps.acquireCharacterControllerBehaviorOverride(targetNodeId, playbackToken, {
				deferMovementInterruptUntilNeutral: shouldLockCharacterPose,
			})
			behaviorOverrideAcquired = true
		}
		if (shouldLockCharacterPose && !poseLockAcquired) {
			poseLockAcquired = deps.acquireCharacterPoseLock?.(
				targetNodeId,
				playbackToken,
				event.poseAnchorNodeId ?? null,
				event.poseOffset ?? { x: 0, y: 0, z: 0 },
				event.poseExitAnchorNodeId ?? null,
			) === true
			if (!poseLockAcquired) {
				releaseBehaviorOwnership()
				failureReason = 'pose-lock-unavailable'
				return false
			}
		}
		return true
	}

	const attemptPlayback = () => {
		retryHandle = null
		if (!preparePlayback()) {
			scheduleRetry()
			return
		}
		action = deps.playNodeAnimation(targetNodeId, event.clipName, { loop: Boolean(event.loop) })
		if (!action) {
			failureReason = 'playback-failed'
			scheduleRetry()
			return
		}
		deps.trace?.('behavior.play.success', {
			targetNodeId,
			clipName: clip?.name ?? event.clipName,
			loop: Boolean(event.loop),
			poseLockAcquired,
			behaviorOverrideAcquired,
			deferMovementInterruptUntilNeutral: shouldLockCharacterPose,
			actionRunning: action.isRunning(),
		})
		if (!event.waitForCompletion) {
			return
		}
		if (event.loop) {
			if (event.token) {
				deps.resolveBehaviorToken(event.token, { type: 'continue' })
			}
			return
		}
		if (!event.token) {
			return
		}
		if (!clip || !Number.isFinite(clip.duration) || clip.duration <= 0) {
			cancel()
			deps.activeBehaviorAnimations.delete(playbackToken)
			if (!isCharacterControlledTarget) {
				deps.restartDefaultAnimation(targetNodeId)
			}
			deps.resolveBehaviorToken(event.token, { type: 'continue' })
			return
		}
		mixer?.addEventListener('finished', onFinished)
	}

	attemptPlayback()
}
