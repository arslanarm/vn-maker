import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { initSync, visual_elements as wasmVisualElements } from "../wasm/vn_core_wasm.js";
import { getLocale, setCurrentLocale, t } from "../i18n";
import { visualElementLabel } from "./elementLabel";
import type { VisualElementInfo } from "./types";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});

const originalLocale = getLocale();
afterEach(() => setCurrentLocale(originalLocale));

function synthetic(id: string): VisualElementInfo {
  const [screen, ...rest] = id.split(".");
  return {
    id,
    screen,
    kind: rest.join("."),
    theme_paths: [],
    screens_paths: [],
    popover: [],
    move_fields: [],
    resize_fields: [],
    geometry: "test",
  };
}

const SYNTHETIC = [
  "game.quick.button.back",
  "game.choice.0",
  "game.caption.default",
  "game.insert.default",
  "game.hotspots.shape.roof",
  "title.button.new_game",
  "menus.button.0",
  "menus.chrome.watermark",
  "menus.chrome.side_tab",
  "menus.chrome.decoration.0",
  "options.group.display",
  "options.widget.text.speed",
  "save.slot.0",
  "save.thumbnail",
  "save.pages",
  "help.heading",
  "help.section.keys",
  "help.back",
  "extras.divider",
  "extras.jukebox.track.song",
  "extras.achievement.rooftop_talk",
  "extras.credits.main",
  "extras.back",
  "splash.text.studio",
];

describe("visual element labels", () => {
  it("gives every registry element a translated name without the Element fallback", () => {
    const theme = fs.readFileSync(new URL("../../../../examples/demo/theme.json", import.meta.url), "utf8");
    const screens = fs.readFileSync(new URL("../../../../examples/demo/screens.json", import.meta.url), "utf8");
    const lists = [
      JSON.parse(wasmVisualElements("null", "null")) as VisualElementInfo[],
      JSON.parse(wasmVisualElements(theme, screens)) as VisualElementInfo[],
      SYNTHETIC.map(synthetic),
    ];
    const elements = new Map<string, VisualElementInfo>();
    for (const list of lists) for (const element of list) elements.set(element.id, element);
    for (const locale of ["en", "ru"] as const) {
      setCurrentLocale(locale);
      const generic = t("visual.name.element");
      for (const element of elements.values()) {
        const label = visualElementLabel(element);
        expect(label, `${locale} ${element.id}`).not.toBe(generic);
        expect(label.length, `${locale} ${element.id}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("the side quick menu's name (#fqrtuzj5)", () => {
  it("matches the «Боковое меню» mode", () => {
    setCurrentLocale("en");
    expect(visualElementLabel(synthetic("game.quick.drawer"))).toBe("Quick menu (side)");
    setCurrentLocale("ru");
    expect(visualElementLabel(synthetic("game.quick.drawer"))).toBe("Быстрое меню (боковое)");
  });
});
