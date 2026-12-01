import { describe, expect, it } from 'vitest'
import { removePurposeControlButton } from '@schema/behaviors/purposeControls'

describe('purpose controls', () => {
  it('removes only the triggered button when siblings remain', () => {
    const entries = [{
      nodeId: 'seat',
      placement: { xPercent: 50 },
      buttons: [
        { id: 'sit', targetSequenceId: 'sit-sequence' },
        { id: 'leave', targetSequenceId: 'leave-sequence' },
      ],
    }]

    const next = removePurposeControlButton(entries, 'seat', 'sit')

    expect(next).toEqual([{
      nodeId: 'seat',
      placement: { xPercent: 50 },
      buttons: [{ id: 'leave', targetSequenceId: 'leave-sequence' }],
    }])
  })

  it('removes the purpose entry after its last button is consumed', () => {
    const entries = [{
      nodeId: 'seat',
      placement: { xPercent: 50 },
      buttons: [{ id: 'sit', targetSequenceId: 'sit-sequence' }],
    }]

    expect(removePurposeControlButton(entries, 'seat', 'sit')).toEqual([])
  })

  it('leaves unrelated controls untouched', () => {
    const entries = [{
      nodeId: 'other',
      placement: { xPercent: 25 },
      buttons: [{ id: 'inspect', targetSequenceId: 'inspect-sequence' }],
    }]

    expect(removePurposeControlButton(entries, 'seat', 'sit')).toEqual(entries)
  })
})
