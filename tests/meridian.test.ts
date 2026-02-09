import {
  Meridian,
  TADAsset,
  MeridianError,
  computeCommitment,
  verifyCommitment,
  computeLeafHash,
  confidenceAtLeast,
} from "../src/index";
import seedAssets from "./fixtures/seed-assets.json";

const assets = seedAssets as unknown as TADAsset[];

describe("Meridian SDK v1.1", () => {
  let m: Meridian;

  beforeAll(() => {
    m = Meridian.fromAssets(assets);
  });

  // ═══════════════════════════════════════
  // ORIGINAL TESTS (updated for v1.1 schema)
  // ═══════════════════════════════════════

  describe("search()", () => {
    test("returns all assets with no filters", async () => {
      const results = await m.search();
      expect(results).toHaveLength(7);
    });

    test("filters by category", async () => {
      const treasuries = await m.search({ category: "treasury" });
      expect(treasuries).toHaveLength(5);
      treasuries.forEach((a) => expect(a.category).toBe("treasury"));
    });

    test("filters by tradeable_on_dex", async () => {
      const tradeable = await m.search({ tradeable_on_dex: true });
      expect(tradeable).toHaveLength(3);
      expect(tradeable.map((a) => a.symbol).sort()).toEqual(["PAXG", "XAUt", "bIB01"]);
    });

    test("filters commodity + tradeable_on_dex returns PAXG and XAUt", async () => {
      const results = await m.search({
        category: "commodity",
        tradeable_on_dex: true,
      });
      expect(results.length).toBeGreaterThanOrEqual(2);
      expect(results.map((a) => a.symbol).sort()).toEqual(["PAXG", "XAUt"]);
    });

    test("filters by min_yield", async () => {
      const highYield = await m.search({ min_yield: 5.0 });
      expect(highYield).toHaveLength(1);
      expect(highYield[0].symbol).toBe("USDY");
    });

    test("filters by max_minimum excludes BUIDL", async () => {
      const accessible = await m.search({ max_minimum: 10000 });
      expect(accessible.find((a) => a.symbol === "BUIDL")).toBeUndefined();
      expect(accessible.find((a) => a.symbol === "OUSG")).toBeDefined();
    });

    test("free-text search for 'gold'", async () => {
      const results = await m.search({ query: "gold" });
      expect(results.length).toBeGreaterThanOrEqual(2);
      expect(results.map((a) => a.symbol)).toContain("PAXG");
      expect(results.map((a) => a.symbol)).toContain("XAUt");
    });

    test("free-text search for 'ondo'", async () => {
      const results = await m.search({ query: "ondo" });
      expect(results.length).toBeGreaterThanOrEqual(2);
      const ondoIds = results.map((a) => a.canonical_id); expect(ondoIds).toContain("ondo-ousg"); expect(ondoIds).toContain("ondo-usdy");
    });

    test("sorts by apy descending", async () => {
      const results = await m.search({ category: "treasury", sort_by: "apy", sort_direction: "desc" });
      expect(results[0].symbol).toBe("USDY");
      expect(results[results.length - 1].symbol).toBe("USYC");
    });

    test("limit works", async () => {
      const results = await m.search({ limit: 3 });
      expect(results).toHaveLength(3);
    });

    test("no results returns empty array", async () => {
      const results = await m.search({ category: "equity" });
      expect(results).toEqual([]);
    });
  });

  describe("getAsset()", () => {
    test("by canonical_id", async () => {
      const asset = await m.getAsset("paxos-paxg");
      expect(asset.symbol).toBe("PAXG");
    });

    test("by chain:address", async () => {
      const asset = await m.getAsset("ethereum:0x45804880de22913dafe09f4980848ece6ecbaf78");
      expect(asset.symbol).toBe("PAXG");
    });

    test("by raw address (case-insensitive)", async () => {
      const asset = await m.getAsset("0x7712C34205737192402172409A8F7CCEF8AA2AEC");
      expect(asset.symbol).toBe("BUIDL");
    });

    test("throws ASSET_NOT_FOUND", async () => {
      try {
        await m.getAsset("nonexistent");
        fail("Should have thrown");
      } catch (e) {
        expect((e as MeridianError).code).toBe("ASSET_NOT_FOUND");
      }
    });
  });

  describe("compare()", () => {
    test("compares two treasuries", async () => {
      const result = await m.compare(["ondo-ousg", "blackrock-buidl"]);
      expect(result.assets).toHaveLength(2);
      const apyH = result.highlights.find((h) => h.field === "apy");
      expect(apyH?.best_asset_id).toBe("ondo-ousg");
    });

    test("compares commodities — TVL highlight", async () => {
      const result = await m.compare(["paxos-paxg", "tether-xaut"]);
      const tvlH = result.highlights.find((h) => h.field === "tvl_usd");
      expect(tvlH?.best_asset_id).toBe("paxos-paxg");
    });
  });

  describe("overview()", () => {
    test("correct counts", async () => {
      const ov = await m.overview();
      expect(ov.total_assets).toBe(7);
      expect(ov.dex_tradeable_count).toBe(3);
      expect(ov.by_category["treasury"].count).toBe(5);
      expect(ov.by_category["commodity"].count).toBe(2);
    });

    test("total TVL sums correctly", async () => {
      const ov = await m.overview();
      expect(ov.total_tvl_usd).toBeGreaterThan(6000000000);
    });
  });

  // ═══════════════════════════════════════
  // FIX #1: CONTENT-ADDRESSED COMMITMENTS
  // ═══════════════════════════════════════

  describe("commitment()", () => {
    test("returns a merkle root", async () => {
      const c = await m.commitment();
      expect(c.merkle_root).toMatch(/^0x[0-9a-f]{64}$/);
      expect(c.entries_count).toBe(7);
      expect(c.committed_at).toBeTruthy();
    });

    test("deterministic: same assets produce same root regardless of order", () => {
      const forward = computeCommitment(assets);
      const reversed = computeCommitment([...assets].reverse());
      const shuffled = computeCommitment(
        [...assets].sort(() => Math.random() - 0.5)
      );
      expect(forward.merkle_root).toBe(reversed.merkle_root);
      expect(forward.merkle_root).toBe(shuffled.merkle_root);
    });

    test("different assets produce different roots", () => {
      const full = computeCommitment(assets);
      const partial = computeCommitment(assets.slice(0, 5));
      expect(full.merkle_root).not.toBe(partial.merkle_root);
    });

    test("single asset change produces different root", () => {
      const original = computeCommitment(assets);
      const modified = [...assets];
      modified[0] = { ...modified[0], apy: 99.99 };
      const changed = computeCommitment(modified);
      expect(original.merkle_root).not.toBe(changed.merkle_root);
    });

    test("empty registry has a defined root", () => {
      const empty = computeCommitment([]);
      expect(empty.merkle_root).toMatch(/^0x[0-9a-f]{64}$/);
      expect(empty.entries_count).toBe(0);
    });

    test("verifyCommitment returns true for matching assets", () => {
      const c = computeCommitment(assets);
      expect(verifyCommitment(assets, c.merkle_root)).toBe(true);
    });

    test("verifyCommitment returns false for tampered assets", () => {
      const c = computeCommitment(assets);
      const tampered = [...assets];
      tampered[0] = { ...tampered[0], tvl_usd: 0 };
      expect(verifyCommitment(tampered, c.merkle_root)).toBe(false);
    });

    test("computeLeafHash is deterministic per asset", () => {
      const hash1 = computeLeafHash(assets[0]);
      const hash2 = computeLeafHash(assets[0]);
      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^0x[0-9a-f]{64}$/);
    });

    test("different assets have different leaf hashes", () => {
      const h1 = computeLeafHash(assets[0]);
      const h2 = computeLeafHash(assets[1]);
      expect(h1).not.toBe(h2);
    });

    test("Meridian.verifyCommitment works end-to-end", async () => {
      const c = await m.commitment();
      const valid = await m.verifyCommitment(c.merkle_root);
      expect(valid).toBe(true);
      const invalid = await m.verifyCommitment("0x" + "00".repeat(32));
      expect(invalid).toBe(false);
    });
  });

  // ═══════════════════════════════════════
  // FIX #2: UNDERLYING ASSET IDENTITY
  // ═══════════════════════════════════════

  describe("underlying identity", () => {
    test("PAXG and XAUt both have underlying XAU", async () => {
      const paxg = await m.getAsset("paxos-paxg");
      const xaut = await m.getAsset("tether-xaut");
      expect(paxg.underlying?.identifier).toBe("XAU");
      expect(xaut.underlying?.identifier).toBe("XAU");
      expect(paxg.underlying?.type).toBe("commodity");
      expect(xaut.underlying?.type).toBe("commodity");
    });

    test("OUSG and USDY share SHV as underlying", async () => {
      const ousg = await m.getAsset("ondo-ousg");
      const usdy = await m.getAsset("ondo-usdy");
      expect(ousg.underlying?.identifier).toBe("SHV");
      expect(usdy.underlying?.identifier).toBe("SHV");
    });

    test("bIB01 tracks IB01 ETF", async () => {
      const bib01 = await m.getAsset("backed-bib01");
      expect(bib01.underlying?.identifier).toBe("IB01");
      expect(bib01.underlying?.type).toBe("fund");
    });

    test("searchByUnderlying('XAU') returns PAXG and XAUt", async () => {
      const gold = await m.searchByUnderlying("XAU");
      expect(gold).toHaveLength(2);
      expect(gold.map((a) => a.symbol).sort()).toEqual(["PAXG", "XAUt"]);
    });

    test("searchByUnderlying('SHV') returns OUSG and USDY", async () => {
      const shv = await m.searchByUnderlying("SHV");
      expect(shv).toHaveLength(2);
      expect(shv.map((a) => a.symbol).sort()).toEqual(["OUSG", "USDY"]);
    });

    test("searchByUnderlying is case-insensitive", async () => {
      const gold1 = await m.searchByUnderlying("xau");
      const gold2 = await m.searchByUnderlying("XAU");
      expect(gold1).toHaveLength(gold2.length);
    });

    test("searchByUnderlying returns empty for unknown identifier", async () => {
      const results = await m.searchByUnderlying("XAG"); // Silver — not in registry
      expect(results).toEqual([]);
    });

    test("search filter: underlying_identifier", async () => {
      const results = await m.search({ underlying_identifier: "XAU" });
      expect(results.length).toBeGreaterThanOrEqual(2);
    });

    test("search filter: underlying_type", async () => {
      const funds = await m.search({ underlying_type: "fund" });
      expect(funds).toHaveLength(5); // All 5 treasuries are funds
      const commodities = await m.search({ underlying_type: "commodity" });
      expect(commodities).toHaveLength(2);
    });

    test("overview includes by_underlying", async () => {
      const ov = await m.overview();
      expect(ov.by_underlying["XAU"]).toBeDefined();
      expect(ov.by_underlying["XAU"].count).toBe(2);
      expect(ov.by_underlying["XAU"].tokens).toContain("paxos-paxg");
      expect(ov.by_underlying["XAU"].tokens).toContain("tether-xaut");
      expect(ov.by_underlying["SHV"].count).toBe(2);
    });

    test("compare highlights same_underlying for gold tokens", async () => {
      const result = await m.compare(["paxos-paxg", "tether-xaut"]);
      const sameUnderlying = result.highlights.find((h) => h.field === "same_underlying");
      expect(sameUnderlying).toBeDefined();
      expect(sameUnderlying!.best_value).toBe("XAU");
    });
  });

  // ═══════════════════════════════════════
  // FIX #3: DATA PROVENANCE
  // ═══════════════════════════════════════

  describe("data provenance", () => {
    test("all seed assets have data_provenance", async () => {
      const all = await m.search();
      all.forEach((a) => {
        expect(a.data_provenance).not.toBeNull();
        expect(typeof a.data_provenance).toBe("object");
      });
    });

    test("PAXG has on-chain provenance for total_supply", async () => {
      const paxg = await m.getAsset("paxos-paxg");
      expect(paxg.data_provenance!["total_supply"]).toBeDefined();
      expect(paxg.data_provenance!["total_supply"].confidence).toBe("on-chain");
      expect(paxg.data_provenance!["total_supply"].block_number).toBeDefined();
    });

    test("OUSG has manual provenance for minimum_usd", async () => {
      const ousg = await m.getAsset("ondo-ousg");
      expect(ousg.data_provenance!["minimum_usd"]).toBeDefined();
      expect(ousg.data_provenance!["minimum_usd"].confidence).toBe("manual");
      expect(ousg.data_provenance!["minimum_usd"].source).toBe("contributor");
    });

    test("provenance has observed_at timestamps", async () => {
      const paxg = await m.getAsset("paxos-paxg");
      for (const [, prov] of Object.entries(paxg.data_provenance!)) {
        expect(prov.observed_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      }
    });

    test("confidenceAtLeast utility works correctly", () => {
      expect(confidenceAtLeast("on-chain", "on-chain")).toBe(true);
      expect(confidenceAtLeast("on-chain", "derived")).toBe(true);
      expect(confidenceAtLeast("on-chain", "manual")).toBe(true);
      expect(confidenceAtLeast("derived", "on-chain")).toBe(false);
      expect(confidenceAtLeast("manual", "derived")).toBe(false);
      expect(confidenceAtLeast("reported", "reported")).toBe(true);
    });

    test("search filter: min_confidence filters correctly", async () => {
      // Only assets with on-chain tradeable_on_dex data
      const onChain = await m.search({
        min_confidence: { field: "tradeable_on_dex", confidence: "on-chain" },
      });
      // All 7 seed assets have on-chain tradeable_on_dex provenance
      expect(onChain).toHaveLength(7);

      // Only assets with on-chain total_supply
      const onChainSupply = await m.search({
        min_confidence: { field: "total_supply", confidence: "on-chain" },
      });
      // Only PAXG and XAUt have on-chain total_supply provenance
      expect(onChainSupply).toHaveLength(2);
      expect(onChainSupply.map((a) => a.symbol).sort()).toEqual(["PAXG", "XAUt"]);
    });

    test("search filter: min_confidence excludes assets without provenance for that field", async () => {
      // Filter for on-chain holder_count — only OUSG, USYC, and PAXG have it
      const results = await m.search({
        min_confidence: { field: "holder_count", confidence: "on-chain" },
      });
      expect(results).toHaveLength(3);
      const symbols = results.map((a) => a.symbol).sort();
      expect(symbols).toEqual(["OUSG", "PAXG", "USYC"]);
    });

    test("freshness includes per-field breakdown", async () => {
      const report = await m.freshness("paxos-paxg");
      expect(report.assets[0].fields.length).toBeGreaterThan(0);

      const supplyField = report.assets[0].fields.find((f) => f.field === "total_supply");
      expect(supplyField).toBeDefined();
      expect(supplyField!.confidence).toBe("on-chain");
      expect(supplyField!.source).toBe("etherscan");
      expect(supplyField!.age_hours).toBeGreaterThan(0);
    });

    test("freshness per-field staleness uses confidence-based thresholds", async () => {
      const report = await m.freshness("paxos-paxg");
      // All data is from Feb 8, which is > 12 hours ago
      // "derived" fields should be stale (12h threshold)
      // "on-chain" fields should be stale (24h threshold)
      // "manual" fields might not be stale (168h threshold)
      const derivedField = report.assets[0].fields.find(
        (f) => f.confidence === "derived"
      );
      if (derivedField) {
        // Since data is from Feb 8 and we're past Feb 9, it should be stale
        expect(derivedField.age_hours).toBeGreaterThan(12);
        expect(derivedField.stale).toBe(true);
      }
    });

    test("compare highlights price_confidence", async () => {
      const result = await m.compare(["paxos-paxg", "tether-xaut"]);
      const confHighlight = result.highlights.find((h) => h.field === "price_confidence");
      expect(confHighlight).toBeDefined();
      // Both have "derived" confidence for price_usd
      expect(confHighlight!.best_value).toBe("derived");
    });
  });

  // ═══════════════════════════════════════
  // INTEGRATION: ALL 3 FIXES TOGETHER
  // ═══════════════════════════════════════

  describe("integrated scenarios", () => {
    test("agent scenario: find cheapest gold exposure with verified data", async () => {
      // An agent wants gold tokens with on-chain verified supply data
      const gold = await m.search({
        underlying_identifier: "XAU",
        tradeable_on_dex: true,
        min_confidence: { field: "total_supply", confidence: "on-chain" },
      });
      expect(gold).toHaveLength(2);

      // Compare them
      const comparison = await m.compare(
        gold.map((a) => a.canonical_id!)
      );
      const tvlH = comparison.highlights.find((h) => h.field === "tvl_usd");
      expect(tvlH?.best_asset_id).toBe("paxos-paxg");

      // Verify the data hasn't been tampered with
      const c = await m.commitment();
      expect(await m.verifyCommitment(c.merkle_root)).toBe(true);
    });

    test("agent scenario: find all SHV-tracking tokens and compare", async () => {
      const shvTokens = await m.searchByUnderlying("SHV");
      expect(shvTokens).toHaveLength(2); // OUSG and USDY
      expect(shvTokens.map((a) => a.symbol).sort()).toEqual(["OUSG", "USDY"]);

      // USDY has higher APY but is not available to US persons
      const comparison = await m.compare(shvTokens.map((a) => a.canonical_id!));
      const apyH = comparison.highlights.find((h) => h.field === "apy");
      expect(apyH?.best_asset_id).toBe("ondo-usdy");
    });

    test("commitment changes when any provenance data changes", () => {
      const c1 = computeCommitment(assets);
      const modified = [...assets];
      modified[0] = {
        ...modified[0],
        data_provenance: {
          ...modified[0].data_provenance!,
          apy: {
            source: "new-source",
            observed_at: "2026-02-09T00:00:00Z",
            confidence: "on-chain" as const,
          },
        },
      };
      const c2 = computeCommitment(modified);
      expect(c1.merkle_root).not.toBe(c2.merkle_root);
    });
  });
});
