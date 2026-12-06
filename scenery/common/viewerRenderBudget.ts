import type { DeviceAdaptationProfile } from '@harmony/schema/deviceAdaptation'

export type ViewerRenderMemoryState = 'normal' | 'moderate' | 'critical'

export interface ViewerRenderBudgetInput {
  basePixelRatio: number
  baseShadowsEnabled: boolean
  isWeChatMiniProgram: boolean
  landscapePixelRatioCap: number | null
  profile: Pick<DeviceAdaptationProfile, 'quality' | 'pixelRatioCap' | 'shadowsEnabled'> | null
  memoryState: ViewerRenderMemoryState
}

export interface ViewerRenderBudget {
  pixelRatio: number
  shadowsEnabled: boolean
}

function positiveFinite(value: number | null | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

export function resolveViewerRenderBudget(input: ViewerRenderBudgetInput): ViewerRenderBudget {
  const basePixelRatio = Math.max(0.5, positiveFinite(input.basePixelRatio, 1))
  let pixelRatio = basePixelRatio
  let shadowsEnabled = input.baseShadowsEnabled

  if (input.profile) {
    if (input.profile.quality === 'low') {
      shadowsEnabled = false
    }
    if (!input.profile.shadowsEnabled) {
      shadowsEnabled = false
    }
  }

  if (!input.isWeChatMiniProgram && input.profile) {
    const profilePixelRatio = Math.min(
      basePixelRatio,
      positiveFinite(input.profile.pixelRatioCap, basePixelRatio),
    )
    if (input.profile.quality === 'low') {
      pixelRatio = Math.min(profilePixelRatio, 1)
    } else if (input.profile.quality === 'balanced') {
      pixelRatio = Math.min(profilePixelRatio, 1.5)
    } else {
      pixelRatio = profilePixelRatio
    }
  }

  // Keep the mini-program viewer at a fixed 2x buffer. Lowering it to 0.75 was
  // observed not to improve movement-heavy scene FPS, which indicates that the
  // limiting cost is not primarily fragment fill. Diagnose the remaining cost
  // through the per-stage probe and draw-call counters instead of silently
  // trading away visual sharpness. Device profiles may still reduce shadows and
  // lazy-load meshes.
  if (!input.isWeChatMiniProgram && input.landscapePixelRatioCap !== null) {
    pixelRatio = Math.min(
      pixelRatio,
      positiveFinite(input.landscapePixelRatioCap, pixelRatio),
    )
  }

  if (input.memoryState !== 'normal') {
    pixelRatio = Math.min(pixelRatio, 1)
    shadowsEnabled = false
  }

  return {
    pixelRatio: Math.round(Math.max(0.5, pixelRatio) * 100) / 100,
    shadowsEnabled,
  }
}
