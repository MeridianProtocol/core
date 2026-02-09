// ═══════════════════════════════════════════════════════════════
// @meridian-rwa/core — Type definitions
// v1.1: Adds underlying identity, data provenance, commitments
// ═══════════════════════════════════════════════════════════════

// ─── Underlying Asset Identity (Fix #2) ───

export interface UnderlyingAsset {
  type: "commodity" | "security" | "fund" | "currency" | "property" | "loan";
  /**
   * Standard identifier for the real-world asset.
   * Commodities: ISO 4217 (XAU, XAG). Securities: ISIN.
   * Funds/ETFs: Ticker or ISIN. Currencies: ISO 4217.
   * Property/Loans: null (no universal ID).
   */
  identifier: string | null;
  description: string;
}

// ─── Data Provenance (Fix #3) ───

export type ProvenanceConfidence = "on-chain" | "derived" | "reported" | "manual";

export interface FieldProvenance {
  source: string;
  observed_at: string;
  confidence: ProvenanceConfidence;
  block_number?: number;
}

export type DataProvenance = Record<string, FieldProvenance>;

// ─── Registry Commitment (Fix #1) ───

export interface RegistryCommitment {
  merkle_root: string;
  entries_count: number;
  committed_at: string;
  target_chain?: "base" | "arbitrum" | "ethereum";
  tx_hash?: string | null;
  block_number?: number | null;
}

// ─── Core TAD Types ───

export interface IssuerVerification {
  status: "verified" | "unverified" | "mismatch" | "not_checked";
  domain: string | null;
  verified_at: string | null;
}

export interface AssetSource {
  type: "issuer-verified" | "issuer" | "community" | "automated" | "oracle";
  contributor: string;
  verified: boolean;
  issuer_verification: IssuerVerification;
  submitted_at: string;
  last_enriched: string;
}

export interface AssetAlert {
  type: "community" | "ci";
  severity: "high" | "medium" | "low";
  message: string;
  reported_by?: string;
  reported_at?: string;
  issue_url?: string;
}

export interface RelatedChain {
  chain: string;
  token_address: string | null;
}

export interface TADAsset {
  tad_version: string;
  token_address: string | null;
  chain: string;
  category: "treasury" | "credit" | "real_estate" | "commodity" | "equity";
  canonical_id: string | null;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  underlying: UnderlyingAsset | null;
  apy: number | null;
  minimum_usd: number | null;
  liquidity: "high" | "medium" | "limited" | null;
  subcategory: string | null;
  issuer: string | null;
  issuer_url: string | null;
  docs_url: string | null;
  audit_url: string | null;
  total_supply: number | null;
  holder_count: number | null;
  price_usd: number | null;
  tvl_usd: number | null;
  tradeable_on_dex: boolean | null;
  access_tier: "open" | "kyc_required" | "accredited_only" | "unknown" | null;
  access_notes: string | null;
  source: AssetSource;
  data_provenance: DataProvenance | null;
  alerts: AssetAlert[] | null;
  description: string | null;
  tags: string[];
  related_chains: RelatedChain[];
}

// ─── Search ───

export interface SearchFilters {
  query?: string;
  category?: TADAsset["category"];
  chain?: string;
  min_yield?: number;
  max_yield?: number;
  max_minimum?: number;
  liquidity?: TADAsset["liquidity"];
  canonical_id?: string;
  tradeable_on_dex?: boolean;
  issuer_verified?: boolean;
  max_staleness_hours?: number;
  tags?: string[];
  underlying_identifier?: string;
  underlying_type?: UnderlyingAsset["type"];
  min_confidence?: { field: string; confidence: ProvenanceConfidence };
  sort_by?: "apy" | "tvl" | "freshness" | "name";
  sort_direction?: "asc" | "desc";
  limit?: number;
}

// ─── Comparison ───

export interface ComparisonHighlight {
  field: string;
  best_asset_id: string;
  best_value: string | number | boolean | null;
  values: Record<string, string | number | boolean | null>;
}

export interface Comparison {
  assets: TADAsset[];
  highlights: ComparisonHighlight[];
  generated_at: string;
}

// ─── Freshness ───

export interface FieldFreshness {
  field: string;
  source: string;
  observed_at: string;
  confidence: ProvenanceConfidence;
  age_hours: number;
  stale: boolean;
}

export interface AssetFreshness {
  asset_id: string;
  canonical_id: string | null;
  last_enriched: string;
  age_hours: number;
  stale: boolean;
  fields: FieldFreshness[];
}

export interface FreshnessReport {
  total_assets: number;
  fully_fresh: number;
  stale: number;
  assets: AssetFreshness[];
  generated_at: string;
}

// ─── Market Overview ───

export interface MarketOverview {
  total_assets: number;
  total_tvl_usd: number;
  dex_tradeable_count: number;
  issuer_verified_count: number;
  by_category: Record<string, { count: number; tvl_usd: number }>;
  by_chain: Record<string, { count: number; tvl_usd: number }>;
  by_underlying: Record<string, { count: number; tokens: string[] }>;
  generated_at: string;
}

// ─── Registry Source ───

export interface RegistrySource {
  name: string;
  priority: number;
  load(): Promise<TADAsset[]>;
  healthCheck(): Promise<boolean>;
}

// ─── Configuration ───

export interface MeridianConfig {
  registrySources?: Array<"github" | "bundled" | "local">;
  localRegistryPath?: string;
  sourceTimeout?: number;
  cacheMaxAge?: number;
  maxStalenessHours?: number;
}

// ─── Errors ───

export type MeridianErrorCode =
  | "ASSET_NOT_FOUND"
  | "ASSET_STALE"
  | "ASSET_DELISTED"
  | "NOT_DEX_TRADEABLE"
  | "PRICE_DIVERGENCE"
  | "ISSUER_MISMATCH"
  | "COMMUNITY_ALERT"
  | "REGISTRY_UNAVAILABLE"
  | "SOURCE_DEGRADED";

export class MeridianError extends Error {
  code: MeridianErrorCode;
  context: Record<string, unknown>;
  recoverable: boolean;
  suggestedAction: string | null;

  constructor(
    code: MeridianErrorCode,
    message: string,
    context: Record<string, unknown> = {},
    recoverable = false,
    suggestedAction: string | null = null
  ) {
    super(message);
    this.name = "MeridianError";
    this.code = code;
    this.context = context;
    this.recoverable = recoverable;
    this.suggestedAction = suggestedAction;
  }
}

// ─── Confidence ordering utility ───

const CONFIDENCE_ORDER: Record<ProvenanceConfidence, number> = {
  "on-chain": 4,
  "derived": 3,
  "reported": 2,
  "manual": 1,
};

export function confidenceAtLeast(
  actual: ProvenanceConfidence,
  minimum: ProvenanceConfidence
): boolean {
  return CONFIDENCE_ORDER[actual] >= CONFIDENCE_ORDER[minimum];
}
