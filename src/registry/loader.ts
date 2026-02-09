import { RegistrySource, TADAsset, MeridianError } from "../types";

export interface LoadResult {
  assets: TADAsset[];
  source: string;
  degraded: boolean;
  loadedAt: string;
}

/**
 * RegistryLoader tries sources in priority order with fallback.
 * If the primary source fails, it tries the next one.
 * Caches results in memory with TTL.
 */
export class RegistryLoader {
  private sources: RegistrySource[];
  private cache: LoadResult | null = null;
  private cacheMaxAge: number;  // seconds
  private sourceTimeout: number; // ms

  constructor(
    sources: RegistrySource[],
    opts: { cacheMaxAge?: number; sourceTimeout?: number } = {}
  ) {
    this.sources = sources.sort((a, b) => a.priority - b.priority);
    this.cacheMaxAge = opts.cacheMaxAge ?? 3600;
    this.sourceTimeout = opts.sourceTimeout ?? 5000;
  }

  async load(): Promise<LoadResult> {
    // Check cache
    if (this.cache) {
      const age = (Date.now() - new Date(this.cache.loadedAt).getTime()) / 1000;
      if (age < this.cacheMaxAge) {
        return this.cache;
      }
    }

    // Try sources in order
    let lastError: Error | null = null;
    let degraded = false;

    for (let i = 0; i < this.sources.length; i++) {
      const source = this.sources[i];
      try {
        const assets = await withTimeout(source.load(), this.sourceTimeout);
        if (assets.length === 0) continue;

        degraded = i > 0; // If we're not on the first source, we're degraded
        const result: LoadResult = {
          assets,
          source: source.name,
          degraded,
          loadedAt: new Date().toISOString(),
        };
        this.cache = result;
        return result;
      } catch (err) {
        lastError = err as Error;
        continue;
      }
    }

    // All sources failed — return cache with warning if available
    if (this.cache) {
      return {
        ...this.cache,
        degraded: true,
      };
    }

    throw new MeridianError(
      "REGISTRY_UNAVAILABLE",
      `All registry sources failed. Last error: ${lastError?.message}`,
      { sourcesAttempted: this.sources.map((s) => s.name) },
      false,
      "Check network connectivity or provide a local registry path."
    );
  }

  invalidateCache(): void {
    this.cache = null;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}
