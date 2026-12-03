import { reactive } from 'vue'
import type { RuntimeMemoryGuardState } from '@harmony/schema/core'
import { resolveRuntimeMemoryGuardStateForWarning } from '@harmony/schema/core'
import {
  registerRuntimeMemoryWarning,
  unregisterRuntimeMemoryWarning,
  type RuntimeMemoryWarningEvent,
  type RuntimeMemoryWarningHost,
} from '../common/utils/runtimeMemoryWarning'

type MemoryWarningEvent = RuntimeMemoryWarningEvent

type WxLike = RuntimeMemoryWarningHost & {
  getDeviceInfo?: () => {
    platform?: string
    model?: string
    system?: string
    memorySize?: string | number
    benchmarkLevel?: number
  }
  getDeviceBenchmarkInfo?: (options: {
    success?: (result: { benchmarkLevel?: number; modelLevel?: number }) => void
    fail?: () => void
  }) => void
  getRealtimeLogManager?: () => {
    warn: (...args: unknown[]) => void
    info: (...args: unknown[]) => void
  }
}

type UniLike = {
  getSystemInfoSync?: () => {
    platform?: string
    model?: string
    system?: string
    benchmarkLevel?: number
    memorySize?: string | number
  }
}

export interface RuntimeMemoryGuardOptions {
  onModerate?: () => void
  onCritical?: () => void
  onExtremeCritical?: () => void
  onRestoreModerate?: () => void
}

export interface RuntimeMemoryGuardStateRecord {
  enabled: boolean
  platform: string
  state: RuntimeMemoryGuardState
  extreme: boolean
  lastWarningAt: number
  warningCount: number
  /** Device RAM in MB, when the host exposes it (`wx.getDeviceInfo().memorySize`). */
  deviceMemoryMb: number
  /** Device benchmark level, when the host exposes it (`wx.getDeviceInfo().benchmarkLevel`). */
  deviceBenchmarkLevel: number
}

function getGlobalWx(): WxLike | null {
  const globalApp = globalThis as typeof globalThis & { wx?: WxLike }
  return globalApp.wx ?? null
}

function getGlobalUni(): UniLike | null {
  const globalApp = globalThis as typeof globalThis & { uni?: UniLike }
  return globalApp.uni ?? null
}

function resolvePlatform(wxLike: WxLike | null, uniLike: UniLike | null): string {
  const wxInfo = wxLike?.getDeviceInfo?.()
  if (typeof wxInfo?.platform === 'string') {
    return wxInfo.platform.toLowerCase()
  }
  const uniInfo = uniLike?.getSystemInfoSync?.()
  if (typeof uniInfo?.platform === 'string') {
    return uniInfo.platform.toLowerCase()
  }
  return ''
}

function logMemoryWarning(wxLike: WxLike | null, payload: Record<string, unknown>): void {
  const logger = wxLike?.getRealtimeLogManager?.()
  if (!logger) {
    return
  }
  try {
    logger.warn('[runtime-memory-guard]', payload)
  } catch {
    // best-effort telemetry
  }
}

export function useRuntimeMemoryGuard(options: RuntimeMemoryGuardOptions = {}) {
  const state = reactive<RuntimeMemoryGuardStateRecord>({
    enabled: false,
    platform: '',
    state: 'normal',
    extreme: false,
    lastWarningAt: 0,
    warningCount: 0,
    deviceMemoryMb: 0,
    deviceBenchmarkLevel: 0,
  })

  let warningListener: ((event: MemoryWarningEvent) => void) | null = null
  let restoreTimer: ReturnType<typeof setTimeout> | null = null

  // Best-effort: only older/newer base libraries on some platforms report these fields.
  const syncDeviceInfo = (wxLike: WxLike): void => {
    const info = wxLike.getDeviceInfo?.()
    const rawMemorySize = info?.memorySize
    const memoryMb = typeof rawMemorySize === 'string'
      ? Number.parseFloat(rawMemorySize)
      : typeof rawMemorySize === 'number'
        ? rawMemorySize
        : Number.NaN
    state.deviceMemoryMb = Number.isFinite(memoryMb) && memoryMb > 0 ? Math.round(memoryMb) : 0
    const rawBenchmarkLevel = info?.benchmarkLevel
    state.deviceBenchmarkLevel = typeof rawBenchmarkLevel === 'number'
      && Number.isFinite(rawBenchmarkLevel)
      && rawBenchmarkLevel > 0
      ? Math.trunc(rawBenchmarkLevel)
      : 0
  }

  const applyState = (nextState: RuntimeMemoryGuardState, extreme: boolean): void => {
    if (state.state === nextState && state.extreme === extreme) {
      return
    }
    state.state = nextState
    state.extreme = extreme
    if (extreme) {
      options.onExtremeCritical?.()
      return
    }
    if (nextState === 'critical') {
      options.onCritical?.()
    } else if (nextState === 'moderate') {
      options.onModerate?.()
    }
  }

  const scheduleRestore = (): void => {
    if (restoreTimer) {
      clearTimeout(restoreTimer)
    }
    restoreTimer = setTimeout(() => {
      if (state.state === 'critical') {
        applyState('moderate', false)
      } else if (state.state === 'moderate') {
        applyState('normal', false)
        options.onRestoreModerate?.()
      }
      restoreTimer = null
    }, 30_000)
  }

  const handleWarning = (event: MemoryWarningEvent): void => {
    const now = Date.now()
    state.lastWarningAt = now
    state.warningCount += 1
    const extreme = state.platform === 'android' && typeof event.level === 'number' && event.level >= 15
    const nextState = resolveRuntimeMemoryGuardStateForWarning({
      platform: state.platform,
      level: event.level ?? null,
      previousState: state.state,
      warningCount: state.warningCount,
      now,
      lastWarningAt: state.state === 'normal' ? now : state.lastWarningAt,
    })
    applyState(nextState, extreme)
    logMemoryWarning(getGlobalWx(), {
      platform: state.platform,
      level: event.level ?? null,
      nextState,
      extreme,
      warningCount: state.warningCount,
    })
    if (nextState !== 'normal') {
      scheduleRestore()
    }
  }

  const start = (): void => {
    const wxLike = getGlobalWx()
    const uniLike = getGlobalUni()
    if (!wxLike) {
      state.enabled = false
      return
    }
    try {
      state.platform = resolvePlatform(wxLike, uniLike)
    } catch {
      state.platform = ''
    }
    try {
      syncDeviceInfo(wxLike)
    } catch {
      state.deviceMemoryMb = 0
      state.deviceBenchmarkLevel = 0
    }
    const listener = (event: MemoryWarningEvent) => handleWarning(event)
    state.enabled = registerRuntimeMemoryWarning(wxLike, listener)
    warningListener = state.enabled ? listener : null
  }

  const stop = (): void => {
    const wxLike = getGlobalWx()
    const listener = warningListener
    warningListener = null
    if (listener && wxLike) {
      unregisterRuntimeMemoryWarning(wxLike, listener)
    }
    if (restoreTimer) {
      clearTimeout(restoreTimer)
      restoreTimer = null
    }
    state.enabled = false
    state.state = 'normal'
    state.extreme = false
    state.lastWarningAt = 0
    state.warningCount = 0
    state.deviceMemoryMb = 0
    state.deviceBenchmarkLevel = 0
  }

  return {
    state,
    start,
    stop,
    handleWarning,
  }
}
