import type * as THREE from 'three'

import {
  ViewerShadowRuntime,
  type ViewerShadowRuntimeStats,
} from './viewerShadowRuntime.ts'
import {
  ViewerStaticBatchRuntime,
  type ViewerStaticBatchStats,
} from './viewerStaticBatchRuntime.ts'
import {
  ViewerInstancedBatchRuntime,
  type ViewerInstancedBatchStats,
} from './viewerInstancedBatchRuntime.ts'
import type { ViewerRenderOptimizationBudget } from './viewerRenderOptimization.ts'

export interface ViewerRenderOptimizerStats {
  tier: ViewerRenderOptimizationBudget['tier']
  batchingEnabled: boolean
  batching: ViewerStaticBatchStats
  instancedBatching: ViewerInstancedBatchStats
  shadows: ViewerShadowRuntimeStats
}

export interface ViewerRenderOptimizerUpdate {
  camera: THREE.Camera
  budget: ViewerRenderOptimizationBudget
  nowMs: number
  shadowsEnabled: boolean
}

export interface ViewerRenderOptimizerOptions {
  shadowRefreshIntervalMs?: number
  rescanIntervalMs?: number
  enableShadowTracking?: boolean
}

/**
 * Runtime facade mounted beside an authored scene graph. Every representation
 * it creates is disposable and restores the authored objects on teardown.
 */
export class ViewerRenderOptimizer {
  private readonly batching: ViewerStaticBatchRuntime
  private readonly instancedBatching: ViewerInstancedBatchRuntime
  private readonly shadows: ViewerShadowRuntime | null
  private lastBudget: ViewerRenderOptimizationBudget | null = null
  private disposed = false

  constructor(
    root: THREE.Object3D,
    renderer: THREE.WebGLRenderer,
    options: ViewerRenderOptimizerOptions = {},
  ) {
    this.batching = new ViewerStaticBatchRuntime(root, {
      rescanIntervalMs: options.rescanIntervalMs,
    })
    this.instancedBatching = new ViewerInstancedBatchRuntime(root, {
      rescanIntervalMs: options.rescanIntervalMs === undefined
        ? undefined
        : options.rescanIntervalMs + 1000,
    })
    this.shadows = options.enableShadowTracking === false
      ? null
      : new ViewerShadowRuntime(root, renderer, {
          refreshIntervalMs: options.shadowRefreshIntervalMs,
        })
  }

  update(update: ViewerRenderOptimizerUpdate): void {
    if (this.disposed) {
      return
    }
    this.lastBudget = update.budget
    this.instancedBatching.update(update.nowMs, update.budget)
    this.batching.update(update.nowMs, update.budget)
    // Batching runs first so shadow tracking observes the derived draw objects
    // and immediately restores tracked originals that have been hidden.
    this.shadows?.update(
      update.camera,
      update.budget,
      update.nowMs,
      update.shadowsEnabled,
    )
  }

  stats(): ViewerRenderOptimizerStats | null {
    if (!this.lastBudget) {
      return null
    }
    return {
      tier: this.lastBudget.tier,
      batchingEnabled: this.lastBudget.batchingEnabled,
      batching: this.batching.stats(),
      instancedBatching: this.instancedBatching.stats(),
      shadows: this.shadows?.stats() ?? {
        trackedCasterCount: 0,
        disabledCasterCount: 0,
        dynamicCasterCount: 0,
        frozenUpdate: false,
        forcedUpdateCount: 0,
        shadowMapResizeCount: 0,
        lastChangedCasterCount: 0,
      },
    }
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.batching.dispose()
    this.instancedBatching.dispose()
    this.shadows?.dispose()
    this.disposed = true
  }
}
