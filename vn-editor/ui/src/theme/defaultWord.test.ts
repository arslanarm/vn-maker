import { describe, expect, it } from "vitest";
import { defaultAt } from "./defaults";
import { defaultWordFor } from "./defaultWord";

describe("defaultWordFor (#fqrtuzj5)", () => {
  const theme = {
    title: { buttons: [{ action: "new_game" }, { action: "continue", label: "Go on" }] },
    quick_bar: { buttons: [{ action: "auto" }, { action: "save" }] },
    strings: { menu: { new_game: "Начать", continue: "Продолжить" }, quick: { auto: "Авто", save: "Сохр." } },
  };

  it("gives a title button the menu word of its action", () => {
    expect(defaultWordFor(theme, "title.buttons[0].label")).toBe("Начать");
    // The default word, even when the button has its own label.
    expect(defaultWordFor(theme, "title.buttons[1].label")).toBe("Продолжить");
  });

  it("gives a quick-menu button the quick word of its action", () => {
    expect(defaultWordFor(theme, "quick_bar.buttons[0].label")).toBe("Авто");
    expect(defaultWordFor(theme, "quick_bar.buttons[1].label")).toBe("Сохр.");
  });

  it("falls back to the built-in words and buttons", () => {
    const bare = {};
    const first = defaultAt("quick_bar.buttons")[0].action;
    expect(defaultWordFor(bare, "quick_bar.buttons[0].label")).toBe(defaultAt(`strings.quick.${first}`));
    expect(defaultWordFor({ title: { buttons: [{ action: "quit" }] } }, "title.buttons[0].label")).toBe(defaultAt("strings.menu.quit"));
    expect(defaultWordFor(bare, "strings.menu.back")).toBe(defaultAt("strings.menu.back"));
  });

  it("gives a built-in settings tab key its word", () => {
    const tabs = { options: { tabs: { items: [{ id: "a", label_key: "options.tab.text" }] } }, strings: { settings: { options_text: "Текст" } } };
    expect(defaultWordFor(tabs, "options.tabs.items[0].label_key")).toBe("Текст");
  });

  it("is null for other fields and unknown buttons", () => {
    expect(defaultWordFor(theme, "title.buttons[9].label")).toBeNull();
    expect(defaultWordFor(theme, "dialogue.box.color")).toBeNull();
    expect(defaultWordFor(theme, null)).toBeNull();
  });
});
