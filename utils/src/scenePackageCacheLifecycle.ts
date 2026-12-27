export type ScenePackageCacheInvalidationJournal = {
  version: 1;
  ownerRuntimeId: string;
  createdAt: number;
};

export type ScenePackageCacheLifecycleHost = {
  runtimeId: string;
  now: () => number;
  readInvalidationJournal: () => string | null;
  writeInvalidationJournal: (value: string) => void;
  removeInvalidationJournal: () => void;
  clearCache: () => void;
  isManagedCacheInitialized: () => boolean;
  markManagedCacheInitialized: () => void;
};

export type ScenePackageCacheUpdatePreparation = {
  marked: true;
  cleared: boolean;
};

function parseInvalidationJournal(raw: string | null): ScenePackageCacheInvalidationJournal | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ScenePackageCacheInvalidationJournal>;
    if (
      parsed.version !== 1
      || typeof parsed.ownerRuntimeId !== 'string'
      || !parsed.ownerRuntimeId
      || typeof parsed.createdAt !== 'number'
    ) {
      return null;
    }
    return {
      version: 1,
      ownerRuntimeId: parsed.ownerRuntimeId,
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

/**
 * Keeps scene package caching closed across a mini-program update.
 *
 * The invalidation journal lives outside the cache directory. The runtime that
 * creates it never consumes it, so an in-flight write from the old package
 * cannot make an old package visible again before the update restart.
 */
export class ScenePackageCacheLifecycle {
  private readonly host: ScenePackageCacheLifecycleHost;

  constructor(host: ScenePackageCacheLifecycleHost) {
    this.host = host;
  }

  ensureReady(): void {
    let journalRaw: string | null;
    try {
      journalRaw = this.host.readInvalidationJournal();
    } catch {
      throw new Error('无法读取场景包缓存状态，请重新打开小程序');
    }

    if (journalRaw !== null) {
      const journal = parseInvalidationJournal(journalRaw);
      if (journal?.ownerRuntimeId === this.host.runtimeId) {
        throw new Error('旧场景包缓存已失效，将在小程序更新后重新下载');
      }

      try {
        // A missing, malformed or foreign journal is a pending invalidation
        // from another runtime. Never expose the cache until both the purge and
        // journal removal are durable.
        this.host.clearCache();
        this.host.removeInvalidationJournal();
      } catch {
        throw new Error('旧场景包缓存尚未清理完成，请稍后重试');
      }
    }

    let managedCacheInitialized: boolean;
    try {
      managedCacheInitialized = this.host.isManagedCacheInitialized();
    } catch {
      throw new Error('无法读取场景包缓存初始化状态，请稍后重试');
    }

    if (!managedCacheInitialized) {
      try {
        this.host.clearCache();
        this.host.markManagedCacheInitialized();
      } catch {
        throw new Error('场景包缓存初始化失败，请稍后重试');
      }
    }
  }

  prepareForUpdate(): ScenePackageCacheUpdatePreparation {
    const journal: ScenePackageCacheInvalidationJournal = {
      version: 1,
      ownerRuntimeId: this.host.runtimeId,
      createdAt: this.host.now(),
    };

    // If this write fails, the caller must not apply the update. Once it
    // succeeds, cleanup failures are retryable without reopening the cache.
    this.host.writeInvalidationJournal(JSON.stringify(journal));

    try {
      this.host.clearCache();
      return { marked: true, cleared: true };
    } catch {
      return { marked: true, cleared: false };
    }
  }
}
