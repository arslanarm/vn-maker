import type { AssetEntry } from "../api/types";

export type PickerKind = "image" | "audio";

export function filterAssets(
  assets: AssetEntry[],
  kind: PickerKind,
  query: string,
  folder: string,
): AssetEntry[] {
  const needle = query.trim().toLowerCase();
  return assets
    .filter((asset) => !asset.animation_source)
    .filter(
      (asset) => asset.kind === kind || (kind === "image" && asset.kind === "animation"),
    )
    .filter((asset) => !folder || asset.path.startsWith(`${folder}/`))
    .filter((asset) => !needle || asset.path.toLowerCase().includes(needle))
    .sort((a, b) => a.path.localeCompare(b.path));
}
