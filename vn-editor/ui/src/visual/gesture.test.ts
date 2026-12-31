import { describe, expect, it } from "vitest";
import { applyThemePatches, movePatch, nudgePatch, placeRectOf, positionIsDefault, resetMovePatches, resizePatch, roomLayout } from "./gesture";
import type { VisualElement } from "../gen/VisualElement";
import type { VisualElementInfo } from "./gesture";
import { placeByPositioning, type Positioning, type VisualLayout } from "./geometry";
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
    // Beside the line they answer, the place is counted in the free room: the
    // middle of it is 50 %, and a drop on the box is brought back into it.
    const beside = roomLayout(layout, { x: 0, y: 24, w: 1280, h: 460 });
    expect(movePatch(choices, { x: 240, y: 154, w: 800, h: 200 }, beside)).toEqual([
      { path: "choices.position.x", value: 0.5 },
      { path: "choices.position.y", value: 0.5 },
    ]);
    expect(movePatch(choices, { x: 240, y: 500, w: 800, h: 200 }, beside)![1].value).toBe(0.783);
    expect(roomLayout(layout, null)).toBe(layout);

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

describe("positionIsDefault: «Сбросить позицию» only when there is something to reset (#6ht9abd8)", () => {
  const title = element("title.title", ["title.title_positioning"]);
  const box = element("game.dialogue.box", ["dialogue.box.positioning", "dialogue.box.layout.anchor"]);
  const slots = element("save.slots", ["save_slots.grid_positioning"]);

  it("is true at Auto/Auto: no field, or the starter theme as it is", () => {
    for (const el of [title, box, slots]) {
      expect(positionIsDefault(el, {})).toBe(true);
      expect(positionIsDefault(el, clone(DEFAULT_THEME))).toBe(true);
      expect(positionIsDefault(el, null)).toBe(true);
    }
  });

  it("is false once the element was moved, and true again after Reset", () => {
    for (const el of [title, box, slots]) {
      const moved = movePatch(el, { x: 100, y: 120, w: 300, h: 80 }, layout)!;
      const theme = applyThemePatches(clone(DEFAULT_THEME), moved);
      expect(positionIsDefault(el, theme)).toBe(false);
      const reset = applyThemePatches(theme, resetMovePatches(el, theme));
      expect(positionIsDefault(el, reset)).toBe(true);
    }
  });

  it("a value equal to the default counts as default; another one does not", () => {
    const same = applyThemePatches(clone(DEFAULT_THEME), [{ path: "dialogue.box.layout.anchor", value: getPath(DEFAULT_THEME, "dialogue.box.layout.anchor") }]);
    expect(positionIsDefault(box, same)).toBe(true);
    const other = getPath(DEFAULT_THEME, "dialogue.box.layout.anchor") === "top" ? "bottom" : "top";
    const changed = applyThemePatches(clone(DEFAULT_THEME), [{ path: "dialogue.box.layout.anchor", value: other }]);
    expect(positionIsDefault(box, changed)).toBe(false);
  });

  it("an element that cannot move has nothing to reset", () => {
    expect(positionIsDefault(element("title.background", []), {})).toBe(true);
  });
});

describe("placeRectOf: a text framed by its glyphs is placed by its layout box (#6ht9abd8)", () => {
  // «Крыша» at 72 px: the layout box ends at the baseline, the frame reaches the descenders.
  const place = { x: 500, y: 116, w: 280, h: 72 };
  const frame = { x: 500, y: 130, w: 290, h: 76 };
  const title = element("title.title", ["title.title_positioning"]);

  it("moves the box by as much as the frame and keeps the box's size", () => {
    expect(placeRectOf({ ...frame, x: frame.x + 40, y: frame.y - 25 }, frame, place)).toEqual({ x: 540, y: 91, w: 280, h: 72 });
    expect(placeRectOf(frame, frame, null)).toEqual(frame);
  });

  it("a drag writes the place the box lands on, so the drawn text does not jump", () => {
    for (const [dx, dy] of [[0, 0], [40, -25], [-300, 200], [600, 500]]) {
      const moved = { ...frame, x: frame.x + dx, y: frame.y + dy };
      const patch = movePatch(title, placeRectOf(moved, frame, place), layout)!;
      const positioning = patch[0].value as Positioning;
      const landed = placeByPositioning(layout, positioning, place.w, place.h);
      // The box lands under the dragged frame (kept on the screen, like the player).
      const x = Math.min(Math.max(place.x + dx, 0), layout.area.w - place.w);
      const y = Math.min(Math.max(place.y + dy, 0), layout.area.h - place.h);
      expect(landed.x).toBeCloseTo(x, 2);
      expect(landed.y).toBeCloseTo(y, 2);
    }
  });
});
