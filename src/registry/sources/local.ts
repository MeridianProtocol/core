import { RegistrySource, TADAsset } from "../../types";
import * as fs from "fs";
import * as path from "path";

/**
 * LocalSource loads TAD YAML files from a local filesystem path.
 * Used for development, testing, and self-hosted registries.
 *
 * Expects: {basePath}/assets/{chain}/*.yaml
 * Falls back to flat: {basePath}/*.yaml
 *
 * Note: Uses a simple YAML parser (no dependency) that handles
 * the subset of YAML used by TAD files. For production, swap
 * in js-yaml.
 */
export class LocalSource implements RegistrySource {
  name = "local";
  priority = 4;
  private basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  async load(): Promise<TADAsset[]> {
    const assets: TADAsset[] = [];
    const assetsDir = path.join(this.basePath, "assets");

    let chainDirs: string[];
    if (fs.existsSync(assetsDir)) {
      chainDirs = fs.readdirSync(assetsDir).filter((d) => {
        const full = path.join(assetsDir, d);
        return fs.statSync(full).isDirectory();
      });
    } else {
      return [];
    }

    for (const chain of chainDirs) {
      const chainPath = path.join(assetsDir, chain);
      const files = fs.readdirSync(chainPath).filter((f) => f.endsWith(".yaml"));
      for (const file of files) {
        const content = fs.readFileSync(path.join(chainPath, file), "utf-8");
        const parsed = parseSimpleYaml(content);
        if (parsed && parsed.token_address && parsed.chain && parsed.category) {
          assets.push(parsed as TADAsset);
        }
      }
    }

    return assets;
  }

  async healthCheck(): Promise<boolean> {
    return fs.existsSync(path.join(this.basePath, "assets"));
  }
}

/**
 * Minimal YAML parser for TAD files. Handles flat key-value pairs,
 * simple nested objects (one level), arrays of strings, and null values.
 * NOT a full YAML parser. Replace with js-yaml for production.
 */
function parseSimpleYaml(content: string): Record<string, any> {
  const result: Record<string, any> = {};
  const lines = content.split("\n");
  let currentKey: string | null = null;
  let currentObj: Record<string, any> | null = null;
  let currentArray: unknown[] | null = null;
  let arrayKey: string | null = null;

  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");

    // Skip empty lines and comments
    if (line.trim() === "" || line.trim().startsWith("#")) {
      // If we were in a nested object, close it on blank line
      if (currentKey && currentObj && line.trim() === "") {
        result[currentKey] = currentObj;
        currentKey = null;
        currentObj = null;
      }
      if (arrayKey && currentArray && line.trim() === "") {
        result[arrayKey] = currentArray;
        arrayKey = null;
        currentArray = null;
      }
      continue;
    }

    // Array item: "  - value" or "  - chain: ..."
    if (line.match(/^\s+-\s+/)) {
      const val = line.replace(/^\s+-\s+/, "").trim();
      if (arrayKey && currentArray !== null) {
        // Check if it's an object item like "chain: ethereum"
        if (val.includes(":")) {
          const obj: Record<string, any> = {};
          // Parse the first field from this line
          const [k, ...rest] = val.split(":");
          obj[k.trim()] = parseYamlValue(rest.join(":").trim());
          ( currentArray as any[]).push(obj);
        } else {
          (currentArray as any[]).push(parseYamlValue(val));
        }
      }
      continue;
    }

    // Nested key (2-space indent): "  key: value"
    if (line.match(/^\s{2}\w/) && !line.match(/^\s{2}-/)) {
      const trimmed = line.trim();
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx > 0) {
        const k = trimmed.slice(0, colonIdx).trim();
        const v = trimmed.slice(colonIdx + 1).trim();
        if (currentKey && currentObj !== null) {
          currentObj[k] = parseYamlValue(v);
        }
      }
      continue;
    }

    // Top-level key: "key: value" or "key:" (start of nested/array)
    if (line.match(/^[a-z_]/)) {
      // Close any open nested object or array
      if (currentKey && currentObj) {
        result[currentKey] = currentObj;
        currentKey = null;
        currentObj = null;
      }
      if (arrayKey && currentArray) {
        result[arrayKey] = currentArray;
        arrayKey = null;
        currentArray = null;
      }

      const colonIdx = line.indexOf(":");
      if (colonIdx > 0) {
        const key = line.slice(0, colonIdx).trim();
        const value = line.slice(colonIdx + 1).trim();

        if (value === "" || value === "|") {
          // Could be start of nested object or array — peek at next lines
          // For now, start a nested object
          currentKey = key;
          currentObj = {};
        } else {
          result[key] = parseYamlValue(value);
        }
      }
    }
  }

  // Close any remaining open structures
  if (currentKey && currentObj) {
    result[currentKey] = currentObj;
  }
  if (arrayKey && currentArray) {
    result[arrayKey] = currentArray;
  }

  // Post-process: detect arrays that should be arrays
  // tags and related_chains can start with []
  if (typeof result.tags === "string" && result.tags === "[]") {
    result.tags = [];
  }
  if (typeof result.related_chains === "string" && result.related_chains === "[]") {
    result.related_chains = [];
  }
  if (!result.tags) result.tags = [];
  if (!result.related_chains) result.related_chains = [];
  if (!result.alerts) result.alerts = null;

  return result;
}

function parseYamlValue(v: string): any {
  if (v === "null" || v === "~" || v === "") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  if (v === "[]") return [];

  // Remove quotes
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }

  // Remove inline comments
  const commentIdx = v.indexOf("  #");
  const cleaned = commentIdx > 0 ? v.slice(0, commentIdx).trim() : v;

  // Try number
  const num = Number(cleaned);
  if (!isNaN(num) && cleaned !== "") return num;

  // Strip quotes again after comment removal
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    return cleaned.slice(1, -1);
  }

  return cleaned;
}
