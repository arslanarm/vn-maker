import { describe, expect, it } from "vitest";
import { compositeFor, paddingLocked, sliderRange } from "./controls";
import { DEFAULT_THEME } from "./defaults";

describe("theme composite controls", () => {
  it("maps x/y, padding, colour+opacity and image+slice keys", () => {
    expect(compositeFor("title.button_position.x", DEFAULT_THEME)?.paths).toEqual([
      "title.button_position.x",
      "title.button_position.y",
    ]);
    expect(compositeFor("dialogue.box.padding.left", DEFAULT_THEME)?.paths).toEqual([
      "dialogue.box.padding.left",
      "dialogue.box.padding.top",
      "dialogue.box.padding.right",
      "dialogue.box.padding.bottom",
    ]);
    expect(compositeFor("dialogue.box.color", DEFAULT_THEME)?.paths).toEqual([
      "dialogue.box.color",
      "dialogue.box.opacity",
    ]);
    expect(compositeFor("menus.background_color", DEFAULT_THEME)?.paths).toEqual([
      "menus.background_color",
      "menus.background_opacity",
    ]);
    expect(compositeFor("dialogue.box.image", DEFAULT_THEME)?.paths).toContain(
      "dialogue.box.slice.left",
    );
  });

  it("only uses fractional sliders for fractional widths", () => {
    expect(sliderRange("choices.width", 0.62)).toEqual([0, 1, 0.01]);
    expect(sliderRange("dialogue.box.border.width", 2)).toBeNull();
    expect(sliderRange("title.button.normal.border.width", 1)).toBeNull();
    expect(sliderRange("dialogue.box.layout.width", 1)).toBeNull();
  });

  it("unlocks padding when the default sides differ", () => {
    expect(paddingLocked([10, 10, 10, 10])).toBe(true);
    expect(paddingLocked([24, 20, 24, 58])).toBe(false);
  });
});
