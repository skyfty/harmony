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
  opacity: number
  worldWidth: number
  worldHeight: number
  anchorPosition: THREE.Vector3
  presentationScale: number
  presentationOpacity: number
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

const signboardEntries = new Map<string, SignboardRuntimeEntry>()
const signboardVisibilityCache = new Map<string, SignboardVisibilityCacheEntry>()
const signboardVisibilityScheduling = createSignboardVisibilitySchedulingState()
const signboardAnchorScratch = new THREE.Vector3()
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
  entry.opacity = 0
  entry.presentationOpacity = 0
}

function resolveSignboardVisibilityMap(params: {
  camera: THREE.Camera
  nodeObjectMap: Map<string, THREE.Object3D>
  signboardNodeIds: Set<string>
  resolveDisplayOptions: (nodeId: string) => SignboardPresentationOptions
  occlusionRoots?: readonly (THREE.Object3D | null | undefined)[]
  distanceReferenceWorld: THREE.Vector3
}): Map<string, boolean> {
  const visibilityByNodeId = new Map<string, boolean>()
  const pending: Array<{
    nodeId: string
    object: THREE.Object3D
    anchorPosition: THREE.Vector3
    distanceMeters: number
  }> = []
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

  params.signboardNodeIds.forEach((nodeId) => {
    const object = params.nodeObjectMap.get(nodeId) ?? null
    const displayOptions = params.resolveDisplayOptions(nodeId)
    if (!displayOptions.hideWhenNotVisible) {
      signboardVisibilityCache.delete(nodeId)
      visibilityByNodeId.set(nodeId, true)
      return
    }
    if (!object || !isSignboardObjectEffectivelyVisible(object)) {
      signboardVisibilityCache.delete(nodeId)
      visibilityByNodeId.set(nodeId, false)
      return
    }

    resolveSignboardBillboardAnchor(object, signboardAnchorScratch)
    const distanceMeters = signboardAnchorScratch.distanceTo(params.distanceReferenceWorld)
    const presentation = computeSignboardDistancePresentation(
      distanceMeters,
      displayOptions.nearHideDistance,
    )
    const hasBillboardContent =
      displayOptions.showLabel
      || displayOptions.showDistance
      || displayOptions.showPunchBadge
    const cardWouldRender =
      hasBillboardContent
      && presentation.visible
      && presentation.opacity > 0.01
      && distanceMeters <= SIGNBOARD_MAX_DISTANCE
    if (!presentation.visible || (!cardWouldRender && !displayOptions.showDirectionGuidance)) {
      signboardVisibilityCache.delete(nodeId)
      visibilityByNodeId.set(nodeId, false)
      return
    }

    let cached = signboardVisibilityCache.get(nodeId)
    if (cached && cached.object !== object) {
      signboardVisibilityCache.delete(nodeId)
      cached = undefined
    }
    const inFrustum = isSignboardNodeInCameraFrustum(
      object,
      signboardAnchorScratch,
      params.camera,
    )
    if (cached) {
      if (
        cached.anchorPosition.distanceToSquared(signboardAnchorScratch)
        > SIGNBOARD_VISIBILITY_ANCHOR_EPSILON_SQ
      ) {
        cached.anchorPosition.copy(signboardAnchorScratch)
        cached.anchorChangedAtMs = nowMs
        cached.checkedGeneration = -1
        cached.inFrustum = false
      }
    }
    if (!inFrustum) {
      visibilityByNodeId.set(nodeId, false)
      return
    }
    if (
      cached
      && cached.inFrustum
      && cached.checkedGeneration === scheduling.generation
    ) {
      visibilityByNodeId.set(nodeId, cached.visible)
      return
    }

    // Frustum membership is cheap and is refreshed every frame. The occlusion
    // raycast is deliberately deferred while the camera moves because it walks
    // the scene bounds and BVH data. Keep newly in-view cards visible during that
    // window while preserving a previously confirmed occlusion result.
    if (
      scheduling.moving
      || !scheduling.settled
      || (
        cached
        && nowMs - cached.anchorChangedAtMs < SIGNBOARD_VISIBILITY_SETTLE_MS
      )
    ) {
      visibilityByNodeId.set(
        nodeId,
        !(cached && !cached.visible && cached.inFrustum),
      )
      return
    }
    visibilityByNodeId.set(nodeId, true)
    pending.push({
      nodeId,
      object,
      anchorPosition: signboardAnchorScratch.clone(),
      distanceMeters,
    })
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
      signboardVisibilityCache.set(entry.nodeId, {
        object: entry.object,
        anchorPosition: entry.anchorPosition,
        checkedGeneration: scheduling.generation,
        anchorChangedAtMs: nowMs,
        inFrustum: true,
        visible,
      })
      visibilityByNodeId.set(entry.nodeId, visible)
    })

  return visibilityByNodeId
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
    opacity: 1,
    worldWidth: 1,
    worldHeight: WORLD_HEIGHT,
    anchorPosition: new THREE.Vector3(),
    presentationScale: 1,
    presentationOpacity: 0,
    lastDistanceLabelUpdateMs: Date.now(),
  }
  drawSignboardTexture(entry, style)
  sprite.scale.set(entry.worldWidth, entry.worldHeight, 1)
  return entry
}

function updateSignboardEntry(
  scene: THREE.Scene,
  nodeId: string,
  object: THREE.Object3D | null,
  nodeVisibleForCamera: boolean,
  resolveLabel: (nodeId: string) => string,
  isPunched: (nodeId: string) => boolean,
  displayOptions: SignboardPresentationOptions,
  style: SignboardBillboardStyle,
  distanceReferenceWorld?: THREE.Vector3 | null,
): void {
  let entry = signboardEntries.get(nodeId)
  if (!object) {
    hideSignboardEntry(entry)
    return
  }

  if (!nodeVisibleForCamera || !isSignboardObjectEffectivelyVisible(object)) {
    hideSignboardEntry(entry)
    return
  }

  const labelText = resolveLabel(nodeId)
  const punchBadgeVisible = displayOptions.showPunchBadge && isPunched(nodeId)
  resolveSignboardBillboardAnchor(object, signboardAnchorScratch)
  const distanceReference = distanceReferenceWorld ?? signboardCameraScratch
  const distanceMeters = signboardAnchorScratch.distanceTo(distanceReference)
  const presentation = computeSignboardDistancePresentation(
    distanceMeters,
    displayOptions.nearHideDistance,
  )
  const quantizedDistanceMeters = quantizeSignboardDistance(distanceMeters)
  const distanceText = formatSignboardDistance(quantizedDistanceMeters)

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
  }

  const nowMs = Date.now()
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
  }

  entry.sprite.position.copy(signboardAnchorScratch)
  entry.sprite.scale.set(entry.worldWidth * presentation.scale, entry.worldHeight * presentation.scale, 1)
  const cardVisible = presentation.visible
    && distanceMeters <= SIGNBOARD_MAX_DISTANCE
    && presentation.opacity > 0.01
  entry.material.opacity = cardVisible ? presentation.opacity : 0
  entry.sprite.visible = cardVisible
  entry.opacity = cardVisible ? presentation.opacity : 0
  entry.anchorPosition.copy(signboardAnchorScratch)
  entry.presentationScale = presentation.scale
  entry.presentationOpacity = cardVisible ? presentation.opacity : 0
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
  const style = resolveStyle(params.appearance)
  const isPunched = params.isPunched ?? (() => false)
  const resolveDisplayOptions = params.resolveDisplayOptions
    ?? (() => DEFAULT_SIGNBOARD_PRESENTATION_OPTIONS)
  camera.getWorldPosition(signboardCameraScratch)
  const resolvedDistanceReference = distanceReferenceWorld ?? signboardCameraScratch
  const visibilityByNodeId = resolveSignboardVisibilityMap({
    camera,
    nodeObjectMap,
    signboardNodeIds,
    resolveDisplayOptions,
    occlusionRoots: params.occlusionRoots,
    distanceReferenceWorld: resolvedDistanceReference,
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

  signboardNodeIds.forEach((nodeId) => {
    const object = nodeObjectMap.get(nodeId) ?? null
    const displayOptions = resolveDisplayOptions(nodeId)
    const nodeVisibleForCamera = visibilityByNodeId.get(nodeId) ?? true
    updateSignboardEntry(
      scene,
      nodeId,
      object,
      nodeVisibleForCamera,
      resolveLabel,
      isPunched,
      displayOptions,
      style,
      resolvedDistanceReference,
    )
    if (
      !displayOptions.showDirectionGuidance
      || !object
      || !isSignboardObjectEffectivelyVisible(object)
    ) {
      return
    }
    resolveSignboardBillboardAnchor(object, signboardAnchorScratch)
    const distanceMeters = signboardAnchorScratch.distanceTo(resolvedDistanceReference)
    guidanceCandidates.push({
      nodeId,
      label: resolveLabel(nodeId),
      anchorWorld: signboardAnchorScratch.clone(),
      distanceMeters,
      showLabel: displayOptions.showLabel,
      showDistance: displayOptions.showDistance,
      nearHideDistance: displayOptions.nearHideDistance,
      directionGuidanceMinDistance: displayOptions.directionGuidanceMinDistance,
      cardVisible: nodeVisibleForCamera && distanceMeters <= SIGNBOARD_MAX_DISTANCE,
    })
  })

  const viewportWidth = params.viewportWidth
  const viewportHeight = params.viewportHeight
  if (
    !Number.isFinite(viewportWidth)
    || !Number.isFinite(viewportHeight)
    || (viewportWidth ?? 0) <= 0
    || (viewportHeight ?? 0) <= 0
  ) {
    return []
  }
  return computeSignboardGuidanceEntries({
    candidates: guidanceCandidates,
    camera,
    viewportWidth: viewportWidth!,
    viewportHeight: viewportHeight!,
    safeArea: params.safeArea,
  })
}

export function tickSignboardBillboardMotion(_timeSeconds: number): void {
  if (!signboardEntries.size) {
    return
  }

  signboardEntries.forEach((entry) => {
    if (!entry.sprite.visible) {
      return
    }

    entry.sprite.position.copy(entry.anchorPosition)
    entry.sprite.scale.set(
      entry.worldWidth * entry.presentationScale,
      entry.worldHeight * entry.presentationScale,
      1,
    )
    entry.material.opacity = entry.presentationOpacity
  })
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
  resetSignboardVisibilitySchedulingState(signboardVisibilityScheduling)
}
