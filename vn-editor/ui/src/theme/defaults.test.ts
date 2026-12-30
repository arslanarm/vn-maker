import { describe, expect, it } from "vitest";
import fixture from "./default-theme.json";
import {
  DEFAULT_THEME,
  clone,
  deepMerge,
  defaultAt,
  getPath,
  resetLook,
  setPath,
  themeForEditing,
} from "./defaults";

describe("theme defaults/form helpers", () => {
  it("matches the vn-core Theme::default() fixture exactly", () => {
    expect(DEFAULT_THEME).toEqual(fixture);
  });

  it("merges defaults with a partial theme without mutating defaults", () => {
    const pristine = clone(DEFAULT_THEME);
    const theme = themeForEditing({
      dialogue: { box: { color: "#112233" } },
      strings: { menu: { new_game: "Start" } },
    });
    expect(theme.dialogue.box.color).toBe("#112233");
    expect(theme.dialogue.box.opacity).toBe(0.88);
    expect(theme.strings.menu.new_game).toBe("Start");
    expect(theme.strings.menu.load).toBe("Load");
    expect(DEFAULT_THEME).toEqual(pristine);
  });

  it("an empty override is the defaults (canonical no-diff round trip)", () => {
    expect(deepMerge(DEFAULT_THEME, {})).toEqual(DEFAULT_THEME);
    expect(themeForEditing(null)).toEqual(DEFAULT_THEME);
  });

  it("reads, writes and resets nested paths", () => {
    expect(getPath(DEFAULT_THEME, "dialogue.text.size")).toBe(30);
    expect(defaultAt("quick_bar.margin")).toBe(8);
    const changed = setPath(DEFAULT_THEME, "quick_bar.margin", 12);
    expect(getPath(changed, "quick_bar.margin")).toBe(12);
    expect(getPath(DEFAULT_THEME, "quick_bar.margin")).toBe(8);
    const reset = setPath(changed, "quick_bar.margin", defaultAt("quick_bar.margin"));
    expect(getPath(reset, "quick_bar.margin")).toBe(8);
  });

  it("resetting the look leaves the game's words alone", () => {
    const words = {
      strings: { menu: { new_game: "Новая игра" }, settings: { text_speed: "Скорость текста" } },
      screen: { window_title: "Маяк" },
      title: { buttons: [{ action: "load", label: "К сохранениям" }, { action: "new_game", label: "Начать" }] },
      quick_bar: { buttons: [{ action: "skip", label: "Дальше" }] },
      extras: { achievements: { locked_text: "Пока закрыто" } },
      hotspots: { progress: { format: "Найдено {done} из {total}" } },
    };
    const before = themeForEditing(words);
    const pristine = clone(before);
    const reset = resetLook(before);
    expect(reset.strings).toEqual(before.strings);
    expect(reset.screen.window_title).toBe("Маяк");
    expect(reset.extras.achievements.locked_text).toBe("Пока закрыто");
    expect(reset.hotspots.progress.format).toBe("Найдено {done} из {total}");
    // The original buttons in the original order, each with its own words.
    expect(reset.title.buttons.map((button: any) => button.action)).toEqual(DEFAULT_THEME.title.buttons.map((button: any) => button.action));
    const label = (list: any[], action: string) => list.find((button) => button.action === action).label;
    expect(label(reset.title.buttons, "new_game")).toBe("Начать");
    expect(label(reset.title.buttons, "load")).toBe("К сохранениям");
    expect(label(reset.title.buttons, "quit")).toEqual(label(DEFAULT_THEME.title.buttons, "quit"));
    expect(label(reset.quick_bar.buttons, "skip")).toBe("Дальше");
    expect(before).toEqual(pristine);
  });

  it("resetting the look leaves the screen size alone", () => {
    const reset = resetLook(themeForEditing({ screen: { base_width: 1920, base_height: 1080, letterbox_color: "#ff0000" } }));
    expect(reset.screen).toEqual({ ...DEFAULT_THEME.screen, base_width: 1920, base_height: 1080 });
  });

  it("resetting the look brings back fonts, colours, frames and pictures", () => {
    const styled = themeForEditing({
      fonts: { dialogue: { path: "assets/fonts/own.ttf" } },
      dialogue: { box: { color: "#112233", image: "assets/ui/box.png", border: { color: "#ffffff", width: 4 } } },
      title: { background: "assets/ui/title.png", title_text: { size: 99 } },
      choices: { button: { normal: { image: "assets/ui/button.png" } } },
    });
    expect(styled).not.toEqual(DEFAULT_THEME);
    expect(resetLook(styled)).toEqual(DEFAULT_THEME);
  });
});
