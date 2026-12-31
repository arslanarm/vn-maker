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

/** Files as the picker lists them: without the ending, unless two of them
 * would then be called the same. */
export function pickerNames(paths: string[]): Map<string, string> {
  const file = (path: string) => path.split("/").pop() ?? path;
  const bare = (path: string) => file(path).replace(/\.anim\.json$/i, "").replace(/(.)\.[^.]+$/, "$1");
  const count = new Map<string, number>();
  for (const path of paths) count.set(bare(path), (count.get(bare(path)) ?? 0) + 1);
  return new Map(paths.map((path) => [path, count.get(bare(path)) === 1 ? bare(path) : file(path)]));
}
