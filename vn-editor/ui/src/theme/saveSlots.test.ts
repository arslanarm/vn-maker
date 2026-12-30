import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync, visual_elements } from "../wasm/vn_core_wasm.js";
import type { Theme } from "../api/types";
import type { VisualElementInfo } from "../visual/types";
import { isGamePlacedList } from "../visual/protocol";
import type { VisualElementHit } from "../visual/types";
import { LIST_SLOT_PATHS, isSlotOwner, slotsHavePages, slotsShowList } from "./saveSlots";

initSync({ module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)) });

const themes: [string, Record<string, unknown>][] = [
  ["nothing saved", {}],
  ["list", { save_slots: { layout: "list" } }],
  ["cards", { save_slots: { layout: "grid" } }],
  ["list with pages", { save_slots: { layout: "list", pages: { enabled: true } } }],
  ["cards with pages", { save_slots: { layout: "grid", pages: { enabled: true } } }],
];

describe("the slots of the save and load screens (#d3eya88g)", () => {
  it.each(themes)("agrees with vn-core about what is a list: %s", (_, saved) => {
    const theme = { theme_version: 4, ...saved } as unknown as Theme;
    const elements = JSON.parse(visual_elements(JSON.stringify(theme), "null")) as VisualElementInfo[];
    const slots = elements.find((element) => element.id === "save.slots")!;
    const list = slotsShowList(theme);
    expect(slots.move_fields.length === 0).toBe(list);
    expect(slots.resize_fields.length === 0).toBe(list);
    expect(isGamePlacedList({ id: "save.slots" } as VisualElementHit, elements)).toBe(list);
    if (list) {
      expect(slots.popover).toEqual(LIST_SLOT_PATHS);
      expect(slotsHavePages(theme)).toBe(false);
    }
  });

  it("knows the slots from the other parts of the screen", () => {
    expect(["save.slots", "save.slot.0", "save.slot.8"].every(isSlotOwner)).toBe(true);
    expect(["save.pages", "save.thumbnail", "menus.button.0", null].some(isSlotOwner)).toBe(false);
  });
});
