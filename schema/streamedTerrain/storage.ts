import type { TerrainContentRef } from './protocol'

export interface TerrainContentStore {
  get(key: string): Promise<ArrayBuffer | null>
  put(key: string, value: ArrayBuffer, metadata?: Record<string, unknown>): Promise<void>
  delete(key: string): Promise<void>
  clear(): Promise<void>
  keys(): Promise<string[]>
}

export class MemoryTerrainContentStore implements TerrainContentStore {
  private readonly entries = new Map<string, ArrayBuffer>()

  async get(key: string): Promise<ArrayBuffer | null> {
    return this.entries.get(key)?.slice(0) ?? null
  }

  async put(key: string, value: ArrayBuffer): Promise<void> {
    this.entries.set(key, value.slice(0))
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key)
  }

  async clear(): Promise<void> {
    this.entries.clear()
  }

  async keys(): Promise<string[]> {
    return [...this.entries.keys()]
  }
}

/**
 * Browser adapter. Mini-program hosts provide their own implementation of the
 * same interface; keeping this optional also lets workers and tests run without
 * IndexedDB.
 */
export class IndexedDbTerrainContentStore implements TerrainContentStore {
  private readonly databaseName: string
  private databasePromise: Promise<IDBDatabase> | null = null

  constructor(databaseName = 'harmony-streamed-terrain-v1') {
    this.databaseName = databaseName
  }

  private open(): Promise<IDBDatabase> {
    if (!this.databasePromise) {
      this.databasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.databaseName, 1)
        request.onupgradeneeded = () => {
          const database = request.result
          if (!database.objectStoreNames.contains('content')) {
            database.createObjectStore('content')
          }
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error ?? new Error('无法打开地形缓存'))
      })
    }
    return this.databasePromise
  }

  private async transaction<T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const database = await this.open()
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction('content', mode)
      const request = action(transaction.objectStore('content'))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('地形缓存操作失败'))
      transaction.onabort = () => reject(transaction.error ?? new Error('地形缓存事务中止'))
    })
  }

  async get(key: string): Promise<ArrayBuffer | null> {
    const value = await this.transaction<unknown>('readonly', (store) => store.get(key))
    return value instanceof ArrayBuffer ? value : null
  }

  async put(key: string, value: ArrayBuffer): Promise<void> {
    await this.transaction('readwrite', (store) => store.put(value, key))
  }

  async delete(key: string): Promise<void> {
    await this.transaction('readwrite', (store) => store.delete(key))
  }

  async clear(): Promise<void> {
    await this.transaction('readwrite', (store) => store.clear())
  }

  async keys(): Promise<string[]> {
    const values = await this.transaction<IDBValidKey[]>('readonly', (store) => store.getAllKeys())
    return values.filter((value): value is string => typeof value === 'string')
  }
}

export function createPlatformTerrainContentStore(): TerrainContentStore {
  const miniStore = tryCreateMiniProgramTerrainContentStore()
  if (miniStore) {
    return miniStore
  }
  return typeof indexedDB === 'undefined'
    ? new MemoryTerrainContentStore()
    : new IndexedDbTerrainContentStore()
}

interface MiniFileSystem {
  readFile(options: {
    filePath: string
    success: (result: { data: ArrayBuffer | string }) => void
    fail: (error: unknown) => void
  }): void
  writeFile(options: {
    filePath: string
    data: ArrayBuffer
    success: () => void
    fail: (error: unknown) => void
  }): void
  readdir(options: {
    dirPath: string
    success: (result: { files: string[] }) => void
    fail: (error: unknown) => void
  }): void
  unlink(options: {
    filePath: string
    success: () => void
    fail: (error: unknown) => void
  }): void
  mkdir(options: {
    dirPath: string
    recursive?: boolean
    success: () => void
    fail: (error: unknown) => void
  }): void
}

interface MiniProgramHost {
  env?: { USER_DATA_PATH?: string }
  getFileSystemManager?: () => MiniFileSystem
}

/**
 * Uni-app exposes a small filesystem API on some mini-program hosts and no
 * IndexedDB. Content is keyed by the server's content hash, so a partially
 * missing directory or interrupted write can never be mistaken for valid data.
 */
export class MiniProgramTerrainContentStore implements TerrainContentStore {
  private readonly fileSystem: MiniFileSystem
  private readonly directory: string

  constructor(host: MiniProgramHost) {
    const fileSystem = host.getFileSystemManager?.()
    const root = host.env?.USER_DATA_PATH
    if (!fileSystem || !root) {
      throw new Error('当前小程序环境没有可用的文件系统')
    }
    this.fileSystem = fileSystem
    this.directory = `${root.replace(/\/+$/, '')}/harmony-terrain-v1`
  }

  private filePath(key: string): string {
    const safe = key.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 180)
    return `${this.directory}/${safe}`
  }

  private ensureDirectory(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.fileSystem.mkdir({
        dirPath: this.directory,
        recursive: true,
        success: resolve,
        fail: (error) => {
          const message = String((error as { errMsg?: string })?.errMsg ?? error)
          if (message.includes('exist')) resolve()
          else reject(error)
        },
      })
    })
  }

  async get(key: string): Promise<ArrayBuffer | null> {
    try {
      const value = await new Promise<ArrayBuffer | string>((resolve, reject) => {
        this.fileSystem.readFile({
          filePath: this.filePath(key),
          success: (result) => resolve(result.data),
          fail: reject,
        })
      })
      return value instanceof ArrayBuffer ? value : null
    } catch {
      return null
    }
  }

  async put(key: string, value: ArrayBuffer): Promise<void> {
    await this.ensureDirectory()
    await new Promise<void>((resolve, reject) => {
      this.fileSystem.writeFile({
        filePath: this.filePath(key),
        data: value,
        success: resolve,
        fail: reject,
      })
    })
  }

  async delete(key: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.fileSystem.unlink({
        filePath: this.filePath(key),
        success: resolve,
        fail: reject,
      })
    })
  }

  async clear(): Promise<void> {
    for (const key of await this.keys()) {
      await this.delete(key).catch(() => undefined)
    }
  }

  async keys(): Promise<string[]> {
    return await new Promise<string[]>((resolve) => {
      this.fileSystem.readdir({
        dirPath: this.directory,
        success: (result) => resolve(result.files),
        fail: () => resolve([]),
      })
    })
  }
}

function tryCreateMiniProgramTerrainContentStore(): TerrainContentStore | null {
  const scope = globalThis as typeof globalThis & {
    uni?: MiniProgramHost
    wx?: MiniProgramHost
  }
  const host = scope.uni ?? scope.wx
  if (!host?.getFileSystemManager || !host.env?.USER_DATA_PATH) {
    return null
  }
  try {
    return new MiniProgramTerrainContentStore(host)
  } catch {
    return null
  }
}

export class TerrainContentFetcher {
  private readonly store: TerrainContentStore
  private readonly inflight = new Map<string, Promise<ArrayBuffer>>()
  private readonly fetchImplementation: typeof fetch

  constructor(options: {
    store?: TerrainContentStore
    fetch?: typeof fetch
  } = {}) {
    this.store = options.store ?? createPlatformTerrainContentStore()
    this.fetchImplementation = options.fetch ?? fetch
  }

  async fetchBuffer(url: string, ref?: Pick<TerrainContentRef, 'sha256' | 'byteLength'>): Promise<ArrayBuffer> {
    const key = ref?.sha256 || url
    const cached = await this.store.get(key)
    if (cached && (!ref || cached.byteLength === ref.byteLength)) {
      return cached
    }
    const existing = this.inflight.get(key)
    if (existing) {
      return existing
    }
    const task = (async () => {
      const response = await this.fetchImplementation(url)
      if (!response.ok) {
        throw new Error(`地形块下载失败（${response.status}）：${url}`)
      }
      const buffer = await response.arrayBuffer()
      if (ref && buffer.byteLength !== ref.byteLength) {
        throw new Error(`地形块长度不匹配：${url}`)
      }
      if (ref?.sha256 && globalThis.crypto?.subtle) {
        const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer)
        const actual = [...new Uint8Array(digest)]
          .map((value) => value.toString(16).padStart(2, '0'))
          .join('')
        if (actual !== ref.sha256.toLowerCase()) {
          throw new Error(`地形块哈希不匹配：${url}`)
        }
      }
      await this.store.put(key, buffer)
      return buffer
    })()
    this.inflight.set(key, task)
    try {
      return await task
    } finally {
      this.inflight.delete(key)
    }
  }

  async fetchJson<T>(url: string): Promise<T> {
    const response = await this.fetchImplementation(url, {
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) {
      throw new Error(`地形清单下载失败（${response.status}）：${url}`)
    }
    return response.json() as Promise<T>
  }

  async clear(): Promise<void> {
    await this.store.clear()
  }

  async invalidate(key: string): Promise<void> {
    await this.store.delete(key)
  }

  async keys(): Promise<string[]> {
    return this.store.keys()
  }
}
