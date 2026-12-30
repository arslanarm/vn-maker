import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync, validate_theme, visual_elements } from "../wasm/vn_core_wasm.js";
import { DEFAULT_THEME, clone, getPath } from "../theme/defaults";
import { applyThemePatches, resizePatch } from "./gesture";
import type { VisualElementInfo } from "./types";
import { shouldShowResizeHandles, type VisualLayout } from "./geometry";

const layout: VisualLayout = {
  viewport: { w: 1280, h: 720 },
  area: { x: 0, y: 0, w: 1280, h: 720 },
  scaling: "native",
  scale_x: 1,
  scale_y: 1,
  font_scale: 1,
  base_width: 1280,
  base_height: 720,
};

describe("resize patches pass theme validation", () => {
  it("every registry element's resize fields stay in range for small and large drafts", () => {
    initSync({ module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)) });
    // Cards of saved games resize, the rows of the default list do not.
    const cards = { ...clone(DEFAULT_THEME), save_slots: { layout: "grid" } };
    const elements = JSON.parse(visual_elements(JSON.stringify(cards), "{}")) as VisualElementInfo[];
    expect(elements.find((element) => element.id === "save.slots")?.resize_fields).toHaveLength(4);
    const start = { x: 100, y: 100, w: 200, h: 100 };
    for (const element of elements) {
      if (element.resize_fields.length === 0) continue;
      for (const draft of [{ x: 100, y: 100, w: 5, h: 2 }, { x: 100, y: 100, w: 900, h: 600 }]) {
        const patches = resizePatch(element, start, draft, layout, clone(DEFAULT_THEME) as never);
        expect(patches, element.id).not.toBeNull();
        const next = applyThemePatches(clone(DEFAULT_THEME) as never, patches ?? []);
        for (const patch of patches ?? []) expect(Number.isFinite(getPath(next, patch.path)), `${element.id}:${patch.path}`).toBe(true);
        expect(validate_theme(JSON.stringify(next), []), `${element.id} ${JSON.stringify(patches)}`).toBe("[]");
      }
    }
  });

  it("small-element resize handles stay only during a resize gesture", () => {
    expect(shouldShowResizeHandles(true, false, 47, 9)).toBe(false);
    expect(shouldShowResizeHandles(true, true, 47, 9)).toBe(true);
    expect(shouldShowResizeHandles(true, false, 114, 39)).toBe(true);
    expect(shouldShowResizeHandles(false, true, 114, 39)).toBe(false);
  });
});
