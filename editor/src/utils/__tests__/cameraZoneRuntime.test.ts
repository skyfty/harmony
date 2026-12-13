import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'

import type { SceneNode } from '@schema/core'
import {
  CAMERA_ZONE_FAST_FOLLOW_MULTIPLIER,
  CameraZoneRuntime,
  applyCameraZoneFastFollow,
} from '@schema/cameraZoneRuntime'
import {
  CAMERA_ZONE_COMPONENT_TYPE,
  clampCameraZoneComponentProps,
} from '@schema/components/definitions/cameraZoneComponent'

function makeRegion(overrides: Partial<SceneNode> = {}, props: Record<string, unknown> = {}): SceneNode {
  return {
    id: 'zone',
    name: 'Camera Zone',
    nodeType: 'Mesh',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    dynamicMesh: {
      type: 'Region',
      vertices: [[-5, -5], [5, -5], [5, 5], [-5, 5]],
    },
    components: {
      [CAMERA_ZONE_COMPONENT_TYPE]: {
        id: 'zone-component',
        type: CAMERA_ZONE_COMPONENT_TYPE,
        enabled: true,
        props: { ...clampCameraZoneComponentProps(null), ...props },
      },
    },
    ...overrides,
  } as SceneNode
}

describe('camera zones', () => {
  it('clamps the requested controls', () => {
    expect(clampCameraZoneComponentProps({
      obstaclePullInRatio: 0,
      cameraDistance: 0,
      fastFollowEnabled: false,
    })).toMatchObject({
      obstaclePullInRatio: 0.1,
      cameraDistance: 0.1,
      fastFollowEnabled: false,
    })
  })

  it('uses priorities and exit hysteresis', () => {
    const runtime = new CameraZoneRuntime()
    const low = makeRegion({ id: 'low' }, { priority: 1 })
    const high = makeRegion({ id: 'high' }, { priority: 10 })
    expect(runtime.resolve([low, high], new Vector3(0, 1, 0))?.nodeId).toBe('high')
    expect(runtime.resolve([low, high], new Vector3(5.1, 1, 0))?.nodeId).toBe('high')
    expect(runtime.resolve([low, high], new Vector3(5.4, 1, 0))).toBeNull()
  })

  it('multiplies only the fast-follow response rates', () => {
    const tuning = { headingLerpSpeed: 3, targetLerpSpeed: 4, anchorLerpSpeed: 5 }
    expect(applyCameraZoneFastFollow(tuning, true)).toEqual({
      headingLerpSpeed: 3 * CAMERA_ZONE_FAST_FOLLOW_MULTIPLIER,
      targetLerpSpeed: 4 * CAMERA_ZONE_FAST_FOLLOW_MULTIPLIER,
      anchorLerpSpeed: 5,
    })
    expect(applyCameraZoneFastFollow(tuning, false)).toBe(tuning)
  })
})
