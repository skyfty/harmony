import { describe, expect, it } from 'vitest'

import {
  clampSignboardComponentProps,
  cloneSignboardComponentProps,
} from '@schema/components/definitions/signboardComponent'
import {
  SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE,
  SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE_MAX,
  SIGNBOARD_NEAR_HIDE_DISTANCE,
  SIGNBOARD_NEAR_HIDE_DISTANCE_MAX,
  resolveSignboardDirectionGuidanceMinDistance,
  resolveSignboardNearHideDistance,
} from '@schema/overlay'

describe('Signboard component display props', () => {
  it('enables every display option by default for older scenes', () => {
    expect(clampSignboardComponentProps({ label: 'Lookout' })).toEqual({
      label: 'Lookout',
      showLabel: true,
      showDistance: true,
      showPunchBadge: true,
      showDirectionGuidance: true,
      hideWhenNotVisible: true,
      nearHideDistance: SIGNBOARD_NEAR_HIDE_DISTANCE,
      directionGuidanceMinDistance: SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE,
    })
  })

  it('preserves explicit disabled display options', () => {
    expect(clampSignboardComponentProps({
      label: 'Lookout',
      showLabel: false,
      showDistance: false,
      showPunchBadge: false,
      showDirectionGuidance: false,
      hideWhenNotVisible: false,
      nearHideDistance: SIGNBOARD_NEAR_HIDE_DISTANCE,
      directionGuidanceMinDistance: 24.5,
    })).toEqual({
      label: 'Lookout',
      showLabel: false,
      showDistance: false,
      showPunchBadge: false,
      showDirectionGuidance: false,
      hideWhenNotVisible: false,
      nearHideDistance: SIGNBOARD_NEAR_HIDE_DISTANCE,
      directionGuidanceMinDistance: 24.5,
    })
  })

  it('clones all display options without sharing the object', () => {
    const props = clampSignboardComponentProps({ label: 'Lookout' })
    const clone = cloneSignboardComponentProps(props)

    expect(clone).toEqual(props)
    expect(clone).not.toBe(props)
  })

  it('normalizes the near hide distance into its supported range', () => {
    expect(resolveSignboardNearHideDistance(undefined)).toBe(SIGNBOARD_NEAR_HIDE_DISTANCE)
    expect(resolveSignboardNearHideDistance('')).toBe(SIGNBOARD_NEAR_HIDE_DISTANCE)
    expect(resolveSignboardNearHideDistance('not-a-number')).toBe(SIGNBOARD_NEAR_HIDE_DISTANCE)
    expect(resolveSignboardNearHideDistance(-4)).toBe(0)
    expect(resolveSignboardNearHideDistance(12.5)).toBe(12.5)
    expect(resolveSignboardNearHideDistance(SIGNBOARD_NEAR_HIDE_DISTANCE_MAX + 10))
      .toBe(SIGNBOARD_NEAR_HIDE_DISTANCE_MAX)
  })

  it('normalizes the direction guidance threshold into its supported range', () => {
    expect(resolveSignboardDirectionGuidanceMinDistance(undefined))
      .toBe(SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE)
    expect(resolveSignboardDirectionGuidanceMinDistance(''))
      .toBe(SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE)
    expect(resolveSignboardDirectionGuidanceMinDistance('not-a-number'))
      .toBe(SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE)
    expect(resolveSignboardDirectionGuidanceMinDistance(-4)).toBe(0)
    expect(resolveSignboardDirectionGuidanceMinDistance('12.5')).toBe(12.5)
    expect(resolveSignboardDirectionGuidanceMinDistance(120)).toBe(120)
    expect(resolveSignboardDirectionGuidanceMinDistance(
      SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE_MAX + 10,
    )).toBe(SIGNBOARD_DIRECTION_GUIDANCE_MIN_DISTANCE_MAX)
  })

  it('preserves an independent direction guidance threshold per component', () => {
    const first = clampSignboardComponentProps({
      label: 'First',
      directionGuidanceMinDistance: 10,
    })
    const second = clampSignboardComponentProps({
      label: 'Second',
      directionGuidanceMinDistance: 85.5,
    })

    expect(first.directionGuidanceMinDistance).toBe(10)
    expect(second.directionGuidanceMinDistance).toBe(85.5)
  })
})
