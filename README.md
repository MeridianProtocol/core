# @meridian-rwa/core

The semantic layer for agent-native RWA interaction.

## Quick Start

```typescript
import { Meridian } from '@meridian-rwa/core';

const meridian = new Meridian();

// Search for DEX-tradeable commodities
const results = await meridian.search({
  category: 'commodity',
  tradeable_on_dex: true,
});
// → [PAXG, XAUt]

// Get a specific asset
const paxg = await meridian.getAsset('paxos-paxg');

// Compare assets side-by-side
const comparison = await meridian.compare(['ondo-ousg', 'blackrock-buidl']);
// → { highlights: [{ field: 'apy', best: 'ondo-ousg', ... }] }

// Market overview
const overview = await meridian.overview();
// → { total_assets: 20, dex_tradeable_count: 5, total_tvl_usd: ... }
```

## API

| Method | Returns | Description |
|--------|---------|-------------|
| `search(filters?)` | `TADAsset[]` | Filter by category, chain, yield, tradeability, etc. |
| `getAsset(id)` | `TADAsset` | Lookup by canonical_id, chain:address, or raw address |
| `getCanonical(id)` | `TADAsset[]` | All chain representations of one asset |
| `compare(ids[])` | `Comparison` | Side-by-side with automatic highlights |
| `overview()` | `MarketOverview` | Aggregate stats across the registry |
| `freshness(id?)` | `FreshnessReport` | Staleness info for one or all assets |

No API key needed. No network needed (bundled registry snapshot).

## Configuration

```typescript
const meridian = new Meridian({
  registrySources: ['local'],           // use local YAML files
  localRegistryPath: './my-registry',   // path to registry directory
  maxStalenessHours: 24,                // freshness threshold
});
```

## Testing

```bash
npm install
npm test
```

## File Structure

```
src/
├── index.ts                 ← Meridian class (public API)
├── types.ts                 ← All TypeScript interfaces
├── registry/
│   ├── loader.ts            ← Multi-source orchestrator with fallback
│   └── sources/
│       ├── bundled.ts       ← JSON snapshot (offline, always works)
│       └── local.ts         ← YAML files from filesystem
└── search/
    ├── filter.ts            ← Structured filter engine
    └── compare.ts           ← Side-by-side comparison
```

## License

MIT
