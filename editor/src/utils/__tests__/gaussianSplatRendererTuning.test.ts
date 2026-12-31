import { describe, expect, it } from 'vitest'
import {
  HARMONY_EDITOR_GAUSSIAN_SPLAT_RENDERER_TUNING,
  HARMONY_RUNTIME_GAUSSIAN_SPLAT_RENDERER_TUNING,
} from '@schema/gaussianSplatRendererTuning'

describe('Gaussian-splat desktop renderer profiles', () => {
  it('lets the Editor inspection viewport retain full leaf detail at any camera distance', () => {
    const editor = HARMONY_EDITOR_GAUSSIAN_SPLAT_RENDERER_TUNING
    expect(editor.lodSplatCount).toBeGreaterThanOrEqual(8_339_317 * 2)
    expect(editor.maxPagedSplats).toBeGreaterThanOrEqual(editor.lodSplatCount!)
    expect(editor.lodRenderScale).toBeLessThanOrEqual(0.1)
    expect(editor.lodCleanupTimeoutMs).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('keeps a bounded gameplay-distance profile for Preview and Viewer', () => {
    const runtime = HARMONY_RUNTIME_GAUSSIAN_SPLAT_RENDERER_TUNING
    const editor = HARMONY_EDITOR_GAUSSIAN_SPLAT_RENDERER_TUNING
    expect(runtime.lodSplatCount).toBe(10_000_000)
    expect(runtime.lodSplatCount).toBeLessThan(editor.lodSplatCount!)
    expect(runtime.lodRenderScale).toBeUndefined()
    expect(runtime.lodCleanupTimeoutMs).toBeUndefined()
    expect(runtime.maxPagedSplats).toBe(editor.maxPagedSplats)
  })
})
