import { asset_credits_page, asset_credits_screen } from "../wasm/vn_core_wasm.js";

/**
 * The `asset_credits.json` text the exporter packs for the in-game asset
 * authors page (vn-core `asset_credits_screen`), or `"null"` when the theme
 * leaves it off or no file has a credit the page shows. Previews send it with
 * each `swap_project`, so the player shows the same page as the export.
 */
export function assetCreditsJson(projectJson: string, themeJson: string): string {
  try {
    return asset_credits_screen(projectJson, themeJson) ?? "null";
  } catch {
    // No validator (a test without wasm): no page. A real player that has the
    // page then sees changed screens and asks for a reload, which is safe.
    return "null";
  }
}

/** True when the theme turns the page on but nothing would be listed. */
export function assetCreditsEmpty(projectJson: string, themeJson: string, on: boolean): boolean {
  return on && assetCreditsJson(projectJson, themeJson) === "null";
}

export interface AssetCreditsPage {
  title: string;
  sections?: { heading: string; body: string }[];
}

/** The page the player appends for an `asset_credits.json` text (browser mock player). */
export function assetCreditsPage(assetCreditsText: string, themeJson: string): AssetCreditsPage | null {
  try {
    const page = asset_credits_page(assetCreditsText, themeJson);
    return page ? (JSON.parse(page) as AssetCreditsPage) : null;
  } catch {
    return null;
  }
}
