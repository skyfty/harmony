import { describe, expect, it } from 'vitest'

import {
  clampSignboardComponentProps,
  cloneSignboardComponentProps,
} from '@schema/components/definitions/signboardComponent'

describe('Signboard component display props', () => {
  it('enables every display option by default for older scenes', () => {
    expect(clampSignboardComponentProps({ label: 'Lookout' })).toEqual({
      label: 'Lookout',
      showLabel: true,
      showDistance: true,
      showPunchBadge: true,
      showDirectionGuidance: true,
    })
  })

  it('preserves explicit disabled display options', () => {
    expect(clampSignboardComponentProps({
      label: 'Lookout',
      showLabel: false,
      showDistance: false,
      showPunchBadge: false,
      showDirectionGuidance: false,
    })).toEqual({
      label: 'Lookout',
      showLabel: false,
      showDistance: false,
      showPunchBadge: false,
      showDirectionGuidance: false,
    })
  })

  it('clones all display options without sharing the object', () => {
    const props = clampSignboardComponentProps({ label: 'Lookout' })
    const clone = cloneSignboardComponentProps(props)

    expect(clone).toEqual(props)
    expect(clone).not.toBe(props)
  })
})
