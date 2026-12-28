/**
 * Small LRU-style cache for immutable parsed templates shared by multiple
 * runtime consumers. Concurrent requests for the same key are coalesced so a
 * moderately expensive parser runs once per key.
 */
export interface SharedTemplateCacheHooks<T> {
  onHit?: (value: T) => void
  onCoalesced?: () => void
}

interface PendingTemplate<T> {
  promise: Promise<T | null>
  generation: number
}

export class SharedTemplateCache<T> {
  private readonly entries = new Map<string, T>()
  private readonly pending = new Map<string, PendingTemplate<T>>()
  private generation = 0
  private maxEntries: number

  constructor(maxEntries = 64) {
    this.maxEntries = maxEntries === Number.POSITIVE_INFINITY
      ? maxEntries
      : Number.isFinite(maxEntries) ? Math.max(1, Math.trunc(maxEntries)) : 64
  }

  configure(maxEntries: number): void {
    this.maxEntries = maxEntries === Number.POSITIVE_INFINITY
      ? maxEntries
      : Number.isFinite(maxEntries) ? Math.max(1, Math.trunc(maxEntries)) : 64
    this.trim()
  }

  get(key: string): T | null {
    const value = this.entries.get(key)
    if (value === undefined) {
      return null
    }
    this.entries.delete(key)
    this.entries.set(key, value)
    return value
  }

  getOrLoad(
    key: string,
    loader: () => Promise<T | null>,
    hooks: SharedTemplateCacheHooks<T> = {},
  ): Promise<T | null> {
    const cached = this.get(key)
    if (cached !== null) {
      hooks.onHit?.(cached)
      return Promise.resolve(cached)
    }
    const existing = this.pending.get(key)
    if (existing) {
      hooks.onCoalesced?.()
      return existing.promise
    }

    const generation = this.generation
    const promise = loader()
      .then((value) => {
        if (value !== null && generation === this.generation) {
          this.entries.set(key, value)
          this.trim()
        }
        return value
      })
      .finally(() => {
        if (this.pending.get(key)?.promise === promise) {
          this.pending.delete(key)
        }
      })
    this.pending.set(key, { promise, generation })
    return promise
  }

  clear(): void {
    this.generation += 1
    this.entries.clear()
    this.pending.clear()
  }

  size(): number {
    return this.entries.size
  }

  private trim(): void {
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value as string | undefined
      if (oldest === undefined) {
        return
      }
      this.entries.delete(oldest)
    }
  }
}
