import type {
  OptimizedResourceRecord,
  OptimizedSceneManifest,
} from './sceneOptimizer'

export type OptimizedResourceState =
  | 'idle'
  | 'queued'
  | 'loading'
  | 'ready'
  | 'failed'
  | 'unavailable'

export type OptimizedResourceResolveResult = {
  cacheHit: boolean
  byteLength?: number
}

export interface OptimizedResourceAdapter {
  /**
   * Ensure an external resource is persisted to the platform cache. The
   * implementation should avoid keeping large texture bytes in JS memory.
   */
  resolveExternal(record: OptimizedResourceRecord): Promise<OptimizedResourceResolveResult>
  /** Read bytes only when a renderer actually needs to parse the resource. */
  readExternalBytes(record: OptimizedResourceRecord): Promise<Uint8Array>
}

export type OptimizedResourceStoreOptions = {
  manifest: OptimizedSceneManifest
  adapter: OptimizedResourceAdapter
  readEmbedded?: (record: OptimizedResourceRecord) => Uint8Array | null
  maxConcurrentDownloads?: number
  maxAttempts?: number
  retryDelayMs?: number
}

export type OptimizedResourceStoreDiagnostics = {
  resourceCount: number
  readyCount: number
  loadingCount: number
  queuedCount: number
  failedCount: number
  unavailableCount: number
  cacheHitCount: number
  networkDownloadCount: number
  retryCount: number
  downloadedBytes: number
  maxConcurrentDownloads: number
  activeDownloadCount: number
}

type QueueEntry = {
  logicalId: string
  promise: Promise<OptimizedResourceState>
  resolve: (state: OptimizedResourceState) => void
  attempts: number
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
}

/**
 * Small, platform-neutral resource scheduler for optimized scene packages.
 * Browser/WeChat adapters own network and persistent storage; this class only
 * owns state, bounded concurrency, retry and diagnostics.
 */
export class OptimizedResourceStore {
  private readonly adapter: OptimizedResourceAdapter
  private readonly readEmbedded?: (record: OptimizedResourceRecord) => Uint8Array | null
  private readonly maxConcurrentDownloads: number
  private readonly maxAttempts: number
  private readonly retryDelayMs: number
  private readonly records = new Map<string, OptimizedResourceRecord>()
  private readonly states = new Map<string, OptimizedResourceState>()
  private readonly pending = new Map<string, QueueEntry>()
  private readonly queue: QueueEntry[] = []
  private activeDownloads = 0
  private cacheHitCount = 0
  private networkDownloadCount = 0
  private retryCount = 0
  private downloadedBytes = 0

  constructor(options: OptimizedResourceStoreOptions) {
    this.adapter = options.adapter
    this.readEmbedded = options.readEmbedded
    this.maxConcurrentDownloads = Math.max(1, Math.trunc(options.maxConcurrentDownloads ?? 2))
    this.maxAttempts = Math.max(1, Math.trunc(options.maxAttempts ?? 2))
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? 120)
    for (const record of options.manifest.resources) {
      this.records.set(record.logicalId, record)
      this.states.set(record.logicalId, record.availability === 'embedded' || record.resolvedUrl
        ? 'idle'
        : 'unavailable')
    }
  }

  stateOf(logicalId: string): OptimizedResourceState {
    return this.states.get(logicalId) ?? 'unavailable'
  }

  /** Ensure a resource is ready without retaining large bytes in JS memory. */
  ensureResource(logicalId: string): Promise<OptimizedResourceState> {
    const state = this.states.get(logicalId) ?? 'unavailable'
    if (state === 'ready' || state === 'failed' || state === 'unavailable') {
      return Promise.resolve(state)
    }
    const existing = this.pending.get(logicalId)
    if (existing) {
      return existing.promise
    }
    const record = this.records.get(logicalId)
    if (!record) {
      return Promise.resolve('unavailable')
    }
    if (record.availability === 'embedded') {
      const bytes = this.readEmbedded?.(record) ?? null
      const next: OptimizedResourceState = bytes ? 'ready' : 'unavailable'
      this.states.set(logicalId, next)
      return Promise.resolve(next)
    }
    if (!record.resolvedUrl) {
      this.states.set(logicalId, 'unavailable')
      return Promise.resolve('unavailable')
    }

    let resolvePromise!: (state: OptimizedResourceState) => void
    const promise = new Promise<OptimizedResourceState>((resolve) => {
      resolvePromise = resolve
    })
    const entry: QueueEntry = {
      logicalId,
      promise,
      resolve: resolvePromise,
      attempts: 0,
    }
    this.pending.set(logicalId, entry)
    this.queue.push(entry)
    this.states.set(logicalId, 'queued')
    this.pumpQueue()
    return promise
  }

  async ensureResources(logicalIds: readonly string[]): Promise<{
    ready: string[]
    failed: string[]
    unavailable: string[]
  }> {
    const ids = Array.from(new Set(logicalIds))
    const states = await Promise.all(ids.map(async (logicalId) => ({
      logicalId,
      state: await this.ensureResource(logicalId),
    })))
    return {
      ready: states.filter((entry) => entry.state === 'ready').map((entry) => entry.logicalId),
      failed: states.filter((entry) => entry.state === 'failed').map((entry) => entry.logicalId),
      unavailable: states.filter((entry) => entry.state === 'unavailable').map((entry) => entry.logicalId),
    }
  }

  async readBytes(logicalId: string): Promise<Uint8Array> {
    const record = this.records.get(logicalId)
    if (!record) {
      throw new Error(`Unknown optimized resource ${logicalId}`)
    }
    const state = await this.ensureResource(logicalId)
    if (state !== 'ready') {
      throw new Error(`Optimized resource ${logicalId} is ${state}`)
    }
    if (record.availability === 'embedded') {
      const bytes = this.readEmbedded?.(record) ?? null
      if (!bytes) throw new Error(`Embedded optimized resource ${logicalId} is missing`)
      return bytes
    }
    return this.adapter.readExternalBytes(record)
  }

  private pumpQueue(): void {
    while (this.activeDownloads < this.maxConcurrentDownloads && this.queue.length > 0) {
      const entry = this.queue.shift()!
      this.activeDownloads += 1
      this.states.set(entry.logicalId, 'loading')
      void this.resolveEntry(entry)
    }
  }

  private async resolveEntry(entry: QueueEntry): Promise<void> {
    const record = this.records.get(entry.logicalId)!
    entry.attempts += 1
    try {
      const result = await this.adapter.resolveExternal(record)
      this.states.set(entry.logicalId, 'ready')
      if (result.cacheHit) {
        this.cacheHitCount += 1
      } else {
        this.networkDownloadCount += 1
        this.downloadedBytes += Math.max(0, result.byteLength ?? record.byteSize)
      }
      this.finishEntry(entry, 'ready')
    } catch {
      if (entry.attempts < this.maxAttempts) {
        this.retryCount += 1
        this.states.set(entry.logicalId, 'queued')
        await delay(this.retryDelayMs * entry.attempts)
        this.queue.push(entry)
        this.activeDownloads -= 1
        this.pumpQueue()
        return
      }
      this.states.set(entry.logicalId, 'failed')
      this.finishEntry(entry, 'failed')
    }
  }

  private finishEntry(entry: QueueEntry, state: OptimizedResourceState): void {
    this.pending.delete(entry.logicalId)
    this.activeDownloads = Math.max(0, this.activeDownloads - 1)
    entry.resolve(state)
    this.pumpQueue()
  }

  diagnostics(): OptimizedResourceStoreDiagnostics {
    const values = Array.from(this.states.values())
    return {
      resourceCount: this.records.size,
      readyCount: values.filter((state) => state === 'ready').length,
      loadingCount: values.filter((state) => state === 'loading').length,
      queuedCount: values.filter((state) => state === 'queued').length,
      failedCount: values.filter((state) => state === 'failed').length,
      unavailableCount: values.filter((state) => state === 'unavailable').length,
      cacheHitCount: this.cacheHitCount,
      networkDownloadCount: this.networkDownloadCount,
      retryCount: this.retryCount,
      downloadedBytes: this.downloadedBytes,
      maxConcurrentDownloads: this.maxConcurrentDownloads,
      activeDownloadCount: this.activeDownloads,
    }
  }
}
