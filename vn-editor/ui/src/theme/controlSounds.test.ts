import { describe, expect, it } from "vitest";
import { CONTROL_SOUND_PATHS, withControlSounds } from "./controlSounds";
import { CONTROL_SOUNDS, mainSettings, settingFor } from "./settingsCatalog";
import { searchSettings } from "./inspector";
import { DEFAULT_THEME, clone, type Theme } from "./defaults";
import { getValueAtPath, setValueAtPath } from "./themeEdit";

const FIFTEEN = [
  "menus.chrome.side_tab.style.sounds.hover",
  "menus.chrome.side_tab.style.sounds.click",
  "menus.chrome.close_button.style.sounds.hover",
  "menus.chrome.close_button.style.sounds.click",
  "options.tabs.style.sounds.hover",
  "options.tabs.style.sounds.click",
  "extras.tabs.style.sounds.hover",
  "extras.tabs.style.sounds.click",
  "help.tabs.style.sounds.hover",
  "help.tabs.style.sounds.click",
  "extras.jukebox.transport_style.sounds.hover",
  "extras.jukebox.transport_style.sounds.click",
  "save_slots.pages.page_arrows.sounds.hover",
  "save_slots.pages.page_arrows.sounds.click",
  "quick_bar.drawer.handle.style.sounds.click",
];

const on = (theme: Theme) => getValueAtPath(theme, CONTROL_SOUNDS) === true;

describe("control sounds", () => {
  it("are the fifteen sounds of tabs and small controls, all in use now", () => {
    expect([...CONTROL_SOUND_PATHS].sort()).toEqual([...FIFTEEN].sort());
    for (const path of FIFTEEN) {
      const setting = settingFor(path)!;
      expect(setting.inactive, path).toBeUndefined();
      expect(setting.hint.en, path).toContain("Sounds on tabs and small buttons");
      expect(setting.hint.ru, path).toContain("Звуки на вкладках и малых кнопках");
    }
    // The handle's hover sound always played; it is not one of them.
    expect(settingFor("quick_bar.drawer.handle.style.sounds.hover")!.controlSound).toBeUndefined();
  });

  it("are found by sound and звук, and the switch sits with the menu buttons", () => {
    for (const [query, ru] of [["sound", false], ["звук", true]] as const) {
      const found = searchSettings(query, ru).map((setting) => setting.path);
      for (const path of [...FIFTEEN, CONTROL_SOUNDS]) expect(found, `${query} ${path}`).toContain(path);
    }
    const toggle = settingFor(CONTROL_SOUNDS)!;
    expect(toggle.control).toBe("switch");
    expect(toggle.owner).toBe("menus.buttons");
    expect(toggle.label).toEqual({ en: "Sounds on tabs and small buttons", ru: "Звуки на вкладках и малых кнопках" });
    expect(mainSettings("menus.buttons").map((setting) => setting.path)).toContain(CONTROL_SOUNDS);
    expect(getValueAtPath(DEFAULT_THEME, CONTROL_SOUNDS)).toBe(false);
  });

  it("switch on when an edit chooses one of their sounds, and only then", () => {
    const old = clone(DEFAULT_THEME);
    for (const path of FIFTEEN) {
      expect(on(withControlSounds(old, setValueAtPath(old, path, "assets/audio/click.wav"))), path).toBe(true);
    }
    // Other edits, the same sound again, or clearing one leave it alone.
    expect(on(withControlSounds(old, setValueAtPath(old, "menus.button.sounds.click", "a.wav")))).toBe(false);
    expect(on(withControlSounds(old, setValueAtPath(old, "dialogue.text.color", "#123456")))).toBe(false);
    const holding = setValueAtPath(old, "options.tabs.style.sounds.click", "a.wav");
    expect(on(withControlSounds(holding, clone(holding)))).toBe(false);
    expect(on(withControlSounds(holding, setValueAtPath(holding, "options.tabs.style.sounds.click", null)))).toBe(false);
    // A project without a theme file yet.
    expect(on(withControlSounds(null, setValueAtPath(old, "help.tabs.style.sounds.hover", "a.wav")))).toBe(true);
    // An author who turned it off keeps it off while editing other things.
    const off = setValueAtPath(holding, CONTROL_SOUNDS, false);
    expect(on(withControlSounds(off, setValueAtPath(off, "dialogue.text.color", "#123456")))).toBe(false);
  });
});
