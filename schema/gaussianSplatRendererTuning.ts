import type { SparkRendererTuning } from './sparkRuntime'

/**
 * Editor is an inspection viewport: far-away cameras must keep requesting
 * leaf-level splats instead of falling back to coarse proxies with holes.
 * The page pool covers more than twice the current 8.34M-splat asset while
 * remaining within Spark's standard desktop allocation ceiling.
 */
export const HARMONY_EDITOR_GAUSSIAN_SPLAT_RENDERER_TUNING = {
  lodSplatCount: 16_777_216,
  lodRenderScale: 0.1,
  maxPagedSplats: 16_777_216,
  numLodFetchers: 6,
  lodCleanupTimeoutMs: Number.MAX_SAFE_INTEGER,
} satisfies SparkRendererTuning

/**
 * Preview/Viewer follow a character at gameplay distance. Ten million active
 * splats cover the current asset's full near-field detail without exposing
 * the editor's much more expensive arbitrary-distance inspection budget.
 */
export const HARMONY_RUNTIME_GAUSSIAN_SPLAT_RENDERER_TUNING = {
  lodSplatCount: 10_000_000,
  maxPagedSplats: 16_777_216,
} satisfies SparkRendererTuning
