import init, { visual_elements } from "../wasm/vn_core_wasm.js";
import type { Screens } from "../gen/Screens";
import type { Theme } from "../api/types";
import type { VisualElementInfo } from "./types";

let wasmReady: Promise<unknown> | null = null;

export async function loadVisualElements(
  theme: Theme | null,
  screens: Screens | null,
): Promise<VisualElementInfo[]> {
  if (!wasmReady) wasmReady = init();
  await wasmReady;
  const text = visual_elements(JSON.stringify(theme ?? null), JSON.stringify(screens ?? null));
  const value = JSON.parse(text) as VisualElementInfo[] | { error?: string };
  if (!Array.isArray(value)) {
    throw new Error((value as { error?: string })?.error ?? "visual element registry failed");
  }
  return value;
}
