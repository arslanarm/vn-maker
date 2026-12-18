import type { AssetEntry } from "../api/types";

/** One template line per file: `bg_rooftop.png — author: …, licence: …`. */
export function creditLineFor(fileName: string, locale: "en" | "ru"): string {
  return locale === "ru"
    ? `${fileName} — автор: …, лицензия: …`
    : `${fileName} — author: …, licence: …`;
}

/** File names (not paths) of the assets that need a credit line: every file in
 * `assets/` except font licence texts and the frames an animation owns. */
export function creditAssetNames(assets: AssetEntry[]): string[] {
  const names: string[] = [];
  for (const asset of assets) {
    if (asset.kind === "licence" || asset.animation_source) continue;
    const name = asset.path.split("/").pop() ?? asset.path;
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** "Fill in a list of files": add a template line for each file name not yet
 * in the text, after a blank line. Never changes or removes existing text. */
export function appendAssetCreditLines(text: string, fileNames: string[], locale: "en" | "ru"): string {
  const missing = fileNames.filter((name) => !text.includes(name));
  if (missing.length === 0) return text;
  const lines = missing.map((name) => `${creditLineFor(name, locale)}\n`).join("");
  if (text.trim() === "") return text + lines;
  const separator = text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  return text + separator + lines;
}

/** "Lines still to fill in: N": template lines where a "…" (or "...") is left. */
export function unfilledCreditLines(text: string): number {
  return text.split(/\r?\n/).filter((line) => line.includes("…") || line.includes("...")).length;
}

/** Credits text with content: only then the file is written and counts for
 * `missing_credits`. */
export function creditsHaveText(text: string | null | undefined): boolean {
  return Boolean(text && text.trim() !== "");
}
