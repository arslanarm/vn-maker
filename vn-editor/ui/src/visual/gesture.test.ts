import { describe, expect, it } from "vitest";
import { applyThemePatches, movePatch, nudgePatch, resizePatch } from "./gesture";
import type { VisualElement } from "../gen/VisualElement";
import type { VisualElementInfo } from "./gesture";
import type { VisualLayout } from "./geometry";
import { DEFAULT_THEME, clone, getPath } from "../theme/defaults";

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

function element(id: string, move: string[], resize: string[] = []): VisualElementInfo {
  return {
    id,
    screen: id.split(".")[0],
    kind: id.split(".").slice(1).join("."),
    theme_paths: [],
    screens_paths: [],
    popover: [],
    move_fields: move.map((path) => ({ path })),
    resize_fields: resize.map((path) => ({ path })),
    geometry: "",
  };
}

describe("gesture → theme patches", () => {
  it("moves dialogue box, choices, title buttons and decorations via their registry fields", () => {
    const box = element("game.dialogue.box", ["dialogue.box.positioning", "dialogue.box.layout.anchor"], ["dialogue.box.layout.width"]);
    expect(movePatch(box, { x: 0, y: 530, w: 1280, h: 250 }, layout)).toEqual([
      { path: "dialogue.box.positioning", value: { anchor: "bottom_center", offset: { x: 0, y: 0 } } },
    ]);
    const moved = movePatch(box, { x: 0, y: 410, w: 1280, h: 250 }, layout);
    expect(moved?.[0].value).toEqual({ anchor: "center", offset: { x: 0, y: 175 } });

    const choices = element("game.choices", ["choices.position.x", "choices.position.y"], ["choices.width", "choices.height"]);
    expect(movePatch(choices, { x: 250, y: 150, w: 100, h: 50 }, layout)).toEqual([
      { path: "choices.position.x", value: 0.234 },
      { path: "choices.position.y", value: 0.243 },
    ]);

    const title = element("title.buttons", ["title.button_position.x", "title.button_position.y"], ["title.button_width"]);
    expect(movePatch(title, { x: 0, y: 0, w: 100, h: 50 }, layout)).toEqual([
      { path: "title.button_position.x", value: 0.039 },
      { path: "title.button_position.y", value: 0.035 },
    ]);

    const decoration = element("title.decoration.0", ["title.decorations[0].anchor", "title.decorations[0].position.x", "title.decorations[0].position.y"]);
    expect(movePatch(decoration, { x: 20, y: 30, w: 100, h: 50 }, layout)).toEqual([
      { path: "title.decorations[0].anchor", value: "top_left" },
      { path: "title.decorations[0].position.x", value: 0.016 },
      { path: "title.decorations[0].position.y", value: 0.042 },
    ]);
    // A centre-anchored decoration keeps its centre at the dragged centre.
    const centered = movePatch(decoration, { x: 560, y: 320, w: 100, h: 60 }, layout);
    expect(centered).toEqual([
      { path: "title.decorations[0].anchor", value: "center" },
      { path: "title.decorations[0].position.x", value: 0.477 },
      { path: "title.decorations[0].position.y", value: 0.486 },
    ]);
  });

  it("moves and nudges title logo/text/subtitle and save grid via *_positioning fields", () => {
    for (const path of [
      "title.logo_positioning",
      "title.title_positioning",
      "title.subtitle_positioning",
      "save_slots.grid_positioning",
    ]) {
      const item = element("title.logo", [path]);
      const moved = movePatch(item, { x: 300, y: 120, w: 200, h: 100 }, layout);
      expect(moved?.[0].path).toBe(path);
      expect(moved?.[0].value).toMatchObject({ anchor: expect.any(String), offset: { x: expect.any(Number), y: expect.any(Number) } });
      const nudged = nudgePatch(item, { x: 0, y: 0, w: 100, h: 40 }, "ArrowRight", false, layout, DEFAULT_THEME);
      expect(nudged?.[0].path).toBe(path);
    }
  });

  it("does nothing for elements without move fields", () => {
    expect(movePatch(element("game.dialogue.text", []), { x: 0, y: 0, w: 10, h: 10 }, layout)).toBeNull();
    expect(resizePatch(element("game.dialogue.text", []), { x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 20, h: 10 }, layout, DEFAULT_THEME)).toBeNull();
  });

  it("resizes via registry fields and applies patches immutably", () => {
    const box = element("game.dialogue.box", ["dialogue.box.positioning"], ["dialogue.box.layout.width", "dialogue.box.layout.height"]);
    const patches = resizePatch(
      box,
      { x: 0, y: 470, w: 1280, h: 250 },
      { x: 0, y: 470, w: 900, h: 300 },
      layout,
      DEFAULT_THEME,
    );
    expect(patches).toEqual([
      { path: "dialogue.box.layout.width", value: 900 },
      { path: "dialogue.box.layout.height", value: 300 },
    ]);
    const theme = applyThemePatches(DEFAULT_THEME, patches!);
    expect(getPath(theme, "dialogue.box.layout.width")).toBe(900);
    expect(getPath(DEFAULT_THEME, "dialogue.box.layout.width")).not.toBe(900);
    expect(getPath(theme, "dialogue.box.layout.height")).toBe(300);

    const toast = element("game.toast", ["toasts.positioning"], ["toasts.padding", "toasts.size", "toasts.icon_size"]);
    const toastPatches = resizePatch(
      toast,
      { x: 0, y: 0, w: 100, h: 40 },
      { x: 0, y: 0, w: 150, h: 60 },
      layout,
      DEFAULT_THEME,
    );
    expect(toastPatches?.map((patch) => patch.path)).toEqual(["toasts.padding", "toasts.size", "toasts.icon_size"]);
  });

  it("nudges positioning and fraction positions by 1/10 theme units", () => {
    const box = element("game.dialogue.box", ["dialogue.box.positioning"]);
    const theme = applyThemePatches(DEFAULT_THEME, [
      { path: "dialogue.box.positioning", value: { anchor: "center", offset: { x: 0, y: 0 } } },
    ]);
    const nudged = nudgePatch(box, { x: 590, y: 360, w: 100, h: 50 }, "ArrowRight", true, layout, theme);
    expect(nudged?.[0]).toEqual({
      path: "dialogue.box.positioning",
      value: { anchor: "center", offset: { x: 10, y: 0 } },
    });
    const choices = element("game.choices", ["choices.position.x", "choices.position.y"]);
    expect(nudgePatch(choices, { x: 0, y: 0, w: 10, h: 10 }, "ArrowDown", false, layout, DEFAULT_THEME)).toEqual([
      { path: "choices.position.x", value: 0.5 },
      { path: "choices.position.y", value: 0.501389 },
    ]);
    expect(nudgePatch(box, { x: 0, y: 0, w: 10, h: 10 }, "KeyA", false, layout, theme)).toBeNull();
    const decoration = element("title.decoration.0", ["title.decorations[0].anchor", "title.decorations[0].position.x", "title.decorations[0].position.y"]);
    const nudgeTheme = applyThemePatches(DEFAULT_THEME, [
      { path: "title.decorations[0].anchor", value: "center" },
      { path: "title.decorations[0].position.x", value: 0.5 },
      { path: "title.decorations[0].position.y", value: 0.5 },
    ]);
    const nudgedDecoration = nudgePatch(decoration, { x: 590, y: 360, w: 100, h: 50 }, "ArrowRight", false, layout, nudgeTheme);
    expect(nudgedDecoration).toEqual([
      { path: "title.decorations[0].position.x", value: 0.500781 },
      { path: "title.decorations[0].position.y", value: 0.5 },
    ]);
  });
});
