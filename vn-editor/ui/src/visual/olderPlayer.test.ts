// @vitest-environment jsdom
import fs from "node:fs";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { initSync, theme_gates } from "../wasm/vn_core_wasm.js";
import { hasMessageKey, setCurrentLocale, t, type MessageKey } from "../i18n";
import { leftOutSettings } from "./OldTemplatesNote";
import { learnPlayer, sentTheme, themeForPlayer, withSentTheme } from "./olderPlayer";
import { useStage } from "./stageSession";

beforeAll(() => {
  initSync({ module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm") });
});
afterEach(() => {
  useStage.setState({ themeGatesBehind: {} });
  setCurrentLocale("en");
});

const gates = () => (JSON.parse(theme_gates()) as { gate: string }[]).map((row) => row.gate);
const theme = JSON.stringify({ theme_version: 4, save_slots: { columns: 2, empty_align: "left" }, menus: { control_sounds: false } });

describe("the theme an older player gets", () => {
  it("is the same text with current templates", () => {
    expect(themeForPlayer(theme, {}).theme).toBe(theme);
    expect(sentTheme(theme)).toBe(theme);
    const message = { type: "vn-preview-moment-still", theme: JSON.parse(theme) };
    expect(withSentTheme(message)).toBe(message);
  });

  it("goes without the fields of a missing gate, in an edit and in a card's still", async () => {
    await learnPlayer({ url: "", mock: true, theme_gates_behind: { control_sounds: 0, empty_slot_align: 0 } });
    const readable = { theme_version: 4, save_slots: { columns: 2 }, menus: {} };
    expect(JSON.parse(sentTheme(theme))).toEqual(readable);
    // Only what differs from the default is named.
    expect(themeForPlayer(theme, useStage.getState().themeGatesBehind).left_out).toEqual(["empty_slot_align"]);
    expect(withSentTheme({ seq: 1, theme: JSON.parse(theme) })).toEqual({ seq: 1, theme: readable });
    const plain = { seq: 2, scene: "s", step: "a" };
    expect(withSentTheme(plain)).toBe(plain);

    // Newer templates in the next page: nothing is left out any more.
    await learnPlayer({ url: "", mock: false, theme_gates_behind: {} });
    expect(sentTheme(theme)).toBe(theme);
  });
});

describe("the names of the settings left out", () => {
  it.each(["en", "ru"] as const)("every gate has one (%s)", (locale) => {
    setCurrentLocale(locale);
    const names = gates().map((gate) => {
      const key = `preview.oldTemplates.gate.${gate}`;
      expect(hasMessageKey(key), key).toBe(true);
      return t(key as MessageKey);
    });
    expect(new Set(names).size).toBe(names.length);
    if (locale === "ru") for (const name of names) expect(name).toMatch(/[а-я]/);
  });

  it("names three and counts the rest", () => {
    const all = gates();
    expect(leftOutSettings(all.slice(0, 1))).toBe("fonts the player can choose");
    expect(leftOutSettings(all.slice(8, 11))).toBe("button sounds, quick menu tooltips, asset credits screen");
    expect(leftOutSettings(all.slice(8, 12))).toBe("button sounds, quick menu tooltips, asset credits screen and 1 more");
    setCurrentLocale("ru");
    expect(leftOutSettings(all.slice(7, 12))).toBe("линия на титульном экране, звуки кнопок, подсказки быстрого меню и ещё 2");
    expect(leftOutSettings(all.slice(4))).toBe("оформление титров, рамка достижения, переключатели и ползунки, прокрутка титров и ещё 10");
  });
});
