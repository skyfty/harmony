import { describe, expect, it } from 'vitest'
import { shouldLockWatchSubjectControls } from '@schema/behaviors/watchRestoreRuntime'

describe('watch subject control lock', () => {
  it('allows control outside a watch session', () => {
    expect(shouldLockWatchSubjectControls({
      viewMode: 'level',
      hasRestoreSnapshot: false,
    })).toBe(false)
  })

  it('keeps control locked while the watch session and leave transition are active', () => {
    expect(shouldLockWatchSubjectControls({
      viewMode: 'watching',
      hasRestoreSnapshot: true,
    })).toBe(true)
  })

  it('restores control only after the watch restore snapshot is cleared', () => {
    expect(shouldLockWatchSubjectControls({
      viewMode: 'watching',
      hasRestoreSnapshot: false,
    })).toBe(false)
    expect(shouldLockWatchSubjectControls({
      viewMode: 'level',
      hasRestoreSnapshot: true,
    })).toBe(false)
  })
})
