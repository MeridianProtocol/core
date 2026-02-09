import { TADAsset, SearchFilters, confidenceAtLeast } from "../types";

/**
 * Pure function: filters and sorts an array of TADAssets.
 * No side effects, no network calls.
 */
export function searchAssets(assets: TADAsset[], filters: SearchFilters): TADAsset[] {
  let results = assets;

  // ─── Structured filters ───

  if (filters.category) {
    results = results.filter((a) => a.category === filters.category);
  }

  if (filters.chain) {
    results = results.filter((a) => a.chain === filters.chain);
  }

  if (filters.canonical_id) {
    results = results.filter((a) => a.canonical_id === filters.canonical_id);
  }

  if (filters.tradeable_on_dex !== undefined) {
    results = results.filter((a) => a.tradeable_on_dex === filters.tradeable_on_dex);
  }

  if (filters.issuer_verified !== undefined) {
    if (filters.issuer_verified) {
      results = results.filter(
        (a) => a.source.issuer_verification?.status === "verified"
      );
    } else {
      results = results.filter(
        (a) => a.source.issuer_verification?.status !== "verified"
      );
    }
  }

  if (filters.min_yield !== undefined) {
    results = results.filter((a) => a.apy !== null && a.apy >= filters.min_yield!);
  }

  if (filters.max_yield !== undefined) {
    results = results.filter((a) => a.apy !== null && a.apy <= filters.max_yield!);
  }

  if (filters.max_minimum !== undefined) {
    results = results.filter(
      (a) => a.minimum_usd === null || a.minimum_usd <= filters.max_minimum!
    );
  }

  if (filters.liquidity) {
    results = results.filter((a) => a.liquidity === filters.liquidity);
  }

  if (filters.max_staleness_hours !== undefined) {
    const now = Date.now();
    results = results.filter((a) => {
      const enriched = new Date(a.source.last_enriched).getTime();
      const ageHours = (now - enriched) / (1000 * 60 * 60);
      return ageHours <= filters.max_staleness_hours!;
    });
  }

  if (filters.tags && filters.tags.length > 0) {
    results = results.filter((a) =>
      filters.tags!.some((tag) => a.tags.includes(tag))
    );
  }

  // ─── Underlying asset filters (Fix #2) ───

  if (filters.underlying_identifier) {
    const id = filters.underlying_identifier.toUpperCase();
    results = results.filter(
      (a) => a.underlying?.identifier?.toUpperCase() === id
    );
  }

  if (filters.underlying_type) {
    results = results.filter(
      (a) => a.underlying?.type === filters.underlying_type
    );
  }

  // ─── Provenance confidence filter (Fix #3) ───

  if (filters.min_confidence) {
    const { field, confidence } = filters.min_confidence;
    results = results.filter((a) => {
      if (!a.data_provenance || !a.data_provenance[field]) return false;
      return confidenceAtLeast(a.data_provenance[field].confidence, confidence);
    });
  }

  // ─── Free-text search ───

  if (filters.query) {
    const q = filters.query.toLowerCase();
    results = results.filter((a) => {
      const searchable = [
        a.name,
        a.symbol,
        a.issuer,
        a.canonical_id,
        a.description,
        a.category,
        a.subcategory,
        a.chain,
        a.underlying?.identifier,
        a.underlying?.description,
        ...(a.tags || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return searchable.includes(q);
    });
  }

  // ─── Sort ───

  const direction = filters.sort_direction === "asc" ? 1 : -1;

  if (filters.sort_by) {
    results.sort((a, b) => {
      switch (filters.sort_by) {
        case "apy":
          return ((a.apy ?? -1) - (b.apy ?? -1)) * direction;
        case "tvl":
          return ((a.tvl_usd ?? 0) - (b.tvl_usd ?? 0)) * direction;
        case "freshness": {
          const aTime = new Date(a.source.last_enriched).getTime();
          const bTime = new Date(b.source.last_enriched).getTime();
          return (aTime - bTime) * direction;
        }
        case "name":
          return (a.name ?? "").localeCompare(b.name ?? "") * direction;
        default:
          return 0;
      }
    });
  }

  // ─── Limit ───

  if (filters.limit) {
    results = results.slice(0, filters.limit);
  }

  return results;
}
