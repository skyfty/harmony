import * as THREE from 'three'
import { computeFollowLerpAlpha } from './followCameraController'

type Vector3Like = { x: number; y: number; z: number }

export const SIGNBOARD_WORLD_Y_OFFSET = 0.35
export const SIGNBOARD_MAX_DISTANCE = 120
export const SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE = 10
export const SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE_MAX = SIGNBOARD_MAX_DISTANCE
export const SIGNBOARD_FADE_START_DISTANCE = 78
export const SIGNBOARD_FULL_SCALE_DISTANCE = 10
export const SIGNBOARD_CLOSE_FADE_DISTANCE = 3
export const SIGNBOARD_MIN_SCREEN_Y_PERCENT = 7
export const SIGNBOARD_MIN_SCALE = 0.56
export const SIGNBOARD_MAX_SCALE = 1.14
export const SIGNBOARD_SCREEN_MARGIN = 0.08
export const DEFAULT_SIGNBOARD_REFERENCE_SMOOTH_SPEED = 6
export const DEFAULT_SIGNBOARD_PLACEMENT_SMOOTH_SPEED = 9
export const SIGNBOARD_GUIDANCE_MAX_ENTRIES = 4
export const SIGNBOARD_GUIDANCE_DEFAULT_INSET_PX = 16
export const SIGNBOARD_GUIDANCE_DEFAULT_MARKER_HEIGHT_PX = 46
export const SIGNBOARD_NEAR_HIDE_DISTANCE = 8
export const SIGNBOARD_NEAR_FADE_RANGE = 6
export const SIGNBOARD_NEAR_FADE_END_DISTANCE =
  SIGNBOARD_NEAR_HIDE_DISTANCE + SIGNBOARD_NEAR_FADE_RANGE
export const SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE = 24
export const SIGNBOARD_NEAR_HIDE_DISTANCE_MAX =
  SIGNBOARD_MAX_DISTANCE - SIGNBOARD_NEAR_FADE_RANGE
export const SIGNBOARD_CARD_FAR_OPACITY = 0.8
export const SIGNBOARD_CARD_FAR_SCALE = 0.86
export const SIGNBOARD_GUIDANCE_MIN_OPACITY = 0.72
export const SIGNBOARD_GUIDANCE_MIN_SCALE = 0.82
export const SIGNBOARD_GUIDANCE_VISUAL_SATURATION_DISTANCE = 2000

export type SignboardReferenceKind = 'camera' | 'vehicle'

export interface SignboardDisplayOptions {
  showLabel: boolean
  showDistance: boolean
  showPunchBadge: boolean
  showDirectionGuidance: boolean
  hideWhenNotVisible: boolean
}

export interface SignboardPresentationOptions extends SignboardDisplayOptions {
  nearHideDistance: number
  directionGuidanceMinDistance: number
}

export const DEFAULT_SIGNBOARD_DISPLAY_OPTIONS: Readonly<SignboardDisplayOptions> = Object.freeze({
  showLabel: true,
  showDistance: true,
  showPunchBadge: true,
  showDirectionGuidance: true,
  hideWhenNotVisible: true,
})

export const DEFAULT_SIGNBOARD_PRESENTATION_OPTIONS: Readonly<SignboardPresentationOptions> = Object.freeze({
  ...DEFAULT_SIGNBOARD_DISPLAY_OPTIONS,
  nearHideDistance: SIGNBOARD_NEAR_HIDE_DISTANCE,
  directionGuidanceMinDistance: SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE,
})

export interface SignboardOverlayPlacement {
  xPercent: number
  yPercent: number
  scale: number
  opacity: number
  distanceMeters: number
  distanceLabel: string
}

export interface SignboardDistancePresentation {
  visible: boolean
  opacity: number
  scale: number
}

export interface SignboardReferenceSmoothingState {
  initialized: boolean
  kind: SignboardReferenceKind | null
  nodeId: string | null
  position: THREE.Vector3
}

export interface SignboardPlacementSmoothingState {
  initialized: boolean
  xPercent: number
  yPercent: number
  scale: number
  opacity: number
}

export interface PurposeOverlayPlacement extends SignboardOverlayPlacement {}

export interface PurposeOverlayPlacementCandidate {
  id: string
  placement: PurposeOverlayPlacement
  estimatedWidthPx: number
  estimatedHeightPx: number
}

export interface SignboardGuidanceInsets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface SignboardGuidanceCandidate {
  nodeId: string
  label: string
  anchorWorld: THREE.Vector3 | Vector3Like
  distanceMeters: number
  showLabel?: boolean
  showDistance?: boolean
  estimatedWidthPx?: number
  estimatedHeightPx?: number
  nearHideDistance?: number
  directionGuidanceMinDistance?: number
  cardVisible?: boolean
}

export interface SignboardGuidanceEntry {
  nodeId: string
  label: string
  distanceMeters: number
  distanceLabel: string
  xPercent: number
  yPercent: number
  anchorXPercent: number
  anchorYPercent: number
  arrowAngleDeg: number
  scale: number
  opacity: number
  showLabel: boolean
  showDistance: boolean
  estimatedWidthPx: number
  estimatedHeightPx: number
}

const purposeAnchorWorldBox = new THREE.Box3()
const purposeAnchorWorldCenter = new THREE.Vector3()
const purposePlacementWorld = new THREE.Vector3()
const purposePlacementReference = new THREE.Vector3()
const purposePlacementProjected = new THREE.Vector3()
const purposeResolvedPlacements: Array<{
  id: string
  placement: PurposeOverlayPlacement
  estimatedWidthPx: number
  estimatedHeightPx: number
  rect: { left: number; top: number; right: number; bottom: number }
}> = []

const placementWorld = new THREE.Vector3()
const placementReference = new THREE.Vector3()
const projected = new THREE.Vector3()
const anchorBox = new THREE.Box3()
const anchorCenter = new THREE.Vector3()
const smoothedReferenceTarget = new THREE.Vector3()
const guidanceCameraSpace = new THREE.Vector3()
const guidanceProjected = new THREE.Vector3()
const signboardVisibilityBox = new THREE.Box3()
const signboardVisibilitySphere = new THREE.Sphere()
const signboardVisibilityFrustum = new THREE.Frustum()
const signboardVisibilityViewProjection = new THREE.Matrix4()
const signboardVisibilityCameraSpace = new THREE.Vector3()
const signboardVisibilityCameraPosition = new THREE.Vector3()
const signboardVisibilityCenter = new THREE.Vector3()
const signboardVisibilityAnchor = new THREE.Vector3()
const signboardVisibilityDirection = new THREE.Vector3()
const signboardVisibilityRaycaster = new THREE.Raycaster()
const SIGNBOARD_OCCLUSION_DISTANCE_BIAS = 0.15
const SIGNBOARD_OCCLUSION_MIN_OPACITY = 0.5
const SIGNBOARD_GUIDANCE_CARD_POINTER_OFFSET_PX = 44

function copyVector3(target: THREE.Vector3, source: THREE.Vector3 | Vector3Like): THREE.Vector3 {
  target.set(source.x, source.y, source.z)
  return target
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.min(Math.max(value, 0), 1)
}

function lerp(start: number, end: number, amount: number): number {
  return start + (end - start) * amount
}

function smoothstep01(value: number): number {
  const clamped = clamp01(value)
  return clamped * clamped * (3 - 2 * clamped)
}

export function resolveSignboardNearHideDistance(value: unknown): number {
  if (
    value === undefined
    || value === null
    || (typeof value === 'string' && value.trim().length === 0)
  ) {
    return SIGNBOARD_NEAR_HIDE_DISTANCE
  }
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) {
    return SIGNBOARD_NEAR_HIDE_DISTANCE
  }
  return Math.min(Math.max(parsed, 0), SIGNBOARD_NEAR_HIDE_DISTANCE_MAX)
}

export function resolveSignboardDirectionGuidanceMinDistance(value: unknown): number {
  if (
    value === undefined
    || value === null
    || (typeof value === 'string' && value.trim().length === 0)
  ) {
    return SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE
  }
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) {
    return SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE
  }
  return Math.min(Math.max(parsed, 0), SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE_MAX)
}

export function computeSignboardDistancePresentation(
  distanceMeters: number,
  nearHideDistance = SIGNBOARD_NEAR_HIDE_DISTANCE,
): SignboardDistancePresentation {
  const hideDistance = resolveSignboardNearHideDistance(nearHideDistance)
  const nearScreenSizeScale =
    Math.min(Math.max(hideDistance, 0), SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE)
      / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    return {
      visible: false,
      opacity: 0,
      scale: nearScreenSizeScale,
    }
  }
  if (hideDistance > 0 && distanceMeters < hideDistance) {
    return {
      visible: false,
      opacity: 0,
      scale: nearScreenSizeScale,
    }
  }

  let opacity: number
  let scale: number
  if (distanceMeters <= SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE) {
    opacity = 1
    scale = distanceMeters / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE
  } else if (distanceMeters <= SIGNBOARD_MAX_DISTANCE) {
    const farFade = smoothstep01(
      (distanceMeters - SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE)
        / Math.max(SIGNBOARD_MAX_DISTANCE - SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE, 1e-6),
    )
    opacity = lerp(1, SIGNBOARD_CARD_FAR_OPACITY, farFade)
    scale = lerp(1, SIGNBOARD_CARD_FAR_SCALE, farFade)
  } else {
    const guidanceFade = smoothstep01(
      (distanceMeters - SIGNBOARD_MAX_DISTANCE)
        / Math.max(SIGNBOARD_GUIDANCE_VISUAL_SATURATION_DISTANCE - SIGNBOARD_MAX_DISTANCE, 1e-6),
    )
    opacity = lerp(SIGNBOARD_CARD_FAR_OPACITY, SIGNBOARD_GUIDANCE_MIN_OPACITY, guidanceFade)
    scale = lerp(SIGNBOARD_CARD_FAR_SCALE, SIGNBOARD_GUIDANCE_MIN_SCALE, guidanceFade)
  }

  if (hideDistance > 0 && distanceMeters < hideDistance + SIGNBOARD_NEAR_FADE_RANGE) {
    opacity *= smoothstep01(
      (distanceMeters - hideDistance)
        / Math.max(SIGNBOARD_NEAR_FADE_RANGE, 1e-6),
    )
  }

  return {
    visible: true,
    opacity,
    scale,
  }
}

export function createSignboardReferenceSmoothingState(): SignboardReferenceSmoothingState {
  return {
    initialized: false,
    kind: null,
    nodeId: null,
    position: new THREE.Vector3(),
  }
}

export function resetSignboardReferenceSmoothingState(state: SignboardReferenceSmoothingState): void {
  state.initialized = false
  state.kind = null
  state.nodeId = null
  state.position.set(0, 0, 0)
}

export function createSignboardPlacementSmoothingState(): SignboardPlacementSmoothingState {
  return {
    initialized: false,
    xPercent: 0,
    yPercent: 0,
    scale: 1,
    opacity: 1,
  }
}

export function resetSignboardPlacementSmoothingState(state: SignboardPlacementSmoothingState): void {
  state.initialized = false
  state.xPercent = 0
  state.yPercent = 0
  state.scale = 1
  state.opacity = 1
}

export function smoothSignboardReference(
  state: SignboardReferenceSmoothingState,
  params: {
    targetWorld: THREE.Vector3 | Vector3Like
    deltaSeconds: number
    kind: SignboardReferenceKind
    nodeId: string | null
    speed?: number
  },
): THREE.Vector3 {
  copyVector3(smoothedReferenceTarget, params.targetWorld)
  const bindingChanged = state.kind !== params.kind || state.nodeId !== params.nodeId
  if (!state.initialized || bindingChanged) {
    state.position.copy(smoothedReferenceTarget)
    state.initialized = true
  } else {
    const alpha = computeFollowLerpAlpha(params.deltaSeconds, params.speed ?? DEFAULT_SIGNBOARD_REFERENCE_SMOOTH_SPEED)
    state.position.lerp(smoothedReferenceTarget, alpha)
  }
  state.kind = params.kind
  state.nodeId = params.nodeId
  return state.position
}

export function smoothSignboardPlacement(
  state: SignboardPlacementSmoothingState,
  params: {
    placement: SignboardOverlayPlacement
    deltaSeconds: number
    speed?: number
  },
): SignboardOverlayPlacement {
  const { placement } = params
  if (!state.initialized) {
    state.initialized = true
    state.xPercent = placement.xPercent
    state.yPercent = placement.yPercent
    state.scale = placement.scale
    state.opacity = placement.opacity
  } else {
    const alpha = computeFollowLerpAlpha(params.deltaSeconds, params.speed ?? DEFAULT_SIGNBOARD_PLACEMENT_SMOOTH_SPEED)
    state.xPercent = lerp(state.xPercent, placement.xPercent, alpha)
    state.yPercent = lerp(state.yPercent, placement.yPercent, alpha)
    state.scale = lerp(state.scale, placement.scale, alpha)
    state.opacity = lerp(state.opacity, placement.opacity, alpha)
  }
  return {
    ...placement,
    xPercent: state.xPercent,
    yPercent: state.yPercent,
    scale: state.scale,
    opacity: state.opacity,
  }
}

export function resolveSignboardDisplayLabel(
  explicitLabel: string | null | undefined,
  nodeName: string | null | undefined,
  fallbackId = '',
): string {
  const label = typeof explicitLabel === 'string' ? explicitLabel.trim() : ''
  if (label.length) {
    return label
  }
  const name = typeof nodeName === 'string' ? nodeName.trim() : ''
  if (name.length) {
    return name
  }
  return fallbackId
}

export function formatSignboardDistance(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    return '--'
  }
  if (distanceMeters >= 1000) {
    return `${(distanceMeters / 1000).toFixed(distanceMeters >= 10000 ? 0 : 1)} km`
  }
  if (distanceMeters >= 10) {
    return `${distanceMeters.toFixed(1)} m`
  }
  return `${distanceMeters.toFixed(2)} m`
}

export function resolveSignboardAnchorWorldPosition(
  object: THREE.Object3D,
  target = new THREE.Vector3(),
  yOffset = SIGNBOARD_WORLD_Y_OFFSET,
): THREE.Vector3 {
  anchorBox.setFromObject(object)
  if (!anchorBox.isEmpty()) {
    anchorBox.getCenter(anchorCenter)
    target.set(anchorCenter.x, anchorBox.max.y + yOffset, anchorCenter.z)
    return target
  }
  object.getWorldPosition(target)
  target.y += yOffset
  return target
}

export function resolvePurposeOverlayAnchorWorldPosition(
  object: THREE.Object3D,
  target = new THREE.Vector3(),
  options: {
    shortHeightThreshold?: number
    tallHeightThreshold?: number
    topOffset?: number
    middleRatio?: number
  } = {},
): THREE.Vector3 {
  const shortHeightThreshold = options.shortHeightThreshold ?? 1.6
  const tallHeightThreshold = Math.max(options.tallHeightThreshold ?? 5.4, shortHeightThreshold + 1e-3)
  const topOffset = options.topOffset ?? SIGNBOARD_WORLD_Y_OFFSET
  const middleRatio = options.middleRatio ?? 0.58

  purposeAnchorWorldBox.setFromObject(object)
  if (purposeAnchorWorldBox.isEmpty()) {
    object.getWorldPosition(target)
    target.y += topOffset
    return target
  }

  purposeAnchorWorldBox.getCenter(purposeAnchorWorldCenter)
  const height = Math.max(0, purposeAnchorWorldBox.max.y - purposeAnchorWorldBox.min.y)
  if (height <= shortHeightThreshold) {
    target.set(purposeAnchorWorldCenter.x, purposeAnchorWorldBox.max.y + topOffset, purposeAnchorWorldCenter.z)
    return target
  }

  const topY = purposeAnchorWorldBox.max.y + topOffset
  const middleY = purposeAnchorWorldBox.min.y + (height * middleRatio)
  if (height >= tallHeightThreshold) {
    target.set(purposeAnchorWorldCenter.x, middleY, purposeAnchorWorldCenter.z)
    return target
  }

  const blend = clamp01((height - shortHeightThreshold) / (tallHeightThreshold - shortHeightThreshold))
  target.set(
    purposeAnchorWorldCenter.x,
    lerp(topY, middleY, blend),
    purposeAnchorWorldCenter.z,
  )
  return target
}

function clampPurposeOverlayPlacement(
  placement: PurposeOverlayPlacement,
  params: {
    viewportWidth: number
    viewportHeight: number
    estimatedWidthPx: number
    estimatedHeightPx: number
    screenMarginPx: number
  },
): PurposeOverlayPlacement {
  const viewportWidth = Math.max(1, params.viewportWidth)
  const viewportHeight = Math.max(1, params.viewportHeight)
  const estimatedWidthPx = Math.max(0, params.estimatedWidthPx)
  const estimatedHeightPx = Math.max(0, params.estimatedHeightPx)
  const halfWidthPercent = ((estimatedWidthPx * 0.5) + params.screenMarginPx) / viewportWidth * 100
  const heightPercent = ((estimatedHeightPx) + params.screenMarginPx) / viewportHeight * 100

  const minX = Math.min(50, halfWidthPercent)
  const maxX = Math.max(minX, 100 - halfWidthPercent)
  const minY = Math.min(50, heightPercent)
  const maxY = Math.max(minY, 100 - (params.screenMarginPx / viewportHeight * 100))

  return {
    ...placement,
    xPercent: Math.min(Math.max(placement.xPercent, minX), maxX),
    yPercent: Math.min(Math.max(placement.yPercent, minY), maxY),
  }
}

export function computePurposeOverlayPlacement(params: {
  anchorWorld: THREE.Vector3 | Vector3Like
  referenceWorld: THREE.Vector3 | Vector3Like
  camera: THREE.Camera
  viewportWidth: number
  viewportHeight: number
  maxDistance?: number
  fadeStartDistance?: number
  fullScaleDistance?: number
  closeFadeDistance?: number
  minScreenYPercent?: number
  minScale?: number
  maxScale?: number
  screenMarginPx?: number
  estimatedWidthPx?: number
  estimatedHeightPx?: number
}): PurposeOverlayPlacement | null {
  const maxDistance = params.maxDistance ?? SIGNBOARD_MAX_DISTANCE
  const fadeStartDistance = Math.min(params.fadeStartDistance ?? SIGNBOARD_FADE_START_DISTANCE, maxDistance)
  const fullScaleDistance = Math.min(params.fullScaleDistance ?? SIGNBOARD_FULL_SCALE_DISTANCE, fadeStartDistance)
  const closeFadeDistance = Math.max(params.closeFadeDistance ?? SIGNBOARD_CLOSE_FADE_DISTANCE, 0)
  const minScreenYPercent = Math.max(params.minScreenYPercent ?? 0, 0)
  const minScale = params.minScale ?? SIGNBOARD_MIN_SCALE
  const maxScale = params.maxScale ?? SIGNBOARD_MAX_SCALE
  const screenMarginPx = Math.max(params.screenMarginPx ?? 12, 0)

  copyVector3(purposePlacementWorld, params.anchorWorld)
  copyVector3(purposePlacementReference, params.referenceWorld)

  const distanceMeters = purposePlacementWorld.distanceTo(purposePlacementReference)
  if (!Number.isFinite(distanceMeters) || distanceMeters > maxDistance) {
    return null
  }

  purposePlacementProjected.copy(purposePlacementWorld)
  purposePlacementProjected.project(params.camera)
  if (!Number.isFinite(purposePlacementProjected.x) || !Number.isFinite(purposePlacementProjected.y) || !Number.isFinite(purposePlacementProjected.z)) {
    return null
  }
  if (purposePlacementProjected.z < -1 || purposePlacementProjected.z > 1) {
    return null
  }

  const xNorm = purposePlacementProjected.x * 0.5 + 0.5
  const rawYNorm = purposePlacementProjected.y * -0.5 + 0.5
  const minScreenYNorm = minScreenYPercent / 100
  const yNorm = minScreenYNorm > 0
    ? Math.max(rawYNorm - 0.03, minScreenYNorm)
    : Math.max(rawYNorm - 0.03, 0)

  const scaleRange = Math.max(fadeStartDistance - fullScaleDistance, 1e-6)
  const scaleAmount = clamp01((distanceMeters - fullScaleDistance) / scaleRange)
  const fadeRange = Math.max(maxDistance - fadeStartDistance, 1e-6)
  const fadeAmount = clamp01((distanceMeters - fadeStartDistance) / fadeRange)
  const closeFadeAmount = closeFadeDistance > 0 ? clamp01(distanceMeters / closeFadeDistance) : 1

  const placement = clampPurposeOverlayPlacement(
    {
      xPercent: xNorm * 100,
      yPercent: yNorm * 100,
      scale: lerp(maxScale, minScale, scaleAmount),
      opacity: lerp(1, 0, fadeAmount) * closeFadeAmount,
      distanceMeters,
      distanceLabel: formatSignboardDistance(distanceMeters),
    },
    {
      viewportWidth: params.viewportWidth,
      viewportHeight: params.viewportHeight,
      estimatedWidthPx: params.estimatedWidthPx ?? 120,
      estimatedHeightPx: params.estimatedHeightPx ?? 40,
      screenMarginPx,
    },
  )

  return placement
}

function buildPurposeOverlayRect(
  placement: PurposeOverlayPlacement,
  estimatedWidthPx: number,
  estimatedHeightPx: number,
  viewportWidth: number,
  viewportHeight: number,
): { left: number; top: number; right: number; bottom: number } {
  const left = (placement.xPercent / 100) * viewportWidth - (estimatedWidthPx / 2)
  const top = (placement.yPercent / 100) * viewportHeight - estimatedHeightPx
  return {
    left,
    top,
    right: left + estimatedWidthPx,
    bottom: top + estimatedHeightPx,
  }
}

function rectsOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)
}

export function resolvePurposeOverlayPlacements(params: {
  placements: PurposeOverlayPlacementCandidate[]
  viewportWidth: number
  viewportHeight: number
  screenMarginPx?: number
}): PurposeOverlayPlacementCandidate[] {
  purposeResolvedPlacements.length = 0
  const viewportWidth = Math.max(1, params.viewportWidth)
  const viewportHeight = Math.max(1, params.viewportHeight)
  const screenMarginPx = Math.max(params.screenMarginPx ?? 12, 0)
  const sortedPlacements = params.placements
    .map((entry) => ({ ...entry }))
    .sort((a, b) => (
      a.placement.yPercent - b.placement.yPercent
      || a.placement.xPercent - b.placement.xPercent
      || a.id.localeCompare(b.id)
    ))
  const stepX = Math.max(8, Math.min(20, Math.round(viewportWidth * 0.015)))
  const stepY = Math.max(12, Math.min(28, Math.round(viewportHeight * 0.022)))
  const offsetPatterns = [
    { x: 0, y: 0 },
    { x: 0, y: -stepY },
    { x: 0, y: stepY },
    { x: stepX, y: 0 },
    { x: -stepX, y: 0 },
    { x: stepX, y: -stepY },
    { x: -stepX, y: -stepY },
    { x: stepX, y: stepY },
    { x: -stepX, y: stepY },
  ]

  for (const entry of sortedPlacements) {
    const widthPx = Math.max(36, entry.estimatedWidthPx)
    const heightPx = Math.max(28, entry.estimatedHeightPx)
    let placement = entry.placement
    let rect = buildPurposeOverlayRect(placement, widthPx, heightPx, viewportWidth, viewportHeight)
    const resolvePlacement = (candidate: PurposeOverlayPlacement): {
      placement: PurposeOverlayPlacement
      rect: { left: number; top: number; right: number; bottom: number }
    } => ({
      placement: clampPurposeOverlayPlacement(candidate, {
        viewportWidth,
        viewportHeight,
        estimatedWidthPx: widthPx,
        estimatedHeightPx: heightPx,
        screenMarginPx,
      }),
      rect: buildPurposeOverlayRect(
        clampPurposeOverlayPlacement(candidate, {
          viewportWidth,
          viewportHeight,
          estimatedWidthPx: widthPx,
          estimatedHeightPx: heightPx,
          screenMarginPx,
        }),
        widthPx,
        heightPx,
        viewportWidth,
        viewportHeight,
      ),
    })

    let conflict = purposeResolvedPlacements.some((resolved) => rectsOverlap(rect, resolved.rect))
    if (conflict) {
      for (const offset of offsetPatterns) {
        const shifted = resolvePlacement({
          ...placement,
          xPercent: placement.xPercent + (offset.x / viewportWidth) * 100,
          yPercent: placement.yPercent + (offset.y / viewportHeight) * 100,
        })
        placement = shifted.placement
        rect = shifted.rect
        conflict = purposeResolvedPlacements.some((resolved) => rectsOverlap(rect, resolved.rect))
        if (!conflict) {
          break
        }
      }
    }

    purposeResolvedPlacements.push({
      ...entry,
      placement,
      estimatedWidthPx: widthPx,
      estimatedHeightPx: heightPx,
      rect,
    })
  }

  return purposeResolvedPlacements.map(({ rect: _rect, ...entry }) => entry)
}

export function computeSignboardPlacement(params: {
  anchorWorld: THREE.Vector3 | Vector3Like
  referenceWorld: THREE.Vector3 | Vector3Like
  camera: THREE.Camera
  maxDistance?: number
  fadeStartDistance?: number
  fullScaleDistance?: number
  closeFadeDistance?: number
  minScreenYPercent?: number
  minScale?: number
  maxScale?: number
  screenMargin?: number
}): SignboardOverlayPlacement | null {
  const maxDistance = params.maxDistance ?? SIGNBOARD_MAX_DISTANCE
  const fadeStartDistance = Math.min(params.fadeStartDistance ?? SIGNBOARD_FADE_START_DISTANCE, maxDistance)
  const fullScaleDistance = Math.min(params.fullScaleDistance ?? SIGNBOARD_FULL_SCALE_DISTANCE, fadeStartDistance)
  const closeFadeDistance = Math.max(params.closeFadeDistance ?? SIGNBOARD_CLOSE_FADE_DISTANCE, 0)
  const minScreenYPercent = Math.max(params.minScreenYPercent ?? 0, 0)
  const minScale = params.minScale ?? SIGNBOARD_MIN_SCALE
  const maxScale = params.maxScale ?? SIGNBOARD_MAX_SCALE
  const screenMargin = params.screenMargin ?? SIGNBOARD_SCREEN_MARGIN
  const screenLift = 0.03

  copyVector3(placementWorld, params.anchorWorld)
  copyVector3(placementReference, params.referenceWorld)

  const distanceMeters = placementWorld.distanceTo(placementReference)
  if (!Number.isFinite(distanceMeters) || distanceMeters > maxDistance) {
    return null
  }

  projected.copy(placementWorld)
  projected.project(params.camera)
  if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y) || !Number.isFinite(projected.z)) {
    return null
  }
  if (projected.z < -1 || projected.z > 1) {
    return null
  }

  const xNorm = projected.x * 0.5 + 0.5
  const rawYNorm = projected.y * -0.5 + 0.5
  if (
    xNorm < -screenMargin
    || xNorm > 1 + screenMargin
    || rawYNorm < -screenMargin
    || rawYNorm > 1 + screenMargin
  ) {
    return null
  }

  const minScreenYNorm = minScreenYPercent / 100
  const yNorm = minScreenYNorm > 0
    ? Math.max(rawYNorm - screenLift, minScreenYNorm)
    : Math.max(rawYNorm - screenLift, 0)

  const scaleRange = Math.max(fadeStartDistance - fullScaleDistance, 1e-6)
  const scaleAmount = clamp01((distanceMeters - fullScaleDistance) / scaleRange)
  const fadeRange = Math.max(maxDistance - fadeStartDistance, 1e-6)
  const fadeAmount = clamp01((distanceMeters - fadeStartDistance) / fadeRange)
  const closeFadeAmount = closeFadeDistance > 0 ? clamp01(distanceMeters / closeFadeDistance) : 1

  return {
    xPercent: xNorm * 100,
    yPercent: yNorm * 100,
    scale: lerp(maxScale, minScale, scaleAmount),
    opacity: lerp(1, 0, fadeAmount) * closeFadeAmount,
    distanceMeters,
    distanceLabel: formatSignboardDistance(distanceMeters),
  }
}

function normalizeGuidanceInset(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, value ?? 0) : 0
}

function resolveGuidanceMarkerDimensions(
  candidate: SignboardGuidanceCandidate,
  viewportWidth: number,
  insets: SignboardGuidanceInsets,
  showLabel = candidate.showLabel !== false,
  showDistance = candidate.showDistance !== false,
): { width: number; height: number } {
  const availableWidth = Math.max(1, viewportWidth - insets.left - insets.right)
  const estimatedWidth = Number.isFinite(candidate.estimatedWidthPx)
    ? candidate.estimatedWidthPx ?? 0
    : !showLabel && !showDistance
      ? 48
      : showLabel
        ? 88 + candidate.label.length * 8
        : 88
  const minimumWidth = !showLabel && !showDistance
    ? 48
    : showLabel && showDistance
      ? 148
      : 88
  const width = Math.min(availableWidth, Math.max(minimumWidth, Math.min(236, estimatedWidth)))
  const estimatedHeight = Number.isFinite(candidate.estimatedHeightPx)
    ? candidate.estimatedHeightPx ?? 0
    : SIGNBOARD_GUIDANCE_DEFAULT_MARKER_HEIGHT_PX
  const height = Math.max(28, estimatedHeight)
  return { width, height }
}

export function isSignboardAnchorInView(
  anchorWorld: THREE.Vector3 | Vector3Like,
  camera: THREE.Camera,
): boolean {
  camera.updateWorldMatrix(true, false)
  guidanceCameraSpace.set(anchorWorld.x, anchorWorld.y, anchorWorld.z)
  guidanceCameraSpace.applyMatrix4(camera.matrixWorldInverse)
  if (
    !Number.isFinite(guidanceCameraSpace.x)
    || !Number.isFinite(guidanceCameraSpace.y)
    || !Number.isFinite(guidanceCameraSpace.z)
    || guidanceCameraSpace.z >= -1e-5
  ) {
    return false
  }

  guidanceProjected.set(anchorWorld.x, anchorWorld.y, anchorWorld.z).project(camera)
  return (
    Number.isFinite(guidanceProjected.x)
    && Number.isFinite(guidanceProjected.y)
    && Number.isFinite(guidanceProjected.z)
    && guidanceProjected.x >= -1
    && guidanceProjected.x <= 1
    && guidanceProjected.y >= -1
    && guidanceProjected.y <= 1
    && guidanceProjected.z >= -1
    && guidanceProjected.z <= 1
  )
}

export interface SignboardNodeVisibilityOptions {
  occlusionRoots?: readonly (THREE.Object3D | null | undefined)[]
  occlusionDistanceBias?: number
}

export interface SignboardNodeVisibilityResult {
  visible: boolean
  inFrustum: boolean
  occlusionChecked: boolean
}

export interface SignboardVisibilitySchedulingState {
  initialized: boolean
  generation: number
  lastSignificantMotionAtMs: number
  referenceCameraPosition: THREE.Vector3
  referenceCameraQuaternion: THREE.Quaternion
}

export interface SignboardVisibilitySchedulingResult {
  moving: boolean
  settled: boolean
  generation: number
}

export const SIGNBOARD_VISIBILITY_SETTLE_MS = 500
export const SIGNBOARD_VISIBILITY_MOVE_THRESHOLD_M = 0.1
export const SIGNBOARD_VISIBILITY_ROTATION_THRESHOLD_DEG = 0.35

export function createSignboardVisibilitySchedulingState(): SignboardVisibilitySchedulingState {
  return {
    initialized: false,
    generation: 0,
    lastSignificantMotionAtMs: 0,
    referenceCameraPosition: new THREE.Vector3(),
    referenceCameraQuaternion: new THREE.Quaternion(),
  }
}

export function resetSignboardVisibilitySchedulingState(
  state: SignboardVisibilitySchedulingState,
): void {
  state.initialized = false
  state.generation = 0
  state.lastSignificantMotionAtMs = 0
  state.referenceCameraPosition.set(0, 0, 0)
  state.referenceCameraQuaternion.identity()
}

export function updateSignboardVisibilitySchedulingState(
  state: SignboardVisibilitySchedulingState,
  params: {
    cameraPosition: THREE.Vector3
    cameraQuaternion: THREE.Quaternion
    nowMs: number
    settleMs?: number
    moveThresholdM?: number
    rotationThresholdDeg?: number
  },
): SignboardVisibilitySchedulingResult {
  if (!state.initialized) {
    state.initialized = true
    state.generation = 1
    state.lastSignificantMotionAtMs = params.nowMs
    state.referenceCameraPosition.copy(params.cameraPosition)
    state.referenceCameraQuaternion.copy(params.cameraQuaternion)
    return {
      moving: true,
      settled: false,
      generation: state.generation,
    }
  }

  const moveThresholdM = Math.max(0, params.moveThresholdM ?? SIGNBOARD_VISIBILITY_MOVE_THRESHOLD_M)
  const rotationThresholdRad = THREE.MathUtils.degToRad(
    Math.max(0, params.rotationThresholdDeg ?? SIGNBOARD_VISIBILITY_ROTATION_THRESHOLD_DEG),
  )
  const moved = (
    state.referenceCameraPosition.distanceToSquared(params.cameraPosition)
      >= moveThresholdM * moveThresholdM
    || state.referenceCameraQuaternion.angleTo(params.cameraQuaternion) >= rotationThresholdRad
  )
  if (moved) {
    state.generation += 1
    state.lastSignificantMotionAtMs = params.nowMs
    state.referenceCameraPosition.copy(params.cameraPosition)
    state.referenceCameraQuaternion.copy(params.cameraQuaternion)
  }

  const settleMs = Math.max(0, params.settleMs ?? SIGNBOARD_VISIBILITY_SETTLE_MS)
  return {
    moving: moved,
    settled: !moved && params.nowMs - state.lastSignificantMotionAtMs >= settleMs,
    generation: state.generation,
  }
}

export function isSignboardObjectEffectivelyVisible(
  object: THREE.Object3D | null | undefined,
): boolean {
  let current = object
  while (current) {
    if (current.visible === false) {
      return false
    }
    current = current.parent
  }
  return true
}

function resolveSignboardCameraNear(camera: THREE.Camera): number {
  const near = (camera as THREE.Camera & { near?: unknown }).near
  return typeof near === 'number' && Number.isFinite(near) && near > 0
    ? near
    : 0.1
}

function isSignboardSampleInFrontOfCamera(
  sampleWorld: THREE.Vector3,
  camera: THREE.Camera,
): boolean {
  const cameraNear = resolveSignboardCameraNear(camera)
  signboardVisibilityCameraSpace
    .copy(sampleWorld)
    .applyMatrix4(camera.matrixWorldInverse)
  return (
    Number.isFinite(signboardVisibilityCameraSpace.x)
    && Number.isFinite(signboardVisibilityCameraSpace.y)
    && Number.isFinite(signboardVisibilityCameraSpace.z)
    && signboardVisibilityCameraSpace.z < -cameraNear
  )
}

function isSignboardVisibilityMaterialOpaque(material: THREE.Material | null | undefined): boolean {
  if (!material || material.visible === false || material.colorWrite === false || material.depthWrite === false) {
    return false
  }
  const opacity = Number.isFinite(material.opacity) ? material.opacity : 1
  return material.transparent !== true || opacity >= SIGNBOARD_OCCLUSION_MIN_OPACITY
}

function isSignboardIntersectionOccluder(intersection: THREE.Intersection): boolean {
  const object = intersection.object as THREE.Mesh
  if (object?.isMesh !== true || !isSignboardObjectEffectivelyVisible(object)) {
    return false
  }
  const materials = Array.isArray(object.material) ? object.material : [object.material]
  return materials.some(isSignboardVisibilityMaterialOpaque)
}

function isSignboardIntersectionOwnedByNode(
  intersection: THREE.Intersection,
  targetObject: THREE.Object3D,
): boolean {
  const targetNodeId = typeof targetObject.userData?.nodeId === 'string'
    ? targetObject.userData.nodeId
    : ''
  let current: THREE.Object3D | null = intersection.object
  while (current) {
    if (current === targetObject) {
      return true
    }
    if (targetNodeId && current.userData?.nodeId === targetNodeId) {
      return true
    }
    current = current.parent
  }
  return false
}

function isSignboardSampleOccluded(params: {
  sampleWorld: THREE.Vector3
  targetObject: THREE.Object3D
  camera: THREE.Camera
  occlusionRoots: readonly THREE.Object3D[]
  distanceBias: number
}): boolean {
  signboardVisibilityCameraPosition.setFromMatrixPosition(params.camera.matrixWorld)
  signboardVisibilityDirection
    .copy(params.sampleWorld)
    .sub(signboardVisibilityCameraPosition)
  const distance = signboardVisibilityDirection.length()
  const cameraNear = resolveSignboardCameraNear(params.camera)
  if (!Number.isFinite(distance) || distance <= cameraNear) {
    return false
  }

  const far = distance - Math.max(params.distanceBias, 0)
  if (far <= cameraNear) {
    return false
  }
  signboardVisibilityDirection.multiplyScalar(1 / distance)
  signboardVisibilityRaycaster.set(
    signboardVisibilityCameraPosition,
    signboardVisibilityDirection,
  )
  signboardVisibilityRaycaster.near = Math.max(0, cameraNear)
  signboardVisibilityRaycaster.far = far
  signboardVisibilityRaycaster.layers.mask = params.camera.layers.mask

  const intersections = signboardVisibilityRaycaster.intersectObjects(
    params.occlusionRoots as THREE.Object3D[],
    true,
  )
  for (const intersection of intersections) {
    if (!isSignboardIntersectionOccluder(intersection)) {
      continue
    }
    if (isSignboardIntersectionOwnedByNode(intersection, params.targetObject)) {
      continue
    }
    return true
  }
  return false
}

export function isSignboardNodeInCameraFrustum(
  object: THREE.Object3D | null | undefined,
  anchorWorld: THREE.Vector3 | Vector3Like,
  camera: THREE.Camera,
): boolean {
  if (!object || !isSignboardObjectEffectivelyVisible(object)) {
    return false
  }
  camera.updateWorldMatrix(true, false)
  signboardVisibilityViewProjection.multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  )
  signboardVisibilityFrustum.setFromProjectionMatrix(signboardVisibilityViewProjection)

  signboardVisibilityBox.setFromObject(object)
  if (signboardVisibilityBox.isEmpty()) {
    copyVector3(signboardVisibilityAnchor, anchorWorld)
    return signboardVisibilityFrustum.containsPoint(signboardVisibilityAnchor)
  }
  signboardVisibilityBox.getBoundingSphere(signboardVisibilitySphere)
  return signboardVisibilityFrustum.intersectsSphere(signboardVisibilitySphere)
}

export function evaluateSignboardNodeVisibility(
  object: THREE.Object3D | null | undefined,
  anchorWorld: THREE.Vector3 | Vector3Like,
  camera: THREE.Camera,
  options: SignboardNodeVisibilityOptions = {},
): SignboardNodeVisibilityResult {
  if (!object || !isSignboardObjectEffectivelyVisible(object)) {
    return { visible: false, inFrustum: false, occlusionChecked: false }
  }
  if (!isSignboardNodeInCameraFrustum(object, anchorWorld, camera)) {
    return { visible: false, inFrustum: false, occlusionChecked: false }
  }

  const occlusionRoots = (options.occlusionRoots ?? [])
    .filter((root): root is THREE.Object3D => Boolean(root))
  if (!occlusionRoots.length) {
    return { visible: true, inFrustum: true, occlusionChecked: false }
  }

  copyVector3(signboardVisibilityAnchor, anchorWorld)
  signboardVisibilityBox.getCenter(signboardVisibilityCenter)
  const samples = [signboardVisibilityAnchor]
  if (signboardVisibilityCenter.distanceToSquared(signboardVisibilityAnchor) > 1e-6) {
    samples.push(signboardVisibilityCenter)
  }

  let sampleCount = 0
  for (const sample of samples) {
    if (!isSignboardSampleInFrontOfCamera(sample, camera)) {
      continue
    }
    sampleCount += 1
    if (!isSignboardSampleOccluded({
      sampleWorld: sample,
      targetObject: object,
      camera,
      occlusionRoots,
      distanceBias: options.occlusionDistanceBias ?? SIGNBOARD_OCCLUSION_DISTANCE_BIAS,
    })) {
      return { visible: true, inFrustum: true, occlusionChecked: true }
    }
  }

  return {
    visible: false,
    inFrustum: true,
    occlusionChecked: sampleCount > 0,
  }
}

export function computeSignboardGuidanceEntries(params: {
  candidates: SignboardGuidanceCandidate[]
  camera: THREE.Camera
  viewportWidth: number
  viewportHeight: number
  safeArea?: Partial<SignboardGuidanceInsets>
  maxDistance?: number
  maxEntries?: number
}): SignboardGuidanceEntry[] {
  const viewportWidth = Math.max(1, params.viewportWidth)
  const viewportHeight = Math.max(1, params.viewportHeight)
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight)) {
    return []
  }

  const defaultInset = SIGNBOARD_GUIDANCE_DEFAULT_INSET_PX
  const insets: SignboardGuidanceInsets = {
    top: normalizeGuidanceInset(params.safeArea?.top ?? defaultInset),
    right: normalizeGuidanceInset(params.safeArea?.right ?? defaultInset),
    bottom: normalizeGuidanceInset(params.safeArea?.bottom ?? defaultInset),
    left: normalizeGuidanceInset(params.safeArea?.left ?? defaultInset),
  }
  const fallbackMinDistance = params.maxDistance
    ?? SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE
  const requestedMaxEntries = params.maxEntries ?? SIGNBOARD_GUIDANCE_MAX_ENTRIES
  const maxEntries = Number.isFinite(requestedMaxEntries)
    ? Math.max(0, Math.floor(requestedMaxEntries))
    : SIGNBOARD_GUIDANCE_MAX_ENTRIES
  if (maxEntries === 0) {
    return []
  }
  params.camera.updateWorldMatrix(true, false)
  const sortedCandidates = params.candidates
    .filter((candidate) => (
      candidate.nodeId.trim().length > 0
      && Number.isFinite(candidate.distanceMeters)
      && candidate.distanceMeters >= 0
      && Number.isFinite(candidate.anchorWorld.x)
      && Number.isFinite(candidate.anchorWorld.y)
      && Number.isFinite(candidate.anchorWorld.z)
    ))
    .slice()
    .sort((a, b) => a.distanceMeters - b.distanceMeters || a.nodeId.localeCompare(b.nodeId))

  const entries: SignboardGuidanceEntry[] = []
  const seenNodeIds = new Set<string>()

  for (const candidate of sortedCandidates) {
    if (seenNodeIds.has(candidate.nodeId)) {
      continue
    }

    guidanceProjected
      .set(candidate.anchorWorld.x, candidate.anchorWorld.y, candidate.anchorWorld.z)
      .project(params.camera)
    if (
      !Number.isFinite(guidanceProjected.x)
      || !Number.isFinite(guidanceProjected.y)
      || !Number.isFinite(guidanceProjected.z)
      || guidanceProjected.z < -1
      || guidanceProjected.z > 1
    ) {
      continue
    }
    const presentation = computeSignboardDistancePresentation(
      candidate.distanceMeters,
      candidate.nearHideDistance,
    )
    if (!presentation.visible) {
      continue
    }
    const showCardPointer = candidate.cardVisible === true
      && candidate.distanceMeters <= SIGNBOARD_MAX_DISTANCE
    const showLabel = candidate.showLabel !== false && !showCardPointer
    const showDistance = candidate.showDistance !== false && !showCardPointer

    if (
      guidanceProjected.x < -1
      || guidanceProjected.x > 1
      || guidanceProjected.y < -1
      || guidanceProjected.y > 1
      || candidate.distanceMeters <= resolveSignboardDirectionGuidanceMinDistance(
        candidate.directionGuidanceMinDistance ?? fallbackMinDistance,
      )
    ) {
      continue
    }
    seenNodeIds.add(candidate.nodeId)

    const { width, height } = resolveGuidanceMarkerDimensions(
      candidate,
      viewportWidth,
      insets,
      showLabel,
      showDistance,
    )
    const projectedX = (guidanceProjected.x * 0.5 + 0.5) * viewportWidth
    const projectedY = (1 - (guidanceProjected.y * 0.5 + 0.5)) * viewportHeight
    const rawX = showCardPointer
      ? Math.min(
          Math.max(projectedX, insets.left + width / 2),
          viewportWidth - insets.right - width / 2,
        )
      : projectedX
    const rawY = showCardPointer
      ? Math.max(
          insets.top + height / 2,
          projectedY - SIGNBOARD_GUIDANCE_CARD_POINTER_OFFSET_PX,
        )
      : projectedY
    guidanceCameraSpace
      .set(candidate.anchorWorld.x, candidate.anchorWorld.y, candidate.anchorWorld.z)
      .applyMatrix4(params.camera.matrixWorldInverse)
    const arrowAngleDeg = (
      Number.isFinite(guidanceCameraSpace.x)
      && Number.isFinite(guidanceCameraSpace.z)
      && Math.hypot(guidanceCameraSpace.x, guidanceCameraSpace.z) > 1e-6
    )
      ? Math.atan2(guidanceCameraSpace.x, -guidanceCameraSpace.z) * 180 / Math.PI
      : 0

    entries.push({
      nodeId: candidate.nodeId,
      label: candidate.label,
      distanceMeters: candidate.distanceMeters,
      distanceLabel: formatSignboardDistance(candidate.distanceMeters),
      xPercent: rawX / viewportWidth * 100,
      yPercent: rawY / viewportHeight * 100,
      anchorXPercent: rawX / viewportWidth * 100,
      anchorYPercent: rawY / viewportHeight * 100,
      arrowAngleDeg,
      scale: presentation.scale,
      opacity: presentation.opacity,
      showLabel,
      showDistance,
      estimatedWidthPx: width,
      estimatedHeightPx: height,
    })
    if (entries.length >= maxEntries) {
      break
    }
  }

  return entries
}
