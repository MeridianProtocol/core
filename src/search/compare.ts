import { TADAsset, Comparison, ComparisonHighlight } from "../types";

export function compareAssets(assets: TADAsset[]): Comparison {
  const highlights: ComparisonHighlight[] = [];

  const getId = (a: TADAsset) => a.canonical_id || `${a.chain}:${a.token_address}`;

  // Highest APY
  const withApy = assets.filter((a) => a.apy !== null);
  if (withApy.length > 0) {
    const best = withApy.reduce((a, b) => ((a.apy ?? 0) > (b.apy ?? 0) ? a : b));
    highlights.push({
      field: "apy",
      best_asset_id: getId(best),
      best_value: best.apy,
      values: Object.fromEntries(assets.map((a) => [getId(a), a.apy])),
    });
  }

  // Highest TVL
  const withTvl = assets.filter((a) => a.tvl_usd !== null);
  if (withTvl.length > 0) {
    const best = withTvl.reduce((a, b) =>
      (a.tvl_usd ?? 0) > (b.tvl_usd ?? 0) ? a : b
    );
    highlights.push({
      field: "tvl_usd",
      best_asset_id: getId(best),
      best_value: best.tvl_usd,
      values: Object.fromEntries(assets.map((a) => [getId(a), a.tvl_usd])),
    });
  }

  // Lowest minimum
  const withMin = assets.filter((a) => a.minimum_usd !== null);
  if (withMin.length > 0) {
    const best = withMin.reduce((a, b) =>
      (a.minimum_usd ?? Infinity) < (b.minimum_usd ?? Infinity) ? a : b
    );
    highlights.push({
      field: "minimum_usd",
      best_asset_id: getId(best),
      best_value: best.minimum_usd,
      values: Object.fromEntries(assets.map((a) => [getId(a), a.minimum_usd])),
    });
  }

  // DEX tradeability
  const tradeable = assets.filter((a) => a.tradeable_on_dex === true);
  if (tradeable.length > 0 && tradeable.length < assets.length) {
    highlights.push({
      field: "tradeable_on_dex",
      best_asset_id: getId(tradeable[0]),
      best_value: true,
      values: Object.fromEntries(
        assets.map((a) => [getId(a), a.tradeable_on_dex])
      ),
    });
  }

  // Same underlying asset? (Fix #2)
  const withUnderlying = assets.filter((a) => a.underlying?.identifier);
  if (withUnderlying.length >= 2) {
    const identifiers = new Set(withUnderlying.map((a) => a.underlying!.identifier));
    if (identifiers.size === 1) {
      // All compared assets track the same underlying
      highlights.push({
        field: "same_underlying",
        best_asset_id: getId(withUnderlying[0]),
        best_value: withUnderlying[0].underlying!.identifier,
        values: Object.fromEntries(
          assets.map((a) => [getId(a), a.underlying?.identifier ?? null])
        ),
      });
    }
  }

  // Highest provenance confidence (Fix #3)
  const confidenceRank: Record<string, number> = {
    "on-chain": 4, "derived": 3, "reported": 2, "manual": 1,
  };
  const withProvenance = assets.filter(
    (a) => a.data_provenance && a.data_provenance["price_usd"]
  );
  if (withProvenance.length > 0 && withProvenance.length < assets.length + 1) {
    const best = withProvenance.reduce((a, b) => {
      const aConf = confidenceRank[a.data_provenance!["price_usd"]?.confidence ?? "manual"];
      const bConf = confidenceRank[b.data_provenance!["price_usd"]?.confidence ?? "manual"];
      return aConf >= bConf ? a : b;
    });
    highlights.push({
      field: "price_confidence",
      best_asset_id: getId(best),
      best_value: best.data_provenance!["price_usd"]?.confidence ?? null,
      values: Object.fromEntries(
        assets.map((a) => [
          getId(a),
          a.data_provenance?.["price_usd"]?.confidence ?? null,
        ])
      ),
    });
  }

  return {
    assets,
    highlights,
    generated_at: new Date().toISOString(),
  };
}
