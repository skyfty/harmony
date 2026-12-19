import type { ViewerAdaptivePerformanceMode } from './viewerAdaptivePerformance'

export type ViewerRenderQualityTier = 'full' | 'balanced' | 'reduced'

export interface ViewerRenderOptimizationBudget {
  // Deliberately has no pixel-ratio or drawing-buffer field. This optimizer
  // must recover frame time from render work without lowering @PR.
  tier: ViewerRenderQualityTier
  batchingEnabled: boolean
  distanceDetailEnabled: boolean
  shadowCasters: {
    enabled: boolean
    minimumDistance: number
    cullAreaFraction: number
    restoreAreaFraction: number
  }
  shadowMapScale: number
}

export interface ViewerRenderOptimizationBudgetInput {
  adaptiveMode: ViewerAdaptivePerformanceMode
  profileQuality: 'high' | 'balanced' | 'low' | null
  memoryState: 'normal' | 'moderate' | 'critical'
  webgl2: boolean
  enabled: boolean
}

export interface ViewerShadowCasterSample {
  projectedAreaFraction: number
  distance: number
  dynamic: boolean
  excluded: boolean
}

export interface ViewerShadowCasterPolicy {
  evaluate(key: string, sample: ViewerShadowCasterSample): boolean
  get(key: string): boolean | undefined
  forget(key: string): void
  clear(): void
  readonly disabledCount: number
}

export interface ViewerShadowUpdateSignature {
  key: string
  matrix: ArrayLike<number>
  instanceVersion: number
  positionVersion: number
  materialVersion: number
  castShadow: boolean
  visible: boolean
}

export interface ViewerShadowUpdatePlan {
  autoUpdate: boolean
  needsUpdate: boolean
  dynamicCasterCount: number
  changedCasterCount: number
}

export interface ViewerShadowUpdateTracker {
  plan(signatures: readonly ViewerShadowUpdateSignature[], dynamic: boolean, force?: boolean): ViewerShadowUpdatePlan
  invalidate(): void
  reset(): void
  readonly initialized: boolean
}

export interface ViewerStaticBatchEligibility {
  meshVisible: boolean
  ancestorsVisible: boolean
  renderOrder: number
  layersMask: number
  customMeshHooks: boolean
  excluded: boolean
  instanced: boolean
  skinned: boolean
  morphing: boolean
  materialArray: boolean
  materialVisible: boolean
  transparent: boolean
  transmissive: boolean
  wireframe: boolean
  customMaterialHooks: boolean
  shaderMaterial: boolean
  negativeDeterminant: boolean
  positionAttribute: boolean
  interleavedAttribute: boolean
  partialDrawRange: boolean
  supportedAttributes: boolean
}

const NO_SHADOW_BUDGET: ViewerRenderOptimizationBudget['shadowCasters'] = {
  enabled: false,
  minimumDistance: Number.POSITIVE_INFINITY,
  cullAreaFraction: 0,
  restoreAreaFraction: 0,
}

/**
 * Resolve all render-saving decisions from one budget. Individual optimizers must
 * consume this result instead of observing frame rate independently.
 */
export function resolveViewerRenderOptimizationBudget(
  input: ViewerRenderOptimizationBudgetInput,
): ViewerRenderOptimizationBudget {
  if (!input.enabled || !input.webgl2) {
    return {
      tier: 'full',
      batchingEnabled: false,
      distanceDetailEnabled: false,
      shadowCasters: NO_SHADOW_BUDGET,
      shadowMapScale: 1,
    }
  }

  if (input.memoryState !== 'normal' || input.adaptiveMode === 'reduced-shadows') {
    return {
      tier: 'reduced',
      batchingEnabled: true,
      distanceDetailEnabled: true,
      shadowCasters: NO_SHADOW_BUDGET,
      shadowMapScale: 1,
    }
  }

  if (input.profileQuality === 'low') {
    return {
      tier: 'reduced',
      batchingEnabled: true,
      distanceDetailEnabled: true,
      shadowCasters: NO_SHADOW_BUDGET,
      shadowMapScale: 1,
    }
  }

  // The default/full path deliberately keeps every authored shadow caster and
  // shadow-map resolution. Performance work in the normal path must come from
  // batching and renderer-side shadow bookkeeping rather than hidden downgrades.
  if (!input.profileQuality) {
    return {
      tier: 'full',
      batchingEnabled: true,
      distanceDetailEnabled: true,
      shadowCasters: NO_SHADOW_BUDGET,
      shadowMapScale: 1,
    }
  }

  if (input.profileQuality === 'high') {
    return {
      tier: 'full',
      batchingEnabled: true,
      distanceDetailEnabled: false,
      shadowCasters: NO_SHADOW_BUDGET,
      shadowMapScale: 1,
    }
  }

  const cullAreaFraction = 0.00025
  return {
    tier: 'balanced',
    batchingEnabled: true,
    distanceDetailEnabled: true,
    shadowCasters: {
      enabled: true,
      minimumDistance: 12,
      cullAreaFraction,
      // A 50% projected-area increase is required before restoring the caster.
      restoreAreaFraction: cullAreaFraction * 1.5,
    },
    shadowMapScale: 1,
  }
}

export function createViewerShadowCasterPolicy(
  budget: ViewerRenderOptimizationBudget['shadowCasters'],
): ViewerShadowCasterPolicy {
  const enabledByKey = new Map<string, boolean>()

  const evaluate = (key: string, sample: ViewerShadowCasterSample): boolean => {
    const previous = enabledByKey.get(key)
    if (sample.excluded || sample.dynamic || !budget.enabled) {
      enabledByKey.set(key, true)
      return true
    }

    const area = Number.isFinite(sample.projectedAreaFraction)
      ? Math.max(0, sample.projectedAreaFraction)
      : Number.POSITIVE_INFINITY
    const distance = Number.isFinite(sample.distance) ? Math.max(0, sample.distance) : 0
    let enabled = previous ?? true

    if (enabled && distance >= budget.minimumDistance && area <= budget.cullAreaFraction) {
      enabled = false
    } else if (!enabled && (
      distance < budget.minimumDistance
      || area >= budget.restoreAreaFraction
    )) {
      enabled = true
    }

    enabledByKey.set(key, enabled)
    return enabled
  }

  return {
    evaluate,
    get: (key) => enabledByKey.get(key),
    forget: (key) => {
      enabledByKey.delete(key)
    },
    clear: () => {
      enabledByKey.clear()
    },
    get disabledCount() {
      let count = 0
      enabledByKey.forEach((enabled) => {
        if (!enabled) {
          count += 1
        }
      })
      return count
    },
  }
}

function matricesEqual(left: ArrayLike<number>, right: ArrayLike<number>): boolean {
  if (left.length !== right.length) {
    return false
  }
  for (let index = 0; index < left.length; index += 1) {
    if (!Object.is(left[index], right[index])) {
      return false
    }
  }
  return true
}

/**
 * Three.js shadow maps do not depend on the viewing camera. A camera-only move
 * therefore leaves this tracker clean and does not schedule another shadow pass.
 */
export function createViewerShadowUpdateTracker(): ViewerShadowUpdateTracker {
  let initialized = false
  let invalidated = true
  let previous = new Map<string, ViewerShadowUpdateSignature>()

  const plan = (
    signatures: readonly ViewerShadowUpdateSignature[],
    dynamic: boolean,
    force = false,
  ): ViewerShadowUpdatePlan => {
    const next = new Map<string, ViewerShadowUpdateSignature>()
    let changedCasterCount = 0
    for (const signature of signatures) {
      if (next.has(signature.key)) {
        continue
      }
      next.set(signature.key, {
        key: signature.key,
        matrix: Array.from(signature.matrix),
        instanceVersion: signature.instanceVersion,
        positionVersion: signature.positionVersion,
        materialVersion: signature.materialVersion,
        castShadow: signature.castShadow,
        visible: signature.visible,
      })
      const old = previous.get(signature.key)
      if (
        !old
        || old.instanceVersion !== signature.instanceVersion
        || old.positionVersion !== signature.positionVersion
        || old.materialVersion !== signature.materialVersion
        || old.castShadow !== signature.castShadow
        || old.visible !== signature.visible
        || !matricesEqual(old.matrix, signature.matrix)
      ) {
        changedCasterCount += 1
      }
    }
    previous.forEach((_value, key) => {
      if (!next.has(key)) {
        changedCasterCount += 1
      }
    })

    const mustRefresh = force || invalidated || !initialized || changedCasterCount > 0
    previous = next
    initialized = true
    invalidated = false
    return {
      // Skinned and morph-animated casters can change without a world-matrix
      // change, so they retain Three.js's regular per-frame shadow update.
      autoUpdate: dynamic,
      needsUpdate: mustRefresh,
      dynamicCasterCount: dynamic ? Math.max(1, signatures.length) : 0,
      changedCasterCount,
    }
  }

  return {
    plan,
    invalidate: () => {
      invalidated = true
    },
    reset: () => {
      initialized = false
      invalidated = true
      previous = new Map()
    },
    get initialized() {
      return initialized
    },
  }
}

export function isViewerStaticBatchEligible(
  input: ViewerStaticBatchEligibility,
): boolean {
  return input.meshVisible
    && input.ancestorsVisible
    && input.renderOrder === 0
    && input.layersMask === 1
    && !input.customMeshHooks
    && !input.excluded
    && !input.instanced
    && !input.skinned
    && !input.morphing
    && !input.materialArray
    && input.materialVisible
    && !input.transparent
    && !input.transmissive
    && !input.wireframe
    && !input.customMaterialHooks
    && !input.shaderMaterial
    && !input.negativeDeterminant
    && input.positionAttribute
    && !input.interleavedAttribute
    && !input.partialDrawRange
    && input.supportedAttributes
}
