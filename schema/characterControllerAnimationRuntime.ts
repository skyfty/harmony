import type { PhysicsContactEvent } from '@harmony/physics-core'
import type { SceneNode, SceneNodeComponentState } from './core'
import { SceneAnimationRuntimeManager } from './sceneAnimationRuntime'
import { sanitizeAnimationClipName } from './runtimeAnimationCatalog'
import {
	ANIMATION_COMPONENT_TYPE,
	DEFAULT_ANIMATION_PLAYBACK_SPEED,
	type AnimationComponentProps,
} from './components/definitions/animationComponent'
import {
	CHARACTER_ANIMATION_EDITOR_SLOTS,
	CHARACTER_CONTROLLER_COMPONENT_TYPE,
	clampCharacterControllerComponentProps,
	type CharacterAnimationBinding,
	type CharacterAnimationSlot,
	type CharacterControllerComponentProps,
} from './components/definitions/characterControllerComponent'
import {
	chooseCharacterControlClipName,
	resolveCharacterControlLocomotionClipSlot,
	resolveCharacterControlLocomotionSlot,
	resolveCharacterControlMovementMagnitude,
	resolveCharacterControlSpeed,
	type CharacterGait,
	type CharacterLocomotionSlot,
} from './characterControlRuntime'

export type CharacterControllerAnimationRuntimeEntry = {
	nodeId: string
	animationNodeId: string
	props: CharacterControllerComponentProps
	behaviorOverrideTokens: Set<string>
	behaviorOverrideAwaitingNeutralInput: Set<string>
	behaviorOverrideNeutralSinceMs: Map<string, number>
	behaviorOverrideDeferredMovementLogged: Set<string>
	lastAutoClipName: string | null
	lastAutoLoop: boolean | null
	lastLocomotionSlot: CharacterLocomotionSlot | null
	lastGrounded: boolean | null
	lastGroundedAtMs: number | null
	lastGroundNormalY: number | null
	jumpPhase: 'start' | 'loop' | 'land' | null
	jumpStartAtMs: number | null
	landAtMs: number | null
	forceResync: boolean
}

export type AcquireBehaviorOverrideOptions = {
	/**
	 * Ignore movement input that was already held when the behavior acquired
	 * control. The next movement after input returns to neutral interrupts it.
	 */
	deferMovementInterruptUntilNeutral?: boolean
}

export type CharacterControllerAnimationInputState = {
	moveX: number
	moveZ: number
	turn: number
	jump: boolean
	crouch: boolean
	interact: boolean
	gait?: CharacterGait
	locallyControlled?: boolean
}

export type CharacterControllerMotorGroundState = {
	grounded: boolean
	groundNormal: [number, number, number] | null
	linearVelocity?: [number, number, number] | null
}

export type CharacterControllerAnimationRuntimeHost = {
	nodeAnimationRuntime: SceneAnimationRuntimeManager
	iterNodes: () => Iterable<[string, SceneNode]>
	resolveNode: (nodeId: string) => SceneNode | null
	resolveInput: (nodeId: string) => CharacterControllerAnimationInputState
	resolveGroundContacts: (nodeId: string) => readonly PhysicsContactEvent[] | null | undefined
	resolveCharacterMotorState?: (nodeId: string) => CharacterControllerMotorGroundState | null | undefined
	interruptBehaviorAnimations?: (nodeId: string, tokens: readonly string[]) => void
	trace?: (step: string, details: Record<string, unknown>) => void
	log?: (message: string) => void
}

export type CharacterControllerBehaviorOverrideDebugState = {
	ownerNodeId: string
	animationNodeId: string
	tokens: string[]
	awaitingNeutralInputTokens: string[]
	neutralSinceMsByToken: Record<string, number>
}

const CHARACTER_JUMP_START_FALLBACK_MS = 180
const CHARACTER_JUMP_LOOP_FALLBACK_MS = 500
const CHARACTER_JUMP_LAND_FALLBACK_MS = 160
const CHARACTER_GROUND_LOSS_MIN_GRACE_MS = 120
const CHARACTER_GROUND_LOSS_MAX_GRACE_MS = 260
const CHARACTER_GROUND_LOSS_SLOPE_THRESHOLD = 0.995
const CHARACTER_LOCOMOTION_FADE_SECONDS = 0.15
const CHARACTER_ACTION_FADE_SECONDS = 0.1
const CHARACTER_IDLE_FADE_SECONDS = 0.18
const CHARACTER_ANIMATION_SPEED_SCALE_MIN = 0.65
const CHARACTER_BEHAVIOR_NEUTRAL_REARM_MS = 50
const CHARACTER_ANIMATION_SPEED_SCALE_MAX = 1.6
const CHARACTER_ANIMATION_MATCH_SLOTS: CharacterAnimationSlot[] = CHARACTER_ANIMATION_EDITOR_SLOTS.map((slot) => slot.value)

function resolveAnimationComponentForNode(node: SceneNode | null | undefined): SceneNodeComponentState<AnimationComponentProps> | null {
	const component = node?.components?.[ANIMATION_COMPONENT_TYPE] as SceneNodeComponentState<AnimationComponentProps> | undefined
	if (!component || component.enabled === false) {
		return null
	}
	return component
}

function resolveCharacterControllerComponentForNode(node: SceneNode | null | undefined): SceneNodeComponentState<CharacterControllerComponentProps> | null {
	const component = node?.components?.[CHARACTER_CONTROLLER_COMPONENT_TYPE] as SceneNodeComponentState<CharacterControllerComponentProps> | undefined
	if (!component || component.enabled === false) {
		return null
	}
	return component
}

function normalizeAnimationMatchKey(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

function findBestClipIndexForSlot(
	slot: CharacterAnimationSlot,
	clipNames: string[],
	usedClipIndices: Set<number>,
): number {
	const normalizedSlot = normalizeAnimationMatchKey(slot)
	let fallbackIndex = -1

	for (let index = 0; index < clipNames.length; index += 1) {
		if (usedClipIndices.has(index)) {
			continue
		}
		const clipName = sanitizeAnimationClipName(clipNames[index])
		if (!clipName) {
			continue
		}
		const normalizedClip = normalizeAnimationMatchKey(clipName)
		if (!normalizedClip) {
			continue
		}
		if (normalizedClip === normalizedSlot) {
			return index
		}
		if (fallbackIndex < 0 && normalizedClip.includes(normalizedSlot)) {
			fallbackIndex = index
		}
	}

	return fallbackIndex
}

export function resolveCharacterControllerAnimationBindings(
	clipNames: Array<string | null | undefined>,
): CharacterAnimationBinding[] {
	const normalizedClipNames = clipNames
		.map((clipName) => sanitizeAnimationClipName(clipName))
		.filter((clipName): clipName is string => Boolean(clipName))
	const usedClipIndices = new Set<number>()

	return CHARACTER_ANIMATION_MATCH_SLOTS.map((slot) => {
		const clipIndex = findBestClipIndexForSlot(slot, normalizedClipNames, usedClipIndices)
		if (clipIndex < 0) {
			return { slot, clipName: null }
		}
		usedClipIndices.add(clipIndex)
		return {
			slot,
			clipName: normalizedClipNames[clipIndex] ?? null,
		}
	})
}

export class CharacterControllerAnimationRuntimeManager {
	private readonly entries = new Map<string, CharacterControllerAnimationRuntimeEntry>()
	private readonly overrideNodeIdsByToken = new Map<string, Set<string>>()

	private resolveBehaviorOverrideNodeIds(nodeId: string): string[] {
		return Array.from(this.entries.values())
			.filter((entry) => entry.nodeId === nodeId || entry.animationNodeId === nodeId)
			.map((entry) => entry.nodeId)
	}

	has(nodeId: string): boolean {
		return this.resolveBehaviorOverrideNodeIds(nodeId).length > 0
	}

	getControllerNodeIdsForAnimationNode(nodeId: string): string[] {
		return this.resolveBehaviorOverrideNodeIds(nodeId)
	}

	/** Number of character nodes with a registered controller-animation entry. */
	get size(): number {
		return this.entries.size
	}

	getBehaviorOverrideTokens(nodeId: string): string[] {
		const tokens = new Set<string>()
		this.resolveBehaviorOverrideNodeIds(nodeId).forEach((ownerNodeId) => {
			this.entries.get(ownerNodeId)?.behaviorOverrideTokens.forEach((token) => tokens.add(token))
		})
		return Array.from(tokens)
	}

	getBehaviorOverrideDebugState(nodeId: string): CharacterControllerBehaviorOverrideDebugState[] {
		return this.resolveBehaviorOverrideNodeIds(nodeId).flatMap((ownerNodeId) => {
			const entry = this.entries.get(ownerNodeId)
			if (!entry) {
				return []
			}
			const neutralSinceMsByToken: Record<string, number> = {}
			entry.behaviorOverrideNeutralSinceMs.forEach((timestampMs, token) => {
				neutralSinceMsByToken[token] = timestampMs
			})
			return [{
				ownerNodeId,
				animationNodeId: entry.animationNodeId,
				tokens: Array.from(entry.behaviorOverrideTokens),
				awaitingNeutralInputTokens: Array.from(entry.behaviorOverrideAwaitingNeutralInput),
				neutralSinceMsByToken,
			}]
		})
	}

	getBehaviorOverrideDebugStateForToken(
		token: string | null | undefined,
	): CharacterControllerBehaviorOverrideDebugState[] {
		if (!token) {
			return []
		}
		return Array.from(this.overrideNodeIdsByToken.get(token) ?? [])
			.flatMap((ownerNodeId) => this.getBehaviorOverrideDebugState(ownerNodeId))
	}

	clear(): void {
		this.entries.clear()
		this.overrideNodeIdsByToken.clear()
	}

	acquireBehaviorOverride(
		nodeId: string,
		token: string | null | undefined,
		options: AcquireBehaviorOverrideOptions = {},
	): void {
		if (!token) {
			return
		}
		const ownerNodeIds = this.resolveBehaviorOverrideNodeIds(nodeId)
		this.releaseBehaviorOverride(token)
		if (!ownerNodeIds.length) {
			return
		}
		ownerNodeIds.forEach((ownerNodeId) => {
			const entry = this.entries.get(ownerNodeId)
			if (!entry) {
				return
			}
			entry.behaviorOverrideTokens.add(token)
			entry.behaviorOverrideDeferredMovementLogged.delete(token)
			if (options.deferMovementInterruptUntilNeutral === true) {
				entry.behaviorOverrideAwaitingNeutralInput.add(token)
				entry.behaviorOverrideNeutralSinceMs.delete(token)
			} else {
				entry.behaviorOverrideAwaitingNeutralInput.delete(token)
				entry.behaviorOverrideNeutralSinceMs.delete(token)
			}
		})
		this.overrideNodeIdsByToken.set(token, new Set(ownerNodeIds))
	}

	releaseBehaviorOverride(token: string | null | undefined): void {
		if (!token) {
			return
		}
		const ownerNodeIds = this.overrideNodeIdsByToken.get(token)
		this.overrideNodeIdsByToken.delete(token)
		if (!ownerNodeIds?.size) {
			return
		}
		ownerNodeIds.forEach((ownerNodeId) => {
			const entry = this.entries.get(ownerNodeId)
			entry?.behaviorOverrideAwaitingNeutralInput.delete(token)
			entry?.behaviorOverrideNeutralSinceMs.delete(token)
			entry?.behaviorOverrideDeferredMovementLogged.delete(token)
			if (entry?.behaviorOverrideTokens.delete(token)) {
				this.scheduleResync(ownerNodeId)
			}
		})
	}

	scheduleResync(nodeId: string): void {
		this.resolveBehaviorOverrideNodeIds(nodeId).forEach((ownerNodeId) => {
			const entry = this.entries.get(ownerNodeId)
			if (!entry) {
				return
			}
			entry.forceResync = true
			entry.lastAutoClipName = null
			entry.lastAutoLoop = null
		})
	}

	refresh(host: CharacterControllerAnimationRuntimeHost): void {
		const nextEntries = new Map<string, CharacterControllerAnimationRuntimeEntry>()
		for (const [nodeId, node] of host.iterNodes()) {
			const component = resolveCharacterControllerComponentForNode(node)
			if (!component) {
				continue
			}
			const previous = this.entries.get(nodeId) ?? null
			nextEntries.set(nodeId, {
				nodeId,
				animationNodeId: normalizeNodeId(component.props?.targetNodeId) ?? nodeId,
				props: clampCharacterControllerComponentProps(component.props),
				behaviorOverrideTokens: previous?.behaviorOverrideTokens ?? new Set<string>(),
				behaviorOverrideAwaitingNeutralInput:
					previous?.behaviorOverrideAwaitingNeutralInput ?? new Set<string>(),
				behaviorOverrideNeutralSinceMs:
					previous?.behaviorOverrideNeutralSinceMs ?? new Map<string, number>(),
				behaviorOverrideDeferredMovementLogged:
					previous?.behaviorOverrideDeferredMovementLogged ?? new Set<string>(),
				lastAutoClipName: previous?.lastAutoClipName ?? null,
				lastAutoLoop: previous?.lastAutoLoop ?? null,
				lastLocomotionSlot: previous?.lastLocomotionSlot ?? null,
				lastGrounded: previous?.lastGrounded ?? null,
				lastGroundedAtMs: previous?.lastGroundedAtMs ?? null,
				lastGroundNormalY: previous?.lastGroundNormalY ?? null,
				jumpPhase: previous?.jumpPhase ?? null,
				jumpStartAtMs: previous?.jumpStartAtMs ?? null,
				landAtMs: previous?.landAtMs ?? null,
				forceResync: true,
			})
		}
		this.entries.clear()
		nextEntries.forEach((entry, nodeId) => {
			this.entries.set(nodeId, entry)
		})
		Array.from(this.overrideNodeIdsByToken.entries()).forEach(([token, ownerNodeIds]) => {
			Array.from(ownerNodeIds).forEach((ownerNodeId) => {
				if (!this.entries.has(ownerNodeId)) {
					ownerNodeIds.delete(ownerNodeId)
				}
			})
			if (!ownerNodeIds.size) {
				this.overrideNodeIdsByToken.delete(token)
			}
		})
	}

	update(host: CharacterControllerAnimationRuntimeHost, nowMs: number): void {
		if (!this.entries.size) {
			return
		}
		this.entries.forEach((entry, nodeId) => {
			const input = host.resolveInput(nodeId)
			const moveX = input.moveX
			const moveZ = input.moveZ
			const turn = input.turn
			const movementMagnitude = resolveCharacterControlMovementMagnitude(moveX, moveZ)
			if (entry.behaviorOverrideTokens.size > 0) {
				if (input.locallyControlled !== false && movementMagnitude > 0.05) {
					const interruptibleTokens = Array.from(entry.behaviorOverrideTokens)
						.filter((token) => {
							if (!entry.behaviorOverrideAwaitingNeutralInput.has(token)) {
								return true
							}
							const neutralSinceMs = entry.behaviorOverrideNeutralSinceMs.get(token)
							return neutralSinceMs != null
								&& nowMs - neutralSinceMs >= CHARACTER_BEHAVIOR_NEUTRAL_REARM_MS
						})
					if (interruptibleTokens.length > 0) {
						host.trace?.('character.behaviorOverride.movement.interrupted', {
							nodeId,
							animationNodeId: entry.animationNodeId,
							input,
							movementMagnitude,
							tokens: interruptibleTokens,
							neutralSinceMsByToken: Object.fromEntries(entry.behaviorOverrideNeutralSinceMs),
							nowMs,
						})
						interruptibleTokens.forEach((token) => {
							entry.behaviorOverrideAwaitingNeutralInput.delete(token)
							entry.behaviorOverrideNeutralSinceMs.delete(token)
							entry.behaviorOverrideDeferredMovementLogged.delete(token)
						})
						host.interruptBehaviorAnimations?.(nodeId, interruptibleTokens)
					} else {
						const newlyDeferredTokens = Array.from(entry.behaviorOverrideAwaitingNeutralInput)
							.filter((token) => !entry.behaviorOverrideDeferredMovementLogged.has(token))
						if (newlyDeferredTokens.length > 0) {
							newlyDeferredTokens.forEach((token) => {
								entry.behaviorOverrideDeferredMovementLogged.add(token)
							})
							host.trace?.('character.behaviorOverride.movement.deferred', {
								nodeId,
								animationNodeId: entry.animationNodeId,
								reason: newlyDeferredTokens.some((token) => (
									entry.behaviorOverrideNeutralSinceMs.has(token)
								))
									? 'neutral-too-brief'
									: 'movement-already-held-at-acquire',
								input,
								movementMagnitude,
								tokens: newlyDeferredTokens,
								neutralSinceMsByToken: Object.fromEntries(entry.behaviorOverrideNeutralSinceMs),
								rearmThresholdMs: CHARACTER_BEHAVIOR_NEUTRAL_REARM_MS,
								nowMs,
							})
						}
					}
				} else {
					/**
					 * A behavior can start while the movement key that triggered it
					 * Is still held. MoveTo briefly resets controller input while
					 * the physical key remains down, so require neutral input to
					 * persist before re-arming movement interruption.
					 */
					const newlyArmedTokens: string[] = []
					entry.behaviorOverrideAwaitingNeutralInput.forEach((token) => {
						if (!entry.behaviorOverrideNeutralSinceMs.has(token)) {
							entry.behaviorOverrideNeutralSinceMs.set(token, nowMs)
							entry.behaviorOverrideDeferredMovementLogged.delete(token)
							newlyArmedTokens.push(token)
						}
					})
					if (newlyArmedTokens.length > 0) {
						host.trace?.('character.behaviorOverride.neutral.armed', {
							nodeId,
							animationNodeId: entry.animationNodeId,
							tokens: newlyArmedTokens,
							input,
							movementMagnitude,
							rearmThresholdMs: CHARACTER_BEHAVIOR_NEUTRAL_REARM_MS,
							nowMs,
						})
					}
				}
				if (entry.behaviorOverrideTokens.size > 0) {
					return
				}
			}
			const animationNodeId = entry.animationNodeId || nodeId
			const animationNode = host.resolveNode(animationNodeId)
			const animationComponent = resolveAnimationComponentForNode(animationNode)
			if (!animationComponent || !host.nodeAnimationRuntime.has(animationNodeId)) {
				entry.lastAutoClipName = null
				entry.lastAutoLoop = null
				return
			}
			const jumpPressed = input.jump
			const contacts = host.resolveGroundContacts(nodeId) ?? null
			const motorState = host.resolveCharacterMotorState?.(nodeId) ?? null
			const groundedState = this.resolveGroundedState(contacts, motorState)
			const grounded = groundedState.grounded
			const previousGrounded = entry.lastGrounded
			const graceMs = resolveGroundLossGraceMs(entry.lastGroundNormalY)
			const recentlyGrounded = !grounded
				&& graceMs > 0
				&& entry.lastGroundedAtMs != null
				&& nowMs - entry.lastGroundedAtMs <= graceMs
			const animationGrounded = grounded || recentlyGrounded
			const locomotionSlot = resolveCharacterControlLocomotionSlot(movementMagnitude, {
				gait: input.gait,
				previousLocomotionSlot: entry.lastLocomotionSlot,
			})

			if (jumpPressed) {
				entry.jumpPhase = 'start'
				entry.jumpStartAtMs = nowMs
				entry.landAtMs = null
			}

			if (entry.jumpPhase === 'start') {
				const startClipName = chooseCharacterControlClipName(entry.props, movementMagnitude, {
					moveX,
					moveZ,
					crouching: input.crouch,
					interacting: input.interact,
					turn,
					jumpPhase: 'start',
					gait: input.gait,
					previousLocomotionSlot: entry.lastLocomotionSlot,
				})
				const startDurationMs = this.resolveClipDurationMs(host, animationNodeId, startClipName)
				const maxStartMs = Math.max(0, Math.min(startDurationMs ?? CHARACTER_JUMP_START_FALLBACK_MS, CHARACTER_JUMP_START_FALLBACK_MS))
				const elapsedMs = entry.jumpStartAtMs != null ? nowMs - entry.jumpStartAtMs : Number.POSITIVE_INFINITY
				if (elapsedMs >= maxStartMs) {
					entry.jumpPhase = groundedState.hasAuthority
						? (animationGrounded ? null : 'loop')
						: 'loop'
				}
			}

			if (groundedState.hasAuthority) {
				if (entry.jumpPhase !== 'land' && previousGrounded === false && animationGrounded) {
					entry.jumpPhase = 'land'
					entry.landAtMs = nowMs
				} else if (!animationGrounded && entry.jumpPhase !== 'start') {
					entry.jumpPhase = 'loop'
				} else if (animationGrounded && entry.jumpPhase === 'loop' && previousGrounded === true) {
					entry.jumpPhase = null
				}
			} else if (entry.jumpPhase === 'loop') {
				const elapsedMs = entry.jumpStartAtMs != null ? nowMs - entry.jumpStartAtMs : Number.POSITIVE_INFINITY
				if (elapsedMs >= CHARACTER_JUMP_LOOP_FALLBACK_MS || (!jumpPressed && movementMagnitude <= 0.05)) {
					entry.jumpPhase = null
				}
			}

			if (entry.jumpPhase === 'land') {
				const landClipName = chooseCharacterControlClipName(entry.props, movementMagnitude, {
					moveX,
					moveZ,
					crouching: input.crouch,
					interacting: input.interact,
					turn,
					jumpPhase: 'land',
					gait: input.gait,
					previousLocomotionSlot: entry.lastLocomotionSlot,
				})
				const landDurationMs = this.resolveClipDurationMs(host, animationNodeId, landClipName)
				const maxLandMs = Math.max(0, Math.min(landDurationMs ?? CHARACTER_JUMP_LAND_FALLBACK_MS, CHARACTER_JUMP_LAND_FALLBACK_MS))
				const elapsedMs = entry.landAtMs != null ? nowMs - entry.landAtMs : Number.POSITIVE_INFINITY
				if (elapsedMs >= maxLandMs) {
					entry.jumpPhase = animationGrounded ? null : 'loop'
					entry.landAtMs = null
				}
			}

			const desiredClipName = chooseCharacterControlClipName(entry.props, movementMagnitude, {
				moveX,
				moveZ,
				crouching: input.crouch,
				interacting: input.interact,
				turn,
				jumpPhase: entry.jumpPhase,
				gait: input.gait,
				previousLocomotionSlot: entry.lastLocomotionSlot,
			})
			entry.lastLocomotionSlot = locomotionSlot
			if (!desiredClipName) {
				if (entry.lastAutoClipName !== null || entry.forceResync) {
					host.nodeAnimationRuntime.restoreDefaultNodeAnimation(animationNodeId, {
						fadeSeconds: CHARACTER_IDLE_FADE_SECONDS,
					})
					entry.lastAutoClipName = null
					entry.lastAutoLoop = null
					entry.forceResync = false
				}
				entry.lastGrounded = animationGrounded
				if (grounded) {
					entry.lastGroundedAtMs = nowMs
					entry.lastGroundNormalY = groundedState.maxContactNormalY
				}
				return
			}

			const shouldLoop = entry.jumpPhase !== 'start' && entry.jumpPhase !== 'land'
			const isLocomotionTransition = locomotionSlot !== null
				&& entry.lastLocomotionSlot !== null
				&& entry.lastAutoClipName !== null
				&& entry.lastAutoClipName !== desiredClipName
				&& isCharacterLocomotionClip(entry.props, entry.lastAutoClipName)
				&& isCharacterLocomotionClip(entry.props, desiredClipName)
				&& entry.jumpPhase === null
				&& !input.interact
				&& !input.crouch
			const clipSlot = locomotionSlot && entry.jumpPhase === null && !input.interact && !input.crouch
				? resolveCharacterControlLocomotionClipSlot(entry.props, locomotionSlot)
				: null
			const motionSpeed = resolveCharacterAnimationMotionSpeed(
				motorState,
				entry.props,
				movementMagnitude,
				input,
			)
			const timeScale = resolveCharacterAnimationTimeScale(
				animationComponent.props.timeScale,
				motionSpeed,
				entry.props,
				clipSlot,
			)
			if (entry.forceResync || entry.lastAutoClipName !== desiredClipName || entry.lastAutoLoop !== shouldLoop) {
				host.nodeAnimationRuntime.playNodeAnimation(animationNodeId, desiredClipName, {
					loop: shouldLoop,
					timeScale,
					fadeSeconds: isLocomotionTransition
						? CHARACTER_LOCOMOTION_FADE_SECONDS
						: (entry.jumpPhase === 'start' || entry.jumpPhase === 'land'
							? CHARACTER_ACTION_FADE_SECONDS
							: CHARACTER_LOCOMOTION_FADE_SECONDS),
					syncPhase: isLocomotionTransition,
				})
				entry.lastAutoClipName = desiredClipName
				entry.lastAutoLoop = shouldLoop
				entry.forceResync = false
			} else {
				host.nodeAnimationRuntime.setNodeAnimationTimeScale(animationNodeId, timeScale)
			}
			entry.lastGrounded = animationGrounded
			if (grounded) {
				entry.lastGroundedAtMs = nowMs
				entry.lastGroundNormalY = groundedState.maxContactNormalY
			}
		})
	}

	private resolveClipDurationMs(
		host: CharacterControllerAnimationRuntimeHost,
		animationNodeId: string,
		clipName: string | null,
	): number | null {
		if (!clipName) {
			return null
		}
		const controller = host.nodeAnimationRuntime.get(animationNodeId)
		const clip = controller?.clips.find((entry) => entry.name === clipName) ?? host.nodeAnimationRuntime.resolveClip(animationNodeId, clipName)
		if (!clip || !Number.isFinite(clip.duration) || clip.duration <= 0) {
			return null
		}
		return clip.duration * 1000
	}

	private resolveGroundedState(
		contacts: readonly PhysicsContactEvent[] | null | undefined,
		motorState: CharacterControllerMotorGroundState | null | undefined,
	): { hasAuthority: boolean; grounded: boolean; groundedContactCount: number; maxContactNormalY: number | null; contactSamples: Array<{ bodyIdA: number; bodyIdB: number; normal: [number, number, number] }> } {
		if (motorState) {
			const contactSamples = (contacts ?? []).slice(0, 4).map((contact) => {
				const normal: [number, number, number] = [
					contact.normal[0] ?? 0,
					contact.normal[1] ?? 0,
					contact.normal[2] ?? 0,
				]
				return {
					bodyIdA: contact.bodyIdA,
					bodyIdB: contact.bodyIdB,
					normal,
				}
			})
			return {
				hasAuthority: true,
				grounded: motorState.grounded,
				groundedContactCount: motorState.grounded ? 1 : 0,
				maxContactNormalY: motorState.groundNormal
					? Math.abs(motorState.groundNormal[1] ?? 0)
					: null,
				contactSamples,
			}
		}
		if (contacts) {
			let contactCount = 0
			let groundedContactCount = 0
			let maxContactNormalY = Number.NEGATIVE_INFINITY
			const contactSamples: Array<{ bodyIdA: number; bodyIdB: number; normal: [number, number, number] }> = []
			contacts.forEach((contact) => {
				const normal: [number, number, number] = [
					contact.normal[0] ?? 0,
					contact.normal[1] ?? 0,
					contact.normal[2] ?? 0,
				]
				const normalY = Math.abs(normal[1] ?? 0)
				if (normalY >= 0.5) {
					groundedContactCount += 1
				}
				if (normalY > maxContactNormalY) {
					maxContactNormalY = normalY
				}
				if (contactCount < 4) {
					contactSamples.push({
						bodyIdA: contact.bodyIdA,
						bodyIdB: contact.bodyIdB,
						normal,
					})
				}
				contactCount += 1
			})
			return {
				hasAuthority: true,
				grounded: groundedContactCount > 0,
				groundedContactCount,
				maxContactNormalY: maxContactNormalY > Number.NEGATIVE_INFINITY ? maxContactNormalY : null,
				contactSamples,
			}
		}
		return {
			hasAuthority: false,
			grounded: false,
			groundedContactCount: 0,
			maxContactNormalY: null,
			contactSamples: [],
		}
	}

}

function resolveCharacterAnimationMotionSpeed(
	motorState: CharacterControllerMotorGroundState | null,
	props: CharacterControllerComponentProps,
	movementMagnitude: number,
	input: CharacterControllerAnimationInputState,
): number {
	const velocity = motorState?.linearVelocity
	if (
		Array.isArray(velocity)
		&& velocity.every((value) => typeof value === 'number' && Number.isFinite(value))
	) {
		return Math.hypot(velocity[0] ?? 0, velocity[2] ?? 0)
	}
	return resolveCharacterControlSpeed(props, movementMagnitude, {
		gait: input.gait,
		crouching: input.crouch,
	})
}

function isCharacterLocomotionClip(
	props: CharacterControllerComponentProps,
	clipName: string | null,
): boolean {
	if (!clipName) {
		return false
	}
	return ['walk', 'run'].some((slot) => (
		props.animationBindings.find((binding) => binding.slot === slot)?.clipName === clipName
	))
}

function resolveCharacterAnimationTimeScale(
	baseTimeScale: number,
	motionSpeed: number,
	props: CharacterControllerComponentProps,
	clipSlot: CharacterLocomotionSlot | null,
): number {
	const normalizedBase = Number.isFinite(baseTimeScale) ? baseTimeScale : DEFAULT_ANIMATION_PLAYBACK_SPEED
	if (!clipSlot || !(motionSpeed > 0.01)) {
		return normalizedBase
	}
	const referenceSpeed = clipSlot === 'walk' ? props.walkSpeed : props.runSpeed
	if (!(referenceSpeed > 0.01)) {
		return normalizedBase
	}
	const speedScale = Math.min(
		CHARACTER_ANIMATION_SPEED_SCALE_MAX,
		Math.max(CHARACTER_ANIMATION_SPEED_SCALE_MIN, motionSpeed / referenceSpeed),
	)
	return normalizedBase * speedScale
}

function normalizeNodeId(value: unknown): string | null {
	if (typeof value !== 'string') {
		return null
	}
	const trimmed = value.trim()
	return trimmed.length ? trimmed : null
}
function resolveGroundLossGraceMs(lastGroundNormalY: number | null): number {
	if (lastGroundNormalY == null || !Number.isFinite(lastGroundNormalY)) {
		return 0
	}
	if (lastGroundNormalY >= CHARACTER_GROUND_LOSS_SLOPE_THRESHOLD) {
		return 0
	}
	const slopeFactor = Math.min(1, Math.max(0, 1 - lastGroundNormalY))
	return Math.min(
		CHARACTER_GROUND_LOSS_MAX_GRACE_MS,
		Math.round(CHARACTER_GROUND_LOSS_MIN_GRACE_MS + slopeFactor * 240),
	)
}
