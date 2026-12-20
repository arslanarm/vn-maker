/** Artist-facing name of an asset: no folder, no extension, readable
 * spacing ("assets/images/bg_hallway.png" → "bg hallway"). The Library, the
 * shelf and vn-core's `asset_display_name` (credits, Problems) all show this. */
export function assetDisplayName(path: string): string {
  const file = path.split("/").pop() ?? path;
  const base = file
    .replace(/\.anim\.json$/i, "")
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  return base || file;
}
