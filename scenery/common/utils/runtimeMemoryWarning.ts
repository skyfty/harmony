export type RuntimeMemoryWarningEvent = {
  level?: number
}

export type RuntimeMemoryWarningHost = {
  canIUse?: (schema: string) => boolean
  onMemoryWarning?: (listener: (event: RuntimeMemoryWarningEvent) => void) => void
  offMemoryWarning?: (listener: (event: RuntimeMemoryWarningEvent) => void) => void
}

export function registerRuntimeMemoryWarning(
  host: RuntimeMemoryWarningHost,
  listener: (event: RuntimeMemoryWarningEvent) => void,
): boolean {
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
