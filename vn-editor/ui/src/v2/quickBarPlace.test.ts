import { describe, expect, it } from "vitest";
import { removeThemePaths } from "../theme/themeEdit";
import type { Theme } from "../api/types";
import { DRAGGED, FREE_PLACE_PATH, quickBarPlaceOptions, quickBarPlaceShown } from "./quickBarPlace";

const options = { box_bottom: { en: "In the dialogue box", ru: "В окне диалога" }, screen_bottom: { en: "Bottom of the screen", ru: "Внизу экрана" } };

describe("quick bar 'Stands at' (QA M3)", () => {
  it("shows the stored place while the bar has no free place", () => {
    const theme = { quick_bar: { position: "screen_bottom" } };
    expect(quickBarPlaceShown(theme, "screen_bottom")).toBe("screen_bottom");
    expect(Object.keys(quickBarPlaceOptions(theme, options))).toEqual(["box_bottom", "screen_bottom"]);
    expect(quickBarPlaceShown({ quick_bar: { positioning: null } }, "box_bottom")).toBe("box_bottom");
  });

  it("shows 'Where you dragged it' once the bar is dragged, never 'In the dialogue box'", () => {
    const theme = { quick_bar: { positioning: { anchor: "top_left", x: 0.1, y: 0.4 } } };
    expect(quickBarPlaceShown(theme, "box_bottom")).toBe(DRAGGED);
    const shown = quickBarPlaceOptions(theme, options);
    expect(Object.keys(shown)).toEqual(["box_bottom", "screen_bottom", DRAGGED]);
    expect(shown[DRAGGED]).toEqual({ en: "Where you dragged it", ru: "Где перетащили" });
  });

  it("a picked place drops the free place", () => {
    const theme = { quick_bar: { position: "box_bottom", positioning: { anchor: "top_left", x: 0.1, y: 0.4 }, gap: 6 } } as unknown as Theme;
    expect(removeThemePaths(theme, [FREE_PLACE_PATH])).toEqual({ quick_bar: { position: "box_bottom", gap: 6 } });
  });
});
