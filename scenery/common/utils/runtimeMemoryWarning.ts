export type RuntimeMemoryWarningEvent = {
  level?: number
}

export type RuntimeMemoryWarningHost = {
  getSystemInfoSync?: () => {
    platform?: string
    uniPlatform?: string
  }
  canIUse?: (schema: string) => boolean
  onMemoryWarning?: (listener: (event: RuntimeMemoryWarningEvent) => void) => void
  offMemoryWarning?: (listener: (event: RuntimeMemoryWarningEvent) => void) => void
}

function isWebRuntime(host: RuntimeMemoryWarningHost): boolean {
  if (typeof host.getSystemInfoSync !== 'function') {
    return false
  }
  try {
    const info = host.getSystemInfoSync()
    return String(info?.uniPlatform ?? '').trim().toLowerCase() === 'web'
      || String(info?.platform ?? '').trim().toLowerCase() === 'web'
  } catch {
    return false
  }
}

export function registerRuntimeMemoryWarning(
  host: RuntimeMemoryWarningHost,
  listener: (event: RuntimeMemoryWarningEvent) => void,
): boolean {
  // H5 compatibility facades expose this WeChat-only method and log an error
  // when it is called. Detect the runtime before invoking either capability
  // probe so web consoles stay clean.
  if (isWebRuntime(host)) {
    return false
  }
  if (typeof host.onMemoryWarning !== 'function') {
    return false
  }
  if (typeof host.canIUse === 'function') {
    try {
      if (!host.canIUse('onMemoryWarning')) {
        return false
      }
    } catch {
      return false
    }
  }
  try {
    host.onMemoryWarning.call(host, listener)
    return true
  } catch {
    return false
  }
}

export function unregisterRuntimeMemoryWarning(
  host: RuntimeMemoryWarningHost,
  listener: (event: RuntimeMemoryWarningEvent) => void,
): void {
  if (typeof host.offMemoryWarning !== 'function') {
    return
  }
  try {
    host.offMemoryWarning.call(host, listener)
  } catch {
    // Unsupported compatibility facades can expose this method without implementing it.
  }
}
