import { asset_credits_page, asset_credits_screen } from "../wasm/vn_core_wasm.js";
import type { Screens } from "../gen/Screens";
import type { AssetEntry, Theme } from "../api/types";

/** The player's id of the page it appends (vn-core `ASSET_CREDITS_PAGE_ID`). */
export const ASSET_CREDITS_PAGE_ID = "asset-credits";

/** What each licence file of the project says about its font, for vn-core. */
export function licencesJson(assets: readonly AssetEntry[]): string {
  return JSON.stringify(Object.fromEntries(assets.flatMap(({ path, says }) => (says ? [[path, says]] : []))));
}

/**
 * The `asset_credits.json` text the exporter packs for the in-game asset
 * authors page (vn-core `asset_credits_screen`), or `"null"` when the theme
 * leaves it off or no file has a credit the page shows. Previews send it with
 * each `swap_project`, so the player shows the same page as the export.
 */
export function assetCreditsJson(projectJson: string, themeJson: string, assets: readonly AssetEntry[]): string {
  try {
    return asset_credits_screen(projectJson, themeJson, licencesJson(assets)) ?? "null";
  } catch {
    // No validator (a test without wasm): no page. A real player that has the
    // page then sees changed screens and asks for a reload, which is safe.
    return "null";
  }
}

/** True when the theme turns the page on but nothing would be listed. */
export function assetCreditsEmpty(projectJson: string, themeJson: string, on: boolean, assets: readonly AssetEntry[]): boolean {
  return on && assetCreditsJson(projectJson, themeJson, assets) === "null";
}

export interface AssetCreditsPage {
  id: string;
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

/**
 * `screens` as the player shows them: with the asset authors page after the
 * artist's credits pages when the theme turns it on and it has lines.
 */
export function withAssetCreditsPage(screens: Screens | null, projectJson: string, theme: Theme | null, assets: readonly AssetEntry[]): Screens | null {
  const themeJson = JSON.stringify(theme ?? null);
  const page = assetCreditsPage(assetCreditsJson(projectJson, themeJson, assets), themeJson);
  if (!page) return screens;
  const base = screens ?? ({ screens_version: 1 } as Screens);
  return { ...base, credits: [...(base.credits ?? []), { id: page.id, title: page.title, sections: page.sections ?? [] }] } as Screens;
}
