import { TADAsset, RegistryCommitment } from "../types";

/**
 * Compute a deterministic Merkle root for a set of TAD assets.
 *
 * Properties:
 * - Deterministic: same assets → same root, regardless of input order
 * - Sorted by chain:token_address (lowercase) before hashing
 * - Uses a simple binary Merkle tree with keccak256-style hashing
 *
 * Since we can't import ethers/viem in a zero-dependency package,
 * we use a SHA-256 based hash (available in Node.js crypto).
 * In production, swap for keccak256 when posting on-chain.
 */
import * as crypto from "crypto";

function hash(data: string): string {
  return "0x" + crypto.createHash("sha256").update(data).digest("hex");
}

function hashPair(a: string, b: string): string {
  // Sort pair to ensure deterministic ordering at every tree level
  const [left, right] = a < b ? [a, b] : [b, a];
  return hash(left + right);
}

/**
 * Compute the canonical sort key for an asset.
 * Format: "{chain}:{token_address_lowercase}"
 * Assets with null token_address use canonical_id as fallback.
 */
function sortKey(asset: TADAsset): string {
  const addr = asset.token_address?.toLowerCase() ?? asset.canonical_id ?? "unknown";
  return `${asset.chain}:${addr}`;
}

/**
 * Serialize a TADAsset to a deterministic string for hashing.
 * Uses JSON.stringify with sorted keys to ensure identical
 * assets always produce identical hashes.
 */
function serializeAsset(asset: TADAsset): string {
  return JSON.stringify(asset, Object.keys(asset).sort());
}

/**
 * Build a Merkle tree from an array of leaf hashes.
 * Returns the root hash.
 */
function merkleRoot(leaves: string[]): string {
  if (leaves.length === 0) return hash("empty");
  if (leaves.length === 1) return leaves[0];

  const nextLevel: string[] = [];
  for (let i = 0; i < leaves.length; i += 2) {
    if (i + 1 < leaves.length) {
      nextLevel.push(hashPair(leaves[i], leaves[i + 1]));
    } else {
      // Odd leaf: promote to next level (duplicate it)
      nextLevel.push(hashPair(leaves[i], leaves[i]));
    }
  }
  return merkleRoot(nextLevel);
}

/**
 * Compute a RegistryCommitment for the given assets.
 * The commitment is deterministic: same assets → same root.
 */
export function computeCommitment(assets: TADAsset[]): RegistryCommitment {
  // 1. Sort assets deterministically
  const sorted = [...assets].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  // 2. Hash each asset
  const leaves = sorted.map((a) => hash(serializeAsset(a)));

  // 3. Build Merkle tree
  const root = merkleRoot(leaves);

  return {
    merkle_root: root,
    entries_count: assets.length,
    committed_at: new Date().toISOString(),
  };
}

/**
 * Verify that a set of assets produces the expected Merkle root.
 * Useful for agents to verify registry integrity.
 */
export function verifyCommitment(
  assets: TADAsset[],
  expectedRoot: string
): boolean {
  const commitment = computeCommitment(assets);
  return commitment.merkle_root === expectedRoot;
}

/**
 * Compute the leaf hash for a single asset.
 * Useful for Merkle proofs (proving an asset is in the registry
 * without downloading the full registry).
 */
export function computeLeafHash(asset: TADAsset): string {
  return hash(serializeAsset(asset));
}
