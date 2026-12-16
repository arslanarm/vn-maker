import { describe, expect, it } from "vitest";
import { themeForEditing } from "../theme/defaults";
import { getLocale, setCurrentLocale } from "../i18n";
import { getValueAtPath } from "../theme/themeEdit";
import {
  canResetPopover,
  classifyPopoverField,
  isScreensPopoverPath,
  placePopoverOutside,
  popoverFields,
  resetPopoverTheme,
  sharedStyleCount,
  sharedStyleNote,
  themePopoverPaths,
} from "./popoverModel";
import type { VisualElementHit, VisualElementInfo } from "./types";

function element(id: string, popover: string[], themePaths: string[], screensPaths: string[] = []): VisualElementInfo {
  return {
    id,
    screen: id.split(".")[0],
    kind: id.split(".").slice(1).join("."),
    theme_paths: themePaths,
    screens_paths: screensPaths,
    popover,
    move_fields: [],
    resize_fields: [],
    geometry: "test",
  };
}

describe("visual popover field mapping", () => {
  it("maps only the registry popover subset and classifies widgets", () => {
    const box = element(
      "game.dialogue.box",
      [
        "dialogue.box.color",
        "dialogue.box.opacity",
        "dialogue.box.image",
        "dialogue.box.border.width",
        "dialogue.mode",
        "dialogue.box.padding",
      ],
      ["dialogue.box", "dialogue.mode"],
    );
    const theme = themeForEditing(null);
    const fields = popoverFields(box, theme, null);
    expect(fields.map((field) => field.path)).toEqual(box.popover);
    expect(fields.map((field) => field.kind)).toEqual([
      "color",
      "number",
      "image",
      "number",
      "select",
      "complex",
    ]);
    expect(fields[1].range).toEqual([0, 1, 0.01]);
    expect(fields[4].options).toEqual(["box", "adv"]);
    expect(classifyPopoverField("toasts.font", "ui", false)).toEqual({
      kind: "font",
      options: ["ui", "dialogue", "name"],
    });
    expect(classifyPopoverField("title.version_label.show", true, false).kind).toBe("boolean");
    expect(classifyPopoverField("title.buttons[0].label", null, false).kind).toBe("text");
    expect(classifyPopoverField("title.music", null, false).kind).toBe("audio");
  });

  it("maps screens popover paths to the screens slice", () => {
    const splash = element("splash.text.studio", ["splash[0].text", "splash[0].duration_ms"], ["splash.text"], ["splash[0]"]);
    expect(isScreensPopoverPath(splash, "splash[0].text")).toBe(true);
    expect(isScreensPopoverPath(splash, "splash.text.font")).toBe(false);
    expect(themePopoverPaths(splash)).toEqual([]);
    const fields = popoverFields(
      splash,
      themeForEditing(null),
      { screens_version: 1, splash: [{ id: "studio", text: "Studio", click_to_continue: true, duration_ms: 900 }] },
    );
    expect(fields.map((field) => [field.path, field.kind, field.value])).toEqual([
      ["splash[0].text", "text", "Studio"],
      ["splash[0].duration_ms", "number", 900],
    ]);
  });

  it("resets popover fields and optional sections as one theme edit", () => {
    const box = element("game.dialogue.box", ["dialogue.box.color", "dialogue.box.opacity"], ["dialogue.box"]);
    const edited = themeForEditing(null);
    edited.dialogue.box.color = "#ff00aa";
    edited.dialogue.box.opacity = 0.4;
    edited.dialogue.box.layout.width = 600;
    expect(canResetPopover(edited, box)).toBe(true);
    const reset = resetPopoverTheme(edited, box);
    expect(getValueAtPath(reset, "dialogue.box.color")).toBeUndefined();
    expect(getValueAtPath(reset, "dialogue.box.opacity")).toBeUndefined();
    expect(getValueAtPath(reset, "dialogue.box.layout.width")).toBe(600);
    expect(canResetPopover(reset, box)).toBe(false);

    const close = element("menus.chrome.close_button", ["menus.chrome.close_button.position"], ["menus.chrome.close_button"]);
    const chrome = themeForEditing(null) as Record<string, any>;
    chrome.menus ??= {};
    chrome.menus.chrome ??= {};
    chrome.menus.chrome.close_button = { position: { x: 1, y: 2 } };
    const chromeReset = resetPopoverTheme(chrome, close);
    expect((chromeReset as any).menus?.chrome?.close_button).toBeUndefined();
  });

  it("gives button background and text fields contextual labels in en and ru", () => {
    const original = getLocale();
    try {
      const button = element(
        "game.choices",
        [
          "choices.button.normal.color",
          "choices.button.text.color",
          "choices.button.normal.image",
          "choices.button.text.image",
        ],
        ["choices.button"],
      );
      setCurrentLocale("en");
      expect(popoverFields(button, themeForEditing(null), null).map((f) => f.label)).toEqual([
        "Button colour",
        "Text colour",
        "Button image",
        "Text image",
      ]);
      setCurrentLocale("ru");
      expect(popoverFields(button, themeForEditing(null), null).map((f) => f.label)).toEqual([
        "Цвет кнопки",
        "Цвет текста",
        "Изображение кнопки",
        "Изображение текста",
      ]);
    } finally {
      setCurrentLocale(original);
    }
  });

  it("computes shared style counts and messages", () => {
    const rects: VisualElementHit[] = [
      { id: "game.choices", rect: { x: 0, y: 0, w: 1, h: 1 } },
      { id: "game.choice.0", rect: { x: 0, y: 0, w: 1, h: 0.1 }, child_of: "game.choices" },
      { id: "game.choice.1", rect: { x: 0, y: 0.1, w: 1, h: 0.1 }, child_of: "game.choices" },
      { id: "title.buttons", rect: { x: 0, y: 0, w: 1, h: 1 } },
      { id: "title.button.new_game", rect: { x: 0, y: 0, w: 1, h: 0.1 }, child_of: "title.buttons" },
    ];
    expect(sharedStyleCount("game.choices", rects)).toBe(2);
    expect(sharedStyleCount("game.choice.0", rects)).toBe(2);
    expect(sharedStyleCount("title.buttons", rects)).toBe(1);
    expect(sharedStyleCount("game.dialogue.box", rects)).toBeNull();
    const original = getLocale();
    try {
      setCurrentLocale("en");
      expect(sharedStyleNote("game.choices", rects)).toBe("This style is shared by all 2 items");
      setCurrentLocale("ru");
      expect(sharedStyleNote("game.choices", rects)).toBe("Этот стиль общий для всех: 2 элемента");
      expect(sharedStyleNote("game.dialogue.box", rects)).toBeNull();
    } finally {
      setCurrentLocale(original);
    }
  });

  it("places the popover outside the preview frame", () => {
    const stage = { left: 920, top: 210, width: 318, height: 178 };
    const left = placePopoverOutside(stage, { width: 1280, height: 900 }, 330, 320, 8);
    expect(left.side).toBe("left");
    expect(left.left + left.width).toBeLessThanOrEqual(stage.left);
    expect(left.top).toBeGreaterThanOrEqual(8);
    expect(left.maxHeight).toBeGreaterThanOrEqual(160);

    const right = placePopoverOutside({ left: 20, top: 80, width: 300, height: 180 }, { width: 1200, height: 800 }, 120, 320, 8);
    expect(right.side).toBe("right");
    expect(right.left).toBeGreaterThanOrEqual(328);

    const below = placePopoverOutside({ left: 200, top: 100, width: 500, height: 180 }, { width: 800, height: 800 }, 150, 320, 8);
    expect(below.side).toBe("below");
    expect(below.top).toBeGreaterThanOrEqual(288);
    expect(below.left + below.width).toBeLessThanOrEqual(792);
  });
});
