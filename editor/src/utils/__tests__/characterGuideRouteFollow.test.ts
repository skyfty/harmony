import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  resolveCharacterGroundOffsetY,
  resolveCharacterRouteFollowSample,
} from '@schema/characterAutoTourRuntime'
import { clampCharacterControllerComponentProps } from '@schema/components/definitions/characterControllerComponent'

describe('character Guide Route following', () => {
  it('projects progress in 3D when two floors share the same footprint', () => {
    const route = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(10, 0, 0),
      new THREE.Vector3(10, 5, 0),
      new THREE.Vector3(0, 5, 0),
    ]
    const lookahead = new THREE.Vector3()
    const closest = new THREE.Vector3()

    const sample = resolveCharacterRouteFollowSample({
      points: route,
      loop: false,
      currentPosition: new THREE.Vector3(9, 5.02, 0),
      groundOffsetY: 0.02,
      lookaheadDistance: 1,
      outLookaheadPoint: lookahead,
      outClosestPoint: closest,
    })

    expect(sample).not.toBeNull()
    expect(closest.y).toBeCloseTo(5)
    expect(lookahead.y).toBeCloseTo(5)
    expect(lookahead.x).toBeCloseTo(8)
  })

  it('keeps the capsule centre at half height above the route surface', () => {
    const props = clampCharacterControllerComponentProps({
      colliderHeight: 1.7,
      colliderRadius: 0.35,
    })

    expect(resolveCharacterGroundOffsetY(props)).toBeCloseTo(0.85)
  })
})
