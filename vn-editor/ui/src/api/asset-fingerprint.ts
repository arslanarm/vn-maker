import type { AssetEntry } from "./types";

export function assetFingerprint(asset: AssetEntry): string {
  return `${asset.path}\u0000${asset.kind}\u0000${asset.bytes}\u0000${asset.modified_ms ?? ""}`;
}

export function assetFingerprints(assets: AssetEntry[]): Map<string, string> {
  return new Map(assets.map((asset) => [asset.path, assetFingerprint(asset)]));
}

export function assetsChanged(
  previous: Map<string, string>,
  next: Map<string, string>,
): boolean {
  if (previous.size !== next.size) return true;
  for (const [path, fingerprint] of next) {
    if (previous.get(path) !== fingerprint) return true;
  }
  return false;
}
