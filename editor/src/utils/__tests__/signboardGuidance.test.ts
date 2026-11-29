import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  SIGNBOARD_CARD_FAR_OPACITY,
  SIGNBOARD_CARD_FAR_SCALE,
  SIGNBOARD_GUIDANCE_MIN_OPACITY,
  SIGNBOARD_GUIDANCE_MIN_SCALE,
  SIGNBOARD_MAX_DISTANCE,
  SIGNBOARD_NEAR_FADE_END_DISTANCE,
  SIGNBOARD_NEAR_FADE_RANGE,
  SIGNBOARD_NEAR_HIDE_DISTANCE,
  SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE,
  computeSignboardDistancePresentation,
  computeSignboardGuidanceEntries,
  isSignboardAnchorInView,
  type SignboardGuidanceCandidate,
} from '@schema/signboardOverlay'

const VIEWPORT = {
  width: 1000,
  height: 700,
  safeArea: { top: 72, right: 16, bottom: 88, left: 16 },
}

function createCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, VIEWPORT.width / VIEWPORT.height, 0.1, 20_000)
  camera.position.set(0, 2, 0)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  return camera
}

function candidate(
  nodeId: string,
  x: number,
  y: number,
  z: number,
  distanceMeters = 200,
  label = nodeId,
): SignboardGuidanceCandidate {
  return {
    nodeId,
    label,
    anchorWorld: new THREE.Vector3(x, y, z),
    distanceMeters,
  }
}

function resolve(candidates: SignboardGuidanceCandidate[]) {
  return computeSignboardGuidanceEntries({
    candidates,
    camera: createCamera(),
    viewportWidth: VIEWPORT.width,
    viewportHeight: VIEWPORT.height,
    safeArea: VIEWPORT.safeArea,
  })
}

function candidateAtNdcX(nodeId: string, ndcX: number): SignboardGuidanceCandidate {
  const depth = 200
  const halfHeight = Math.tan(THREE.MathUtils.degToRad(30)) * depth
  const x = ndcX * halfHeight * (VIEWPORT.width / VIEWPORT.height)
  return candidate(nodeId, x, 2, -depth, 200)
}

describe('Signboard distance presentation', () => {
  it('keeps near labels at a stable screen size while fading in', () => {
    const minimumScale = SIGNBOARD_NEAR_HIDE_DISTANCE / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE
    expect(computeSignboardDistancePresentation(SIGNBOARD_NEAR_HIDE_DISTANCE - 0.1)).toEqual({
      visible: false,
      opacity: 0,
      scale: minimumScale,
    })
    expect(computeSignboardDistancePresentation(SIGNBOARD_NEAR_HIDE_DISTANCE)).toEqual({
      visible: true,
      opacity: 0,
      scale: minimumScale,
    })
    expect(computeSignboardDistancePresentation(SIGNBOARD_NEAR_FADE_END_DISTANCE)).toEqual({
      visible: true,
      opacity: 1,
      scale: SIGNBOARD_NEAR_FADE_END_DISTANCE / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE,
    })
    expect(computeSignboardDistancePresentation(SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE)).toEqual({
      visible: true,
      opacity: 1,
      scale: 1,
    })

    const apparentSizes = [
      SIGNBOARD_NEAR_HIDE_DISTANCE,
      SIGNBOARD_NEAR_FADE_END_DISTANCE,
      SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE,
    ].map((distance) => computeSignboardDistancePresentation(distance).scale / distance)
    expect(apparentSizes[1]).toBeCloseTo(apparentSizes[0]!, 6)
    expect(apparentSizes[2]).toBeCloseTo(apparentSizes[0]!, 6)
  })

  it('uses a custom near hide distance with the same six meter fade range', () => {
    const hideDistance = 12
    const fadeStart = hideDistance + SIGNBOARD_NEAR_FADE_RANGE

    expect(computeSignboardDistancePresentation(hideDistance - 0.1, hideDistance)).toEqual({
      visible: false,
      opacity: 0,
      scale: hideDistance / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE,
    })
    expect(computeSignboardDistancePresentation(hideDistance, hideDistance)).toEqual({
      visible: true,
      opacity: 0,
      scale: hideDistance / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE,
    })
    expect(computeSignboardDistancePresentation(fadeStart, hideDistance)).toEqual({
      visible: true,
      opacity: 1,
      scale: fadeStart / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE,
    })
  })

  it('disables opacity fading when the near hide distance is zero', () => {
    expect(computeSignboardDistancePresentation(SIGNBOARD_NEAR_HIDE_DISTANCE, 0)).toEqual({
      visible: true,
      opacity: 1,
      scale: SIGNBOARD_NEAR_HIDE_DISTANCE / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE,
    })
    expect(computeSignboardDistancePresentation(SIGNBOARD_NEAR_FADE_END_DISTANCE, 0)).toEqual({
      visible: true,
      opacity: 1,
      scale: SIGNBOARD_NEAR_FADE_END_DISTANCE / SIGNBOARD_NEAR_SCREEN_SIZE_DISTANCE,
    })
  })

  it('continues the curve through the card boundary to the 2 km guidance minimum', () => {
    expect(computeSignboardDistancePresentation(SIGNBOARD_MAX_DISTANCE)).toEqual({
      visible: true,
      opacity: SIGNBOARD_CARD_FAR_OPACITY,
      scale: SIGNBOARD_CARD_FAR_SCALE,
    })

    const beyondCard = computeSignboardDistancePresentation(SIGNBOARD_MAX_DISTANCE + 1)
    expect(beyondCard.opacity).toBeLessThan(SIGNBOARD_CARD_FAR_OPACITY)
    expect(beyondCard.opacity).toBeGreaterThan(SIGNBOARD_GUIDANCE_MIN_OPACITY)
    expect(beyondCard.scale).toBeLessThan(SIGNBOARD_CARD_FAR_SCALE)
    expect(beyondCard.scale).toBeGreaterThan(SIGNBOARD_GUIDANCE_MIN_SCALE)

    expect(computeSignboardDistancePresentation(2000)).toEqual({
      visible: true,
      opacity: 0.72,
      scale: 0.82,
    })
    expect(computeSignboardDistancePresentation(5000)).toEqual(computeSignboardDistancePresentation(2000))
  })
})

describe('Signboard guidance overlay', () => {
  it('keeps visible nearby targets in the existing card mode', () => {
    const anchor = new THREE.Vector3(0, 2, -50)
    expect(isSignboardAnchorInView(anchor, createCamera())).toBe(true)
    expect(resolve([candidate('near', 0, 2, -50, 50)])).toEqual([])
  })

  it('handles the card-to-guidance boundary at 120 m', () => {
    expect(resolve([
      candidate('card-boundary', 0, 2, -SIGNBOARD_MAX_DISTANCE, SIGNBOARD_MAX_DISTANCE),
    ])).toEqual([])

    const entries = resolve([
      candidate('guidance-boundary', 0, 2, -SIGNBOARD_MAX_DISTANCE - 0.01, SIGNBOARD_MAX_DISTANCE + 0.01),
    ])
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      nodeId: 'guidance-boundary',
    })
    expect(entries[0]?.anchorXPercent).toBeCloseTo(50, 4)
    expect(entries[0]?.anchorYPercent).toBeCloseTo(50, 4)
    expect(entries[0]?.opacity).toBeLessThan(SIGNBOARD_CARD_FAR_OPACITY)
    expect(entries[0]?.scale).toBeLessThan(SIGNBOARD_CARD_FAR_SCALE)
  })

  it('carries per-signboard content visibility into guidance entries', () => {
    const entries = resolve([
      {
        ...candidate('distance-only', 0, 2, -200, 200, 'Hidden name'),
        showLabel: false,
        showDistance: true,
      },
      {
        ...candidate('arrow-only', 40, 2, -200, 200, 'Hidden name'),
        showLabel: false,
        showDistance: false,
      },
    ])
    const byId = new Map(entries.map((entry) => [entry.nodeId, entry]))

    expect(byId.get('distance-only')).toMatchObject({
      showLabel: false,
      showDistance: true,
    })
    expect(byId.get('distance-only')?.estimatedWidthPx).toBeLessThan(148)
    expect(byId.get('arrow-only')).toMatchObject({
      showLabel: false,
      showDistance: false,
      estimatedWidthPx: 48,
    })
  })

  it('defaults guidance content to visible for older scenes', () => {
    const [entry] = resolve([candidate('legacy', 0, 2, -200, 200)])

    expect(entry).toMatchObject({
      showLabel: true,
      showDistance: true,
    })
  })

  it('anchors in-view far targets to their projected screen positions', () => {
    const entries = resolve([
      candidate('forward', 0, 2, -200, 200),
      candidate('left', -80, 2, -200, 200),
      candidate('right', 80, 2, -200, 200),
      candidate('offscreen', -100, 2, -10, 100),
      candidate('rear', 0, 2, 20, 20),
    ])
    const byId = new Map(entries.map((entry) => [entry.nodeId, entry]))
    const forward = byId.get('forward')
    const left = byId.get('left')
    const right = byId.get('right')
    const offscreen = byId.get('offscreen')
    const rear = byId.get('rear')

    expect(forward).toMatchObject({ nodeId: 'forward' })
    expect(left).toMatchObject({ nodeId: 'left' })
    expect(right).toMatchObject({ nodeId: 'right' })
    expect(forward?.anchorXPercent).toBeCloseTo(50, 4)
    expect(left?.anchorXPercent).toBeLessThan(50)
    expect(right?.anchorXPercent).toBeGreaterThan(50)
    expect(forward?.arrowAngleDeg).toBeCloseTo(0, 4)
    expect(left?.arrowAngleDeg).toBeCloseTo(-21.8014, 3)
    expect(right?.arrowAngleDeg).toBeCloseTo(21.8014, 3)
    expect(offscreen).toBeUndefined()
    expect(rear).toBeUndefined()
  })

  it('uses the exact camera projection as the marker anchor', () => {
    const camera = createCamera()
    const anchor = new THREE.Vector3(30, 2, -200)
    const projected = anchor.clone().project(camera)
    const entries = computeSignboardGuidanceEntries({
      candidates: [candidate('projected', anchor.x, anchor.y, anchor.z, 200)],
      camera,
      viewportWidth: VIEWPORT.width,
      viewportHeight: VIEWPORT.height,
      safeArea: VIEWPORT.safeArea,
    })

    expect(entries).toHaveLength(1)
    expect(entries[0]?.anchorXPercent).toBeCloseTo((projected.x * 0.5 + 0.5) * 100, 6)
    expect(entries[0]?.anchorYPercent).toBeCloseTo((1 - (projected.y * 0.5 + 0.5)) * 100, 6)
  })

  it('updates the arrow bearing from the current camera orientation', () => {
    const camera = createCamera()
    const anchor = new THREE.Vector3(80, 2, -200)
    const fromDefaultView = computeSignboardGuidanceEntries({
      candidates: [candidate('bearing', anchor.x, anchor.y, anchor.z, 200)],
      camera,
      viewportWidth: VIEWPORT.width,
      viewportHeight: VIEWPORT.height,
      safeArea: VIEWPORT.safeArea,
    })

    camera.lookAt(anchor)
    camera.updateMatrixWorld()
    const fromFacingView = computeSignboardGuidanceEntries({
      candidates: [candidate('bearing', anchor.x, anchor.y, anchor.z, 200)],
      camera,
      viewportWidth: VIEWPORT.width,
      viewportHeight: VIEWPORT.height,
      safeArea: VIEWPORT.safeArea,
    })

    expect(fromDefaultView[0]?.arrowAngleDeg).toBeGreaterThan(0)
    expect(fromFacingView[0]?.arrowAngleDeg).toBeCloseTo(0, 5)
  })

  it('does not render any guidance when the projected target is outside the viewport', () => {
    const entries = resolve([candidateAtNdcX('edge', 1.18)])

    expect(entries).toEqual([])
  })

  it('keeps labels exactly on the target anchor without collision avoidance', () => {
    const entries = resolve([
      candidate('first', 0, 2, -300, 300),
      candidate('second', 0, 2, -300, 300),
    ])

    expect(entries).toHaveLength(2)
    expect(entries[0]?.anchorXPercent).toBeCloseTo(entries[1]?.anchorXPercent ?? 0, 6)
    expect(entries[0]?.anchorYPercent).toBeCloseTo(entries[1]?.anchorYPercent ?? 0, 6)
    expect(entries[0]?.xPercent).toBeCloseTo(entries[0]?.anchorXPercent ?? 0, 6)
    expect(entries[0]?.yPercent).toBeCloseTo(entries[0]?.anchorYPercent ?? 0, 6)
    expect(entries[1]?.xPercent).toBeCloseTo(entries[1]?.anchorXPercent ?? 0, 6)
    expect(entries[1]?.yPercent).toBeCloseTo(entries[1]?.anchorYPercent ?? 0, 6)
  })

  it('does not show guidance for targets behind the camera', () => {
    expect(resolve([candidate('behind', 0, 2, 20, 20)])).toEqual([])
  })

  it('does not show an offscreen marker inside the near hide radius', () => {
    expect(resolve([candidate('near-offscreen', 100, 2, -6, 7)])).toEqual([])
  })

  it('does not show far targets outside the current camera viewport', () => {
    expect(resolve([candidate('offscreen-far', 100, 2, -10, 200)])).toEqual([])
  })

  it('limits results to the four nearest targets with deterministic ties', () => {
    const entries = resolve([
      candidate('node-e', 60, 2, -200, 400),
      candidate('node-d', 30, 2, -200, 300),
      candidate('node-c', 0, 2, -200, 220),
      candidate('node-b', -30, 2, -200, 200),
      candidate('node-a', -60, 2, -200, 180),
    ])

    expect(entries.map((entry) => entry.nodeId)).toEqual(['node-a', 'node-b', 'node-c', 'node-d'])
  })

  it('keeps visible markers at their projected screen positions', () => {
    const entries = resolve([
      candidate('forward', 0, 2, -500, 500),
      candidate('right', 100, 2, -500, 500, 'A very long signboard display name'),
    ])

    for (const entry of entries) {
      expect(entry.xPercent).toBeGreaterThanOrEqual(0)
      expect(entry.xPercent).toBeLessThanOrEqual(100)
      expect(entry.yPercent).toBeGreaterThan(72 / VIEWPORT.height * 100)
      expect(entry.yPercent).toBeLessThan(100 - 88 / VIEWPORT.height * 100)
    }
  })

  it('ignores invalid targets and duplicate node ids', () => {
    const entries = resolve([
      candidate('invalid', Number.NaN, 2, -200, 200),
      candidate('same', 0, 2, -200, 200),
      candidate('same', -100, 2, 10, 10),
    ])

    expect(entries.map((entry) => entry.nodeId)).toEqual(['same'])
  })
})
