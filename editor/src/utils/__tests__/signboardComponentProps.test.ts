import { describe, expect, it } from 'vitest'

import {
  clampSignboardComponentProps,
  cloneSignboardComponentProps,
} from '@schema/components/definitions/signboardComponent'
import {
  SIGNBOARD_NEAR_HIDE_DISTANCE,
  SIGNBOARD_NEAR_HIDE_DISTANCE_MAX,
  resolveSignboardNearHideDistance,
} from '@schema/overlay'

describe('Signboard component display props', () => {
  it('enables every display option by default for older scenes', () => {
    expect(clampSignboardComponentProps({ label: 'Lookout' })).toEqual({
      label: 'Lookout',
      scenicImageAssetId: null,
      showLabel: true,
      showDistance: true,
      showPunchBadge: true,
      showDirectionGuidance: true,
      hideWhenNotVisible: true,
      nearHideDistance: SIGNBOARD_NEAR_HIDE_DISTANCE,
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
    })).toEqual({
      label: 'Lookout',
      scenicImageAssetId: null,
      showLabel: false,
      showDistance: false,
      showPunchBadge: false,
      showDirectionGuidance: false,
      hideWhenNotVisible: false,
      nearHideDistance: SIGNBOARD_NEAR_HIDE_DISTANCE,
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

  it('normalizes the scenic guide image asset id', () => {
    expect(clampSignboardComponentProps({ label: 'Lookout', scenicImageAssetId: ' image-1 ' }))
      .toMatchObject({ scenicImageAssetId: 'image-1' })
    expect(clampSignboardComponentProps({ label: 'Lookout', scenicImageAssetId: '   ' }))
      .toMatchObject({ scenicImageAssetId: null })
  })
})
