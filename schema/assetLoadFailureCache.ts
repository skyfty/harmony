export const DEFAULT_ASSET_LOAD_FAILURE_TTL_MS = 30_000;

type AssetLoadFailureEntry = {
  sourceIdentity: string;
  expiresAt: number;
};

/**
 * Bounds repeated network attempts for one unavailable asset/source pair.
 * This is intentionally independent from the positive asset cache.
 */
export class AssetLoadFailureCache {
  private readonly failures = new Map<string, AssetLoadFailureEntry>();
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(options: {
    now?: () => number;
    ttlMs?: number;
  } = {}) {
    this.now = options.now ?? Date.now;
    this.ttlMs = Math.max(1, options.ttlMs ?? DEFAULT_ASSET_LOAD_FAILURE_TTL_MS);
  }

  shouldSkip(assetId: string, sourceIdentity: string): boolean {
    const failure = this.failures.get(assetId);
    if (!failure) {
      return false;
    }
    if (failure.sourceIdentity !== sourceIdentity) {
      this.failures.delete(assetId);
      return false;
    }
    return failure.expiresAt > this.now();
  }

  record(assetId: string, sourceIdentity: string): void {
    this.failures.set(assetId, {
      sourceIdentity,
      expiresAt: this.now() + this.ttlMs,
    });
  }

  clearAsset(assetId: string): void {
    this.failures.delete(assetId);
  }

  clear(): void {
    this.failures.clear();
  }
}
