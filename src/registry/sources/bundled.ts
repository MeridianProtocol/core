import { RegistrySource, TADAsset } from "../../types";

/**
 * BundledSource loads assets from a JSON file bundled into the npm package.
 * This is the fallback that always works — no network needed.
 * The snapshot is rebuilt on every npm publish via CI.
 */
export class BundledSource implements RegistrySource {
  name = "bundled";
  priority = 2;
  private assets: TADAsset[];

  constructor(assets: TADAsset[]) {
    this.assets = assets;
  }

  async load(): Promise<TADAsset[]> {
    return this.assets;
  }

  async healthCheck(): Promise<boolean> {
    return this.assets.length > 0;
  }
}
