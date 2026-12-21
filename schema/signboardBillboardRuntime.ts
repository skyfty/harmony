import * as THREE from 'three'
import {
  DEFAULT_SIGNBOARD_PRESENTATION_OPTIONS,
  SIGNBOARD_MAX_DISTANCE,
  SIGNBOARD_WORLD_Y_OFFSET,
  computeSignboardGuidanceEntries,
  computeSignboardDistancePresentation,
  createSignboardVisibilitySchedulingState,
  evaluateSignboardNodeVisibility,
  formatSignboardDistance,
  isSignboardNodeInCameraFrustum,
  isSignboardObjectEffectivelyVisible,
  resetSignboardVisibilitySchedulingState,
  SIGNBOARD_VISIBILITY_SETTLE_MS,
  updateSignboardVisibilitySchedulingState,
  type SignboardDisplayOptions,
  type SignboardGuidanceEntry,
  type SignboardGuidanceInsets,
  type SignboardDistancePresentation,
  type SignboardPresentationOptions,
} from './signboardOverlay'
import { createCanvas, type HarmonyCanvas, type HarmonyCanvas2DContext } from './canvas'

type SignboardCanvas = HarmonyCanvas
type SignboardCanvasContext = HarmonyCanvas2DContext

interface SignboardRuntimeEntry {
  sprite: THREE.Sprite
  material: THREE.SpriteMaterial
  texture: THREE.CanvasTexture
  canvas: SignboardCanvas
  context: HarmonyCanvas2DContext
  labelText: string
  distanceText: string
  showLabel: boolean
  showDistance: boolean
  punchBadgeVisible: boolean
  worldWidth: number
  worldHeight: number
  lastDistanceLabelUpdateMs: number
}

interface SignboardVisibilityCacheEntry {
  object: THREE.Object3D
  anchorPosition: THREE.Vector3
  checkedGeneration: number
  anchorChangedAtMs: number
  inFrustum: boolean
  visible: boolean
}

interface SignboardFrameState {
  nodeId: string
  object: THREE.Object3D | null
  label: string
  punchBadgeVisible: boolean
  displayOptions: SignboardPresentationOptions
  anchorPosition: THREE.Vector3
  distanceMeters: number
  presentation: SignboardDistancePresentation
  distanceText: string
  effectivelyVisible: boolean
  visibleForCamera: boolean
  cardWouldRender: boolean
}

const signboardEntries = new Map<string, SignboardRuntimeEntry>()
const signboardVisibilityCache = new Map<string, SignboardVisibilityCacheEntry>()
const signboardFrameStates = new Map<string, SignboardFrameState>()
const signboardVisibilityScheduling = createSignboardVisibilitySchedulingState()
const signboardCameraScratch = new THREE.Vector3()
const signboardCameraQuaternionScratch = new THREE.Quaternion()
const SIGNBOARD_VISIBILITY_QUERY_BUDGET = 1
const SIGNBOARD_VISIBILITY_ANCHOR_EPSILON_SQ = 1e-4

export interface SignboardBillboardStyle {
  backgroundTopColor: string
  backgroundMiddleColor: string
  backgroundBottomColor: string
  borderColor: string
  glowColor: string
  sheenColor: string
  labelColor: string
  distanceColor: string
  dividerColor: string
  textShadowColor: string
  textStrokeColor?: string
  distanceStrokeColor?: string
  textStrokeWidth?: number
  shadowColor: string
  shadowBlur: number
  shadowOffsetY: number
  punchBadgeBackgroundTopColor: string
  punchBadgeBackgroundBottomColor: string
  punchBadgeBorderColor: string
  punchBadgeTextColor: string
  punchBadgeShadowColor: string
  distanceTextAccentColor: string
}

export interface SignboardRuntimeFrameMetrics {
  durationMs: number
  signboardCount: number
  visibleBillboardCount: number
  frustumChecks: number
  visibilityCacheHits: number
  occlusionChecks: number
  occlusionMs: number
  textureRedraws: number
  guidanceCandidateCount: number
  guidanceEntryCount: number
}

export interface SignboardRuntimeDiagnostics {
  skipOcclusionChecks?: boolean
  skipGuidance?: boolean
  onMetrics?: (metrics: SignboardRuntimeFrameMetrics) => void
}

const TEXTURE_DPR = 2
const CARD_PADDING_X = 24
const CARD_PADDING_Y = 16
const CONTENT_GAP = 16
const LABEL_FONT_MAX = 28
const LABEL_FONT_MIN = 18
const CARD_MIN_WIDTH = 280
const CARD_MAX_WIDTH = 460
const WORLD_HEIGHT = 1.16
const BILLBOARD_WORLD_Y_OFFSET = 0.55
const PUNCH_BADGE_DIAMETER = 24
const PUNCH_BADGE_GAP = 10
const PUNCH_BADGE_TEXT = '✓'
const DISTANCE_LABEL_REFRESH_INTERVAL_MS = 150

const DEFAULT_SIGNBOARD_BILLBOARD_STYLE: SignboardBillboardStyle = {
  backgroundTopColor: 'rgba(255, 255, 255, 0.28)',
  backgroundMiddleColor: 'rgba(204, 226, 242, 0.18)',
  backgroundBottomColor: 'rgba(146, 179, 202, 0.10)',
  borderColor: 'rgba(255, 255, 255, 0.34)',
  glowColor: 'rgba(122, 196, 255, 0.10)',
  sheenColor: 'rgba(255, 255, 255, 0.08)',
  labelColor: '#f8fcff',
  distanceColor: 'rgba(231, 244, 255, 0.82)',
  dividerColor: 'rgba(255, 255, 255, 0.18)',
  textShadowColor: 'rgba(255, 255, 255, 0.14)',
  textStrokeColor: 'rgba(0, 0, 0, 0.72)',
  distanceStrokeColor: 'rgba(255, 255, 255, 0.84)',
  textStrokeWidth: 1.4,
  shadowColor: 'rgba(255, 255, 255, 0.12)',
  shadowBlur: 6,
  shadowOffsetY: 1,
  punchBadgeBackgroundTopColor: 'rgba(242, 255, 248, 0.98)',
  punchBadgeBackgroundBottomColor: 'rgba(226, 255, 239, 0.94)',
  punchBadgeBorderColor: 'rgba(255, 207, 102, 0.42)',
  punchBadgeTextColor: '#c88c12',
  punchBadgeShadowColor: 'rgba(255, 196, 77, 0.28)',
  distanceTextAccentColor: '#c88c12',
}

function resolveStyle(appearance?: Partial<SignboardBillboardStyle>): SignboardBillboardStyle {
  return {
    ...DEFAULT_SIGNBOARD_BILLBOARD_STYLE,
    ...(appearance ?? {}),
  }
}

function readNowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

function resolveSignboardBillboardAnchor(
  object: THREE.Object3D,
  target: THREE.Vector3,
): THREE.Vector3 {
  object.getWorldPosition(target)
  target.y += SIGNBOARD_WORLD_Y_OFFSET + BILLBOARD_WORLD_Y_OFFSET
  return target
}

function hideSignboardEntry(entry: SignboardRuntimeEntry | null | undefined): void {
  if (!entry) {
    return
  }
  entry.sprite.visible = false
  entry.material.opacity = 0
}

function resolveSignboardVisibility(params: {
  camera: THREE.Camera
  states: readonly SignboardFrameState[]
  signboardNodeIds: Set<string>
  occlusionRoots?: readonly (THREE.Object3D | null | undefined)[]
  diagnostics?: SignboardRuntimeDiagnostics
  metrics?: SignboardRuntimeFrameMetrics
}): void {
  const pending: SignboardFrameState[] = []
  const nowMs = readNowMs()
  params.camera.updateWorldMatrix(true, false)
  params.camera.getWorldPosition(signboardCameraScratch)
  params.camera.getWorldQuaternion(signboardCameraQuaternionScratch)
  const scheduling = updateSignboardVisibilitySchedulingState(
    signboardVisibilityScheduling,
    {
      cameraPosition: signboardCameraScratch,
      cameraQuaternion: signboardCameraQuaternionScratch,
      nowMs,
    },
  )

  params.states.forEach((state) => {
    const {
      object,
      displayOptions,
      anchorPosition,
      presentation,
    } = state
    state.visibleForCamera = false
    if (!displayOptions.hideWhenNotVisible) {
      signboardVisibilityCache.delete(state.nodeId)
      state.visibleForCamera = true
      return
    }
    if (!object || !state.effectivelyVisible) {
      signboardVisibilityCache.delete(state.nodeId)
      return
    }

    if (
      !presentation.visible
      || (!state.cardWouldRender && !displayOptions.showDirectionGuidance)
    ) {
      signboardVisibilityCache.delete(state.nodeId)
      return
    }

    let cached = signboardVisibilityCache.get(state.nodeId)
    if (cached && cached.object !== object) {
      signboardVisibilityCache.delete(state.nodeId)
      cached = undefined
    }
    if (cached) {
      if (
        cached.anchorPosition.distanceToSquared(anchorPosition)
        > SIGNBOARD_VISIBILITY_ANCHOR_EPSILON_SQ
      ) {
        cached.anchorPosition.copy(anchorPosition)
        cached.anchorChangedAtMs = nowMs
        cached.checkedGeneration = -1
        cached.inFrustum = false
      }
    }
    if (
      cached
      && !scheduling.moving
      && cached.inFrustum
      && cached.checkedGeneration === scheduling.generation
    ) {
      if (params.metrics) {
        params.metrics.visibilityCacheHits += 1
      }
      state.visibleForCamera = cached.visible
      return
    }

    const inFrustum = isSignboardNodeInCameraFrustum(
      object,
      anchorPosition,
      params.camera,
    )
    if (params.metrics) {
      params.metrics.frustumChecks += 1
    }
    if (!inFrustum) {
      return
    }

    // Once an occlusion result is confirmed for a camera generation, stable
    // frames reuse it without rebuilding the object's world bounds. During
    // motion, frustum membership follows the camera while raycasting remains
    // deferred because it walks the scene bounds and BVH data.
    if (
      scheduling.moving
      || params.diagnostics?.skipOcclusionChecks
      || !scheduling.settled
      || (
        cached
        && nowMs - cached.anchorChangedAtMs < SIGNBOARD_VISIBILITY_SETTLE_MS
      )
    ) {
      state.visibleForCamera = !(cached && !cached.visible && cached.inFrustum)
      return
    }
    state.visibleForCamera = true
    pending.push(state)
  })

  for (const nodeId of signboardVisibilityCache.keys()) {
    if (!params.signboardNodeIds.has(nodeId)) {
      signboardVisibilityCache.delete(nodeId)
    }
  }

  pending
    .sort((left, right) => (
      left.distanceMeters - right.distanceMeters
      || left.nodeId.localeCompare(right.nodeId)
    ))
    .slice(0, SIGNBOARD_VISIBILITY_QUERY_BUDGET)
    .forEach((entry) => {
      let visible = true
      const occlusionStartedAt = params.metrics ? readNowMs() : 0
      try {
        visible = evaluateSignboardNodeVisibility(
          entry.object,
          entry.anchorPosition,
          params.camera,
          { occlusionRoots: params.occlusionRoots },
        ).visible
      } catch {
        // A failed visibility query should not make important signboards disappear.
      }
      if (params.metrics) {
        params.metrics.occlusionChecks += 1
        params.metrics.occlusionMs += Math.max(0, readNowMs() - occlusionStartedAt)
      }
      signboardVisibilityCache.set(entry.nodeId, {
        object: entry.object!,
        anchorPosition: entry.anchorPosition.clone(),
        checkedGeneration: scheduling.generation,
        anchorChangedAtMs: nowMs,
        inFrustum: true,
        visible,
      })
      entry.visibleForCamera = visible
    })
}

function measureTextWidth(context: SignboardCanvasContext, text: string): number {
  return context.measureText(text).width
}

function drawOutlinedCanvasText(
  context: SignboardCanvasContext,
  text: string,
  x: number,
  y: number,
  font: string,
  fillColor: string,
  strokeColor: string,
  strokeWidth: number,
): void {
  context.font = font
  context.lineJoin = 'round'
  context.lineCap = 'round'
  context.lineWidth = Math.max(0.8, strokeWidth)
  context.strokeStyle = strokeColor
  context.strokeText(text, x, y)
  context.fillStyle = fillColor
  context.fillText(text, x, y)
}

function fitLabelFontSize(context: SignboardCanvasContext, label: string, maxWidth: number): number {
  let fontSize = LABEL_FONT_MAX
  while (fontSize > LABEL_FONT_MIN) {
    context.font = `700 ${fontSize}px sans-serif`
    if (measureTextWidth(context, label) <= maxWidth) {
      return fontSize
    }
    fontSize -= 1
  }
  return LABEL_FONT_MIN
}

function quantizeSignboardDistance(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    return distanceMeters
  }
  const step = distanceMeters < 10
    ? 0.2
    : distanceMeters < 50
      ? 0.5
      : distanceMeters < 200
        ? 1
        : distanceMeters < 1000
          ? 5
          : 10
  return Math.round(distanceMeters / step) * step
}

function drawPunchBadge(context: SignboardCanvasContext, centerX: number, centerY: number, style: SignboardBillboardStyle, fontSize: number, diameter: number): void {
  const radius = diameter / 2
  const fill = context.createLinearGradient(centerX - radius, centerY - radius, centerX + radius, centerY + radius)
  fill.addColorStop(0, 'rgba(255, 250, 235, 0.98)')
  fill.addColorStop(1, 'rgba(255, 240, 200, 0.96)')
  context.beginPath()
  context.arc(centerX, centerY, radius, 0, Math.PI * 2)
  context.fillStyle = fill
  context.fill()
  context.lineWidth = 1.1
  context.strokeStyle = style.punchBadgeBorderColor
  context.stroke()
  context.shadowColor = style.punchBadgeShadowColor
  context.shadowBlur = 5
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = style.punchBadgeTextColor
  context.font = `700 ${fontSize}px sans-serif`
  context.fillText(PUNCH_BADGE_TEXT, centerX, centerY - 0.5)
}

function drawSignboardTexture(entry: SignboardRuntimeEntry, style: SignboardBillboardStyle): void {
  const context = entry.context
  const label = entry.labelText || ''
  const distance = entry.distanceText || ''
  const showLabel = entry.showLabel && label.length > 0
  const showDistance = entry.showDistance && distance.length > 0
  const showPunchBadge = entry.punchBadgeVisible
  const showText = showLabel || showDistance

  context.resetTransform?.()
  context.clearRect(0, 0, entry.canvas.width, entry.canvas.height)
  context.scale(TEXTURE_DPR, TEXTURE_DPR)

  if (!showText && !showPunchBadge) {
    const cardWidth = CARD_PADDING_X * 2
    const cardHeight = Math.ceil(CARD_PADDING_Y * 2 + 8)
    if (entry.canvas.width !== cardWidth * TEXTURE_DPR) {
      entry.canvas.width = cardWidth * TEXTURE_DPR
    }
    if (entry.canvas.height !== cardHeight * TEXTURE_DPR) {
      entry.canvas.height = cardHeight * TEXTURE_DPR
    }
    context.resetTransform?.()
    context.scale(TEXTURE_DPR, TEXTURE_DPR)
    entry.texture.needsUpdate = true
    entry.worldWidth = Math.max(0.9, (cardWidth / cardHeight) * WORLD_HEIGHT)
    entry.worldHeight = WORLD_HEIGHT
    return
  }

  const maxTextWidth = CARD_MAX_WIDTH - CARD_PADDING_X * 2 - CONTENT_GAP - 64
  const labelFontSize = showLabel ? fitLabelFontSize(context, label, maxTextWidth) : 24
  const distanceFontSize = showLabel ? labelFontSize : 24
  const punchBadgeFontSize = showLabel ? labelFontSize : 24
  const punchBadgeDiameter = Math.max(PUNCH_BADGE_DIAMETER, Math.round(labelFontSize * 1.35))
  const punchBadgeGap = showPunchBadge ? Math.max(PUNCH_BADGE_GAP, Math.round(labelFontSize * 0.72)) : 0

  context.font = `700 ${labelFontSize}px sans-serif`
  const labelWidth = showLabel ? measureTextWidth(context, label) : 0
  context.font = `600 ${distanceFontSize}px sans-serif`
  const distanceWidth = showDistance ? measureTextWidth(context, distance) : 0

  const labelAreaWidth = showLabel ? Math.min(Math.max(labelWidth, 136), 280) : 0
  const distanceAreaWidth = showDistance ? Math.min(Math.max(distanceWidth + 24, 72), 108) : 0
  const badgeAreaWidth = showPunchBadge ? punchBadgeDiameter + punchBadgeGap : 0
  const textGap = showLabel && showDistance ? CONTENT_GAP : 0
  const contentWidth = labelAreaWidth + textGap + distanceAreaWidth + badgeAreaWidth
  const minimumCardWidth = showLabel && showDistance ? CARD_MIN_WIDTH : 0
  const cardWidth = Math.min(
    CARD_MAX_WIDTH,
    Math.max(minimumCardWidth, Math.ceil(contentWidth + CARD_PADDING_X * 2)),
  )
  const contentHeight = showText
    ? Math.max(labelFontSize, distanceFontSize)
    : punchBadgeDiameter
  const cardHeight = Math.ceil(
    CARD_PADDING_Y * 2 + contentHeight + 8,
  )

  const canvasWidth = cardWidth * TEXTURE_DPR
  const canvasHeight = cardHeight * TEXTURE_DPR
  if (entry.canvas.width !== canvasWidth) {
    entry.canvas.width = canvasWidth
  }
  if (entry.canvas.height !== canvasHeight) {
    entry.canvas.height = canvasHeight
  }

  context.resetTransform?.()
  context.scale(TEXTURE_DPR, TEXTURE_DPR)

  context.textBaseline = 'middle'
  context.shadowColor = style.textShadowColor
  context.shadowBlur = style.shadowBlur
  context.shadowOffsetY = style.shadowOffsetY

  const baselineY = cardHeight / 2 + 1
  const leftTextX = CARD_PADDING_X
  const labelRightLimit = leftTextX + labelAreaWidth
  const labelText = label.length ? label : ' '
  if (showLabel) {
    context.textAlign = 'left'
    drawOutlinedCanvasText(
      context,
      labelText,
      leftTextX,
      baselineY,
      `800 ${labelFontSize}px sans-serif`,
      style.labelColor,
      style.textStrokeColor ?? 'rgba(0, 0, 0, 0.72)',
      style.textStrokeWidth ?? 1.4,
    )
  }

  const distanceX = cardWidth - CARD_PADDING_X - badgeAreaWidth - 4
  if (showLabel && showDistance) {
    const markerDotX = Math.min(
      distanceX - distanceAreaWidth - CONTENT_GAP / 2,
      labelRightLimit + CONTENT_GAP / 2,
    )
    context.shadowColor = 'transparent'
    context.fillStyle = style.distanceTextAccentColor
    context.beginPath()
    context.arc(markerDotX, baselineY, 1.25, 0, Math.PI * 2)
    context.fill()
  }

  if (showDistance) {
    context.textAlign = 'right'
    context.shadowColor = style.textShadowColor
    context.shadowBlur = Math.max(0, style.shadowBlur - 2)
    drawOutlinedCanvasText(
      context,
      distance,
      distanceX,
      baselineY,
      `700 ${distanceFontSize}px sans-serif`,
      style.distanceTextAccentColor,
      style.distanceStrokeColor ?? style.textStrokeColor ?? 'rgba(0, 0, 0, 0.72)',
      (style.textStrokeWidth ?? 1.4) * 0.82,
    )
  }

  if (showPunchBadge) {
    drawPunchBadge(context, cardWidth - CARD_PADDING_X - punchBadgeDiameter / 2, baselineY, style, punchBadgeFontSize, punchBadgeDiameter)
  }

  context.shadowColor = 'transparent'
  context.fillStyle = style.sheenColor
  context.fillRect(cardWidth - 34, 6, 20, 1)

  entry.texture.needsUpdate = true
  entry.worldWidth = Math.max(0.9, (cardWidth / cardHeight) * WORLD_HEIGHT)
  entry.worldHeight = WORLD_HEIGHT
}

function createSignboardEntry(
  scene: THREE.Scene,
  nodeId: string,
  labelText: string,
  distanceText: string,
  displayOptions: SignboardDisplayOptions,
  punchBadgeVisible: boolean,
  style: SignboardBillboardStyle,
): SignboardRuntimeEntry {
  const canvas = createCanvas(CARD_MIN_WIDTH * TEXTURE_DPR, 180 * TEXTURE_DPR)
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Unable to acquire a 2D context for signboard billboards')
  }

  const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const sprite = new THREE.Sprite(material)
  sprite.center.set(0.5, 0)
  sprite.name = `SignboardBillboard:${nodeId}`
  sprite.renderOrder = 5000
  sprite.userData.harmonyRuntimeSignboardBillboard = true
  scene.add(sprite)

  const entry: SignboardRuntimeEntry = {
    sprite,
    material,
    texture,
    canvas,
    context,
    labelText,
    distanceText,
    showLabel: displayOptions.showLabel,
    showDistance: displayOptions.showDistance,
    punchBadgeVisible,
    worldWidth: 1,
    worldHeight: WORLD_HEIGHT,
    lastDistanceLabelUpdateMs: Date.now(),
  }
  drawSignboardTexture(entry, style)
  sprite.scale.set(entry.worldWidth, entry.worldHeight, 1)
  return entry
}

function updateSignboardEntry(
  scene: THREE.Scene,
  state: SignboardFrameState,
  style: SignboardBillboardStyle,
  textureRefreshNowMs: number,
  metrics?: SignboardRuntimeFrameMetrics,
): void {
  const {
    nodeId,
    object,
    displayOptions,
    anchorPosition,
    distanceMeters,
    presentation,
    distanceText,
  } = state
  let entry = signboardEntries.get(nodeId)
  let createdEntry = false
  if (!object) {
    hideSignboardEntry(entry)
    return
  }

  if (!state.visibleForCamera || !state.effectivelyVisible) {
    hideSignboardEntry(entry)
    return
  }

  const labelText = state.label
  const punchBadgeVisible = state.punchBadgeVisible

  if (!entry) {
    entry = createSignboardEntry(
      scene,
      nodeId,
      labelText,
      distanceText,
      displayOptions,
      punchBadgeVisible,
      style,
    )
    signboardEntries.set(nodeId, entry)
    createdEntry = true
  }
  if (createdEntry && metrics) {
    metrics.textureRedraws += 1
  }

  const nowMs = textureRefreshNowMs
  const displayOptionsChanged =
    entry.showLabel !== displayOptions.showLabel
    || entry.showDistance !== displayOptions.showDistance
  const labelChanged = entry.labelText !== labelText
      && (displayOptions.showLabel || entry.showLabel)
  const distanceChanged = entry.distanceText !== distanceText
      && (displayOptions.showDistance || entry.showDistance)
  const allowDistanceLabelRefresh = displayOptions.showDistance
    && distanceChanged
    && (nowMs - entry.lastDistanceLabelUpdateMs >= DISTANCE_LABEL_REFRESH_INTERVAL_MS)
  const textChanged = displayOptionsChanged || labelChanged || allowDistanceLabelRefresh
  const punchChanged = entry.punchBadgeVisible !== punchBadgeVisible
  const shouldRefreshDistanceText = distanceChanged && (textChanged || punchChanged)
  if (textChanged || punchChanged) {
    entry.labelText = labelText
    entry.showLabel = displayOptions.showLabel
    entry.showDistance = displayOptions.showDistance
    if (shouldRefreshDistanceText) {
      entry.distanceText = distanceText
      entry.lastDistanceLabelUpdateMs = nowMs
    }
    entry.punchBadgeVisible = punchBadgeVisible
    drawSignboardTexture(entry, style)
    if (metrics) {
      metrics.textureRedraws += 1
    }
  }

  entry.sprite.position.copy(anchorPosition)
  entry.sprite.scale.set(entry.worldWidth * presentation.scale, entry.worldHeight * presentation.scale, 1)
  const cardVisible = presentation.visible
    && distanceMeters <= SIGNBOARD_MAX_DISTANCE
    && presentation.opacity > 0.01
  entry.material.opacity = cardVisible ? presentation.opacity : 0
  entry.sprite.visible = cardVisible
  if (metrics && cardVisible) {
    metrics.visibleBillboardCount += 1
  }
}

export function syncSignboardBillboards(params: {
  scene: THREE.Scene | null | undefined
  camera: THREE.Camera | null | undefined
  nodeObjectMap: Map<string, THREE.Object3D>
  signboardNodeIds: Set<string>
  resolveLabel: (nodeId: string) => string
  isPunched?: (nodeId: string) => boolean
  resolveDisplayOptions?: (nodeId: string) => SignboardPresentationOptions
  appearance?: Partial<SignboardBillboardStyle>
  distanceReferenceWorld?: THREE.Vector3 | null
  occlusionRoots?: readonly (THREE.Object3D | null | undefined)[]
  viewportWidth?: number
  viewportHeight?: number
  safeArea?: Partial<SignboardGuidanceInsets>
  diagnostics?: SignboardRuntimeDiagnostics
  combineBillboardAndGuidance?: boolean
}): SignboardGuidanceEntry[] {
  const {
    scene,
    camera,
    nodeObjectMap,
    signboardNodeIds,
    resolveLabel,
    distanceReferenceWorld,
  } = params
  if (!scene || !camera) {
    return []
  }
  const syncStartedAt = params.diagnostics ? readNowMs() : 0
  const metrics: SignboardRuntimeFrameMetrics | undefined = params.diagnostics
    ? {
        durationMs: 0,
        signboardCount: signboardNodeIds.size,
        visibleBillboardCount: 0,
        frustumChecks: 0,
        visibilityCacheHits: 0,
        occlusionChecks: 0,
        occlusionMs: 0,
        textureRedraws: 0,
        guidanceCandidateCount: 0,
        guidanceEntryCount: 0,
      }
    : undefined
  const finish = (entries: SignboardGuidanceEntry[]): SignboardGuidanceEntry[] => {
    if (metrics && params.diagnostics) {
      metrics.durationMs = Math.max(0, readNowMs() - syncStartedAt)
      try {
        params.diagnostics.onMetrics?.(metrics)
      } catch {
        // Diagnostics must never be able to interrupt scene presentation.
      }
    }
    return entries
  }
  const style = resolveStyle(params.appearance)
  const isPunched = params.isPunched ?? (() => false)
  const resolveDisplayOptions = params.resolveDisplayOptions
    ?? (() => DEFAULT_SIGNBOARD_PRESENTATION_OPTIONS)
  camera.getWorldPosition(signboardCameraScratch)
  const resolvedDistanceReference = distanceReferenceWorld ?? signboardCameraScratch
  const frameStates: SignboardFrameState[] = []
  signboardNodeIds.forEach((nodeId) => {
    const object = nodeObjectMap.get(nodeId) ?? null
    const displayOptions = resolveDisplayOptions(nodeId)
    const state = signboardFrameStates.get(nodeId) ?? {
      nodeId,
      object: null,
      label: '',
      punchBadgeVisible: false,
      displayOptions: DEFAULT_SIGNBOARD_PRESENTATION_OPTIONS,
      anchorPosition: new THREE.Vector3(),
      distanceMeters: 0,
      presentation: { visible: false, opacity: 0, scale: 1 },
      distanceText: '',
      effectivelyVisible: false,
      visibleForCamera: false,
      cardWouldRender: false,
    }
    state.object = object
    state.label = resolveLabel(nodeId)
    state.punchBadgeVisible = Boolean(displayOptions.showPunchBadge && isPunched(nodeId))
    state.displayOptions = displayOptions
    state.effectivelyVisible = Boolean(
      object && isSignboardObjectEffectivelyVisible(object),
    )
    if (object) {
      resolveSignboardBillboardAnchor(object, state.anchorPosition)
      state.distanceMeters = state.anchorPosition.distanceTo(resolvedDistanceReference)
      state.presentation = computeSignboardDistancePresentation(
        state.distanceMeters,
        displayOptions.nearHideDistance,
      )
      state.distanceText = formatSignboardDistance(
        quantizeSignboardDistance(state.distanceMeters),
      )
      const hasBillboardContent = displayOptions.showLabel
        || displayOptions.showDistance
        || displayOptions.showPunchBadge
      state.cardWouldRender = hasBillboardContent
        && state.presentation.visible
        && state.presentation.opacity > 0.01
        && state.distanceMeters <= SIGNBOARD_MAX_DISTANCE
    } else {
      state.distanceMeters = 0
      state.presentation = { visible: false, opacity: 0, scale: 1 }
      state.distanceText = ''
      state.cardWouldRender = false
    }
    signboardFrameStates.set(nodeId, state)
    frameStates.push(state)
  })
  resolveSignboardVisibility({
    camera,
    states: frameStates,
    signboardNodeIds,
    occlusionRoots: params.occlusionRoots,
    diagnostics: params.diagnostics,
    metrics,
  })
  const guidanceCandidates: Array<{
    nodeId: string
    label: string
    anchorWorld: THREE.Vector3
    distanceMeters: number
    showLabel: boolean
    showDistance: boolean
    nearHideDistance: number
    directionGuidanceMinDistance: number
    cardVisible: boolean
  }> = []

  for (const [nodeId, entry] of signboardEntries) {
    if (!signboardNodeIds.has(nodeId)) {
      scene.remove(entry.sprite)
      entry.texture.dispose()
      entry.material.dispose()
      signboardEntries.delete(nodeId)
    }
  }

  const textureRefreshNowMs = Date.now()
  frameStates.forEach((state) => {
    const {
      nodeId,
      object,
      displayOptions,
      anchorPosition,
      distanceMeters,
      effectivelyVisible,
      visibleForCamera,
    } = state
    updateSignboardEntry(
      scene,
      state,
      style,
      textureRefreshNowMs,
      metrics,
    )
    if (
      !displayOptions.showDirectionGuidance
      || !object
      || !effectivelyVisible
    ) {
      return
    }
    if (params.diagnostics?.skipGuidance) {
      return
    }
    guidanceCandidates.push({
      nodeId,
      label: state.label,
      anchorWorld: anchorPosition,
      distanceMeters,
      showLabel: displayOptions.showLabel,
      showDistance: displayOptions.showDistance,
      nearHideDistance: displayOptions.nearHideDistance,
      directionGuidanceMinDistance: displayOptions.directionGuidanceMinDistance,
      cardVisible: params.combineBillboardAndGuidance
        ? false
        : visibleForCamera && distanceMeters <= SIGNBOARD_MAX_DISTANCE,
    })
    if (metrics) {
      metrics.guidanceCandidateCount += 1
    }
  })
  for (const nodeId of signboardFrameStates.keys()) {
    if (!signboardNodeIds.has(nodeId)) {
      signboardFrameStates.delete(nodeId)
    }
  }

  const viewportWidth = params.viewportWidth
  const viewportHeight = params.viewportHeight
  if (
    !Number.isFinite(viewportWidth)
    || !Number.isFinite(viewportHeight)
    || (viewportWidth ?? 0) <= 0
    || (viewportHeight ?? 0) <= 0
  ) {
    return finish([])
  }
  const entries = computeSignboardGuidanceEntries({
    candidates: guidanceCandidates,
    camera,
    viewportWidth: viewportWidth!,
    viewportHeight: viewportHeight!,
    safeArea: params.safeArea,
  })
  if (metrics) {
    metrics.guidanceEntryCount = entries.length
  }
  if (params.combineBillboardAndGuidance) {
    entries.forEach((entry) => {
      const billboard = signboardEntries.get(entry.nodeId)
      if (!billboard?.sprite.visible) {
        return
      }
      hideSignboardEntry(billboard)
      if (metrics && metrics.visibleBillboardCount > 0) {
        metrics.visibleBillboardCount -= 1
      }
    })
  }
  return finish(entries)
}

export function tickSignboardBillboardMotion(_timeSeconds: number): void {
  // Kept as a no-op for callers compiled against the previous API. sync
  // already writes the final presentation, so a second write only duplicates
  // transforms and material updates without adding animation.
  void _timeSeconds
}

export function disposeSignboardBillboards(scene?: THREE.Scene | null): void {
  signboardEntries.forEach((entry) => {
    if (scene) {
      scene.remove(entry.sprite)
    } else {
      entry.sprite.parent?.remove(entry.sprite)
    }
    entry.texture.dispose()
    entry.material.dispose()
  })
  signboardEntries.clear()
  signboardVisibilityCache.clear()
  signboardFrameStates.clear()
  resetSignboardVisibilitySchedulingState(signboardVisibilityScheduling)
}
