export const PREVIEW_SWAP_LIMIT_BYTES = 8 * 1024 * 1024;

/** UTF-8 byte size of the project+theme swap payload. */
export function previewSwapBytes(projectJson: string, themeJson: string): number {
  return new TextEncoder().encode(projectJson).length + new TextEncoder().encode(themeJson).length;
}

/** Whether StepPreview may hot-swap instead of rebuilding/reloading the frame. */
export interface PreviewAssetLike {
  path: string;
  modified_ms?: number | null;
  bytes?: number;
}

/** Snapshot of the asset set baked into the currently loaded preview bundle. */
export function previewAssetSignature(assets: PreviewAssetLike[]): string {
  return assets
    .map((asset) => `${asset.path}:${asset.modified_ms ?? ""}:${asset.bytes ?? ""}`)
    .sort()
    .join("\n");
}

export function canHotSwap(options: {
  supported: boolean;
  currentUrl: string;
  projectJson: string;
  themeJson: string;
  limit?: number;
  assetsUnchanged?: boolean;
}): boolean {
  if (!options.supported || !options.currentUrl) return false;
  if (options.assetsUnchanged === false) return false;
  return previewSwapBytes(options.projectJson, options.themeJson) <= (options.limit ?? PREVIEW_SWAP_LIMIT_BYTES);
}
