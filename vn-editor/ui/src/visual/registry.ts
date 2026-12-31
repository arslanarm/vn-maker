import init, { visual_elements } from "../wasm/vn_core_wasm.js";
import type { Screens } from "../gen/Screens";
import type { Theme } from "../api/types";
import type { VisualElementInfo } from "./types";
import { useEditor } from "../store";
import { withAssetCreditsPage } from "../project/assetCreditsScreen";

let wasmReady: Promise<unknown> | null = null;

/**
 * The elements the player can name. With `projectJson`, the asset authors page
 * the player appends to the credits is one of them (a click edits its title).
 */
export async function loadVisualElements(
  theme: Theme | null,
  screens: Screens | null,
  projectJson?: string,
): Promise<VisualElementInfo[]> {
  if (!wasmReady) wasmReady = init();
  await wasmReady;
  const shown = projectJson ? withAssetCreditsPage(screens, projectJson, theme, useEditor.getState().snapshot?.assets ?? []) : screens;
  const text = visual_elements(JSON.stringify(theme ?? null), JSON.stringify(shown ?? null));
  const value = JSON.parse(text) as VisualElementInfo[] | { error?: string };
  if (!Array.isArray(value)) {
    throw new Error((value as { error?: string })?.error ?? "visual element registry failed");
  }
  return value;
}
