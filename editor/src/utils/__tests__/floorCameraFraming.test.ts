import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import type { SceneNode } from '@schema/core'
import {
  createFloorCameraZones,
  resolveFollowCameraLocalOffset,
  resolveFloorCameraPreset,
} from '@schema/followCameraController'

function createFloorNode(
  id: string,
  name: string,
  y: number,
  vertices?: Array<[number, number]>,
): SceneNode {
  return {
    id,
    name,
    nodeType: 'Mesh',
    position: { x: 420, y, z: -30 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    dynamicMesh: vertices
      ? {
          type: 'Floor',
          vertices,
        } as SceneNode['dynamicMesh']
      : undefined,
  }
}

const floorNodes = [
  createFloorNode('first-floor', '一层地板', 4, [
    [-25, -30],
    [13, -30],
    [13, 10],
    [-25, 10],
  ]),
  createFloorNode('second-floor', '二层地板', 7.29),
  createFloorNode('top-floor', '顶层地板', 12.954),
]

describe('floor camera framing', () => {
  it('uses the high indoor preset on the first floor inside its polygon', () => {
    const zones = createFloorCameraZones(floorNodes)

    expect(resolveFloorCameraPreset({ x: 420, y: 4.96, z: -30 }, zones)).toMatchObject({
      mode: 'indoor',
      distance: 2.8,
      height: 2,
      zoneNodeId: 'first-floor',
    })
  })

  it('uses the high indoor preset on the second floor', () => {
    const zones = createFloorCameraZones(floorNodes)

    expect(resolveFloorCameraPreset({ x: 420, y: 8.23, z: -30 }, zones)).toMatchObject({
      mode: 'indoor',
      distance: 3.2,
      height: 2.2,
      zoneNodeId: 'second-floor',
    })
  })

  it('keeps the top floor in the outdoor preset even when it overlaps lower floors', () => {
    const zones = createFloorCameraZones(floorNodes)

    expect(resolveFloorCameraPreset({ x: 420, y: 13.894, z: -30 }, zones)).toMatchObject({
      mode: 'outdoor',
      distance: 5.4,
      height: 3.6,
      zoneNodeId: 'top-floor',
    })
  })

  it('keeps the first-floor exterior outside the indoor polygon in the outdoor preset', () => {
    const zones = createFloorCameraZones(floorNodes)

    expect(resolveFloorCameraPreset({ x: 300, y: 4.96, z: -30 }, zones)).toMatchObject({
      mode: 'outdoor',
      distance: 6,
      height: 4,
      zoneNodeId: null,
    })
  })

  it('tolerates standing height and small jumps without losing floor context', () => {
    const zones = createFloorCameraZones(floorNodes)

    expect(resolveFloorCameraPreset({ x: 420, y: 6.82, z: -30 }, zones).mode).toBe('indoor')
    expect(resolveFloorCameraPreset({ x: 420, y: 3.39, z: -30 }, zones).mode).toBe('outdoor')
  })

  it('falls back to the outdoor preset when no floor nodes are available', () => {
    expect(resolveFloorCameraPreset({ x: 0, y: 0, z: 0 }, [])).toEqual({
      mode: 'outdoor',
      distance: 6,
      height: 4,
      zoneNodeId: null,
    })
  })

  it('orbits a front-facing camera to the character forward side', () => {
    const offset = resolveFollowCameraLocalOffset(new THREE.Vector3(), 3, 1.5, 1)

    expect(offset.x).toBeCloseTo(0)
    expect(offset.y).toBeCloseTo(1.5)
    expect(offset.z).toBeCloseTo(3)
  })
})
