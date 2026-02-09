import {
  TADAsset,
  SearchFilters,
  Comparison,
  FreshnessReport,
  AssetFreshness,
  FieldFreshness,
  MarketOverview,
  MeridianConfig,
  MeridianError,
  RegistryCommitment,
} from "./types";
import { RegistryLoader, LoadResult } from "./registry/loader";
import { BundledSource } from "./registry/sources/bundled";
import { LocalSource } from "./registry/sources/local";
import { searchAssets } from "./search/filter";
import { compareAssets } from "./search/compare";
import { computeCommitment, verifyCommitment } from "./registry/commitment";

export class Meridian {
  private loader: RegistryLoader;
  private config: Required<MeridianConfig>;
  private lastLoad: LoadResult | null = null;

  constructor(config: MeridianConfig = {}) {
    this.config = {
      registrySources: config.registrySources ?? ["bundled"],
      localRegistryPath: config.localRegistryPath ?? "",
      sourceTimeout: config.sourceTimeout ?? 5000,
      cacheMaxAge: config.cacheMaxAge ?? 3600,
      maxStalenessHours: config.maxStalenessHours ?? 48,
    };

    const sources = this.buildSources();
    this.loader = new RegistryLoader(sources, {
      cacheMaxAge: this.config.cacheMaxAge,
      sourceTimeout: this.config.sourceTimeout,
    });
  }

  static fromAssets(assets: TADAsset[]): Meridian {
    const m = new Meridian({ registrySources: ["bundled"] });
    m.loader = new RegistryLoader([new BundledSource(assets)], {
      cacheMaxAge: 999999,
    });
    return m;
  }

  // ─── Public API ───

  async search(filters: SearchFilters = {}): Promise<TADAsset[]> {
    const assets = await this.getAssets();
    return searchAssets(assets, filters);
  }

  async getAsset(id: string): Promise<TADAsset> {
    const assets = await this.getAssets();

    if (id.includes(":")) {
      const [chain, address] = id.split(":", 2);
      const found = assets.find(
        (a) =>
          a.chain === chain &&
          a.token_address?.toLowerCase() === address.toLowerCase()
      );
      if (found) return found;
    }

    const byCanonical = assets.find((a) => a.canonical_id === id);
    if (byCanonical) return byCanonical;

    const byAddress = assets.find(
      (a) => a.token_address?.toLowerCase() === id.toLowerCase()
    );
    if (byAddress) return byAddress;

    throw new MeridianError(
      "ASSET_NOT_FOUND",
      `No asset found for identifier: ${id}`,
      { id },
      false,
      "Check the identifier format. Use canonical_id (e.g., 'ondo-ousg') or chain:address (e.g., 'ethereum:0x1b19...')."
    );
  }

  async getCanonical(canonicalId: string): Promise<TADAsset[]> {
    const assets = await this.getAssets();
    const matches = assets.filter((a) => a.canonical_id === canonicalId);
    if (matches.length === 0) {
      throw new MeridianError(
        "ASSET_NOT_FOUND",
        `No assets found for canonical_id: ${canonicalId}`,
        { canonicalId },
        false
      );
    }
    return matches;
  }

  /**
   * Find all tokens that track the same real-world asset, regardless of issuer.
   * e.g., searchByUnderlying("XAU") → [PAXG, XAUt, any future gold token]
   */
  async searchByUnderlying(identifier: string): Promise<TADAsset[]> {
    const assets = await this.getAssets();
    const id = identifier.toUpperCase();
    return assets.filter(
      (a) => a.underlying?.identifier?.toUpperCase() === id
    );
  }

  async compare(ids: string[]): Promise<Comparison> {
    if (ids.length < 2 || ids.length > 6) {
      throw new Error("compare() requires 2-6 asset identifiers");
    }
    const assets = await Promise.all(ids.map((id) => this.getAsset(id)));
    return compareAssets(assets);
  }

  async overview(): Promise<MarketOverview> {
    const assets = await this.getAssets();

    const byCategory: Record<string, { count: number; tvl_usd: number }> = {};
    const byChain: Record<string, { count: number; tvl_usd: number }> = {};
    const byUnderlying: Record<string, { count: number; tokens: string[] }> = {};
    let totalTvl = 0;
    let dexTradeable = 0;
    let issuerVerified = 0;

    for (const a of assets) {
      if (!byCategory[a.category]) byCategory[a.category] = { count: 0, tvl_usd: 0 };
      byCategory[a.category].count++;
      byCategory[a.category].tvl_usd += a.tvl_usd ?? 0;

      if (!byChain[a.chain]) byChain[a.chain] = { count: 0, tvl_usd: 0 };
      byChain[a.chain].count++;
      byChain[a.chain].tvl_usd += a.tvl_usd ?? 0;

      // Underlying aggregation (Fix #2)
      if (a.underlying?.identifier) {
        const uid = a.underlying.identifier;
        if (!byUnderlying[uid]) byUnderlying[uid] = { count: 0, tokens: [] };
        byUnderlying[uid].count++;
        byUnderlying[uid].tokens.push(a.canonical_id ?? a.symbol ?? "unknown");
      }

      totalTvl += a.tvl_usd ?? 0;
      if (a.tradeable_on_dex) dexTradeable++;
      if (a.source.issuer_verification?.status === "verified") issuerVerified++;
    }

    return {
      total_assets: assets.length,
      total_tvl_usd: totalTvl,
      dex_tradeable_count: dexTradeable,
      issuer_verified_count: issuerVerified,
      by_category: byCategory,
      by_chain: byChain,
      by_underlying: byUnderlying,
      generated_at: new Date().toISOString(),
    };
  }

  /**
   * Freshness report with per-field provenance breakdown (Fix #3).
   */
  async freshness(id?: string): Promise<FreshnessReport> {
    const assets = id ? [await this.getAsset(id)] : await this.getAssets();
    const now = Date.now();

    const report: AssetFreshness[] = assets.map((a) => {
      const enriched = new Date(a.source.last_enriched).getTime();
      const ageHours = (now - enriched) / (1000 * 60 * 60);

      // Per-field freshness from data_provenance
      const fields: FieldFreshness[] = [];
      if (a.data_provenance) {
        for (const [field, prov] of Object.entries(a.data_provenance)) {
          const fieldAge = (now - new Date(prov.observed_at).getTime()) / (1000 * 60 * 60);
          // Staleness thresholds by confidence level:
          // on-chain data: stale after 24h
          // derived: stale after 12h
          // reported: stale after 48h
          // manual: stale after 168h (7 days)
          const thresholds: Record<string, number> = {
            "on-chain": 24,
            "derived": 12,
            "reported": 48,
            "manual": 168,
          };
          fields.push({
            field,
            source: prov.source,
            observed_at: prov.observed_at,
            confidence: prov.confidence,
            age_hours: Math.round(fieldAge * 10) / 10,
            stale: fieldAge > (thresholds[prov.confidence] ?? this.config.maxStalenessHours),
          });
        }
      }

      return {
        asset_id: a.canonical_id || `${a.chain}:${a.token_address}`,
        canonical_id: a.canonical_id,
        last_enriched: a.source.last_enriched,
        age_hours: Math.round(ageHours * 10) / 10,
        stale: ageHours > this.config.maxStalenessHours,
        fields,
      };
    });

    return {
      total_assets: report.length,
      fully_fresh: report.filter((r) => !r.stale).length,
      stale: report.filter((r) => r.stale).length,
      assets: report,
      generated_at: new Date().toISOString(),
    };
  }

  /**
   * Compute a content-addressed commitment for the current registry (Fix #1).
   * Returns a Merkle root that can be posted on-chain.
   */
  async commitment(): Promise<RegistryCommitment> {
    const assets = await this.getAssets();
    return computeCommitment(assets);
  }

  /**
   * Verify that the current registry matches an expected Merkle root.
   */
  async verifyCommitment(expectedRoot: string): Promise<boolean> {
    const assets = await this.getAssets();
    return verifyCommitment(assets, expectedRoot);
  }

  // ─── Internal ───

  private async getAssets(): Promise<TADAsset[]> {
    const result = await this.loader.load();
    this.lastLoad = result;
    return result.assets;
  }

  private buildSources() {
    const sources = [];
    for (const name of this.config.registrySources) {
      switch (name) {
        case "bundled":
          sources.push(new BundledSource([]));
          break;
        case "local":
          if (this.config.localRegistryPath) {
            sources.push(new LocalSource(this.config.localRegistryPath));
          }
          break;
      }
    }
    return sources;
  }
}

// Re-export everything
export * from "./types";
export { searchAssets } from "./search/filter";
export { compareAssets } from "./search/compare";
export { computeCommitment, verifyCommitment, computeLeafHash } from "./registry/commitment";
export { RegistryLoader } from "./registry/loader";
export { BundledSource } from "./registry/sources/bundled";
export { LocalSource } from "./registry/sources/local";
