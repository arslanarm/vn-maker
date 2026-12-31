import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync, settings_field_schema } from "../wasm/vn_core_wasm.js";
import { themeForEditing } from "./defaults";
import { emptyScreens } from "../project/screens";
import { SETTINGS, settingFor } from "./settingsCatalog";
import {
  allSettingsForFocus,
  allSettingsForOwner,
  foldInactiveSettingRows,
  inspectorFocusKey,
  inspectorOwnerLabel,
  inspectorRows,
  settingShownOrFocused,
  inspectorSettings,
  materializePath,
  numberedPart,
  settingOwnerText,
  searchSettings,
  settingChanged,
  settingShown,
  anchorVariantsForSetting,
  schemaAnchorVariantsForPath,
  padAnchorFromStored,
  storedAnchorFromPad,
  shownSettingValue,
  storedSettingValue,
  focusPathIsCurrent,
  updateSettingDocument,
} from "./inspector";
import type { Theme } from "../api/types";
import { setCurrentLocale } from "../i18n";

initSync({ module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)) });

describe("credits that scroll by themselves", () => {
  it("shows the speed only while the switch is on", () => {
    const toggle = settingFor("extras.credits.auto_scroll")!;
    const speed = settingFor("extras.credits.scroll_speed")!;
    const theme = structuredClone(themeForEditing(null)) as any;
    expect(theme.extras.credits.auto_scroll).toBe(false);
    expect(settingShown(toggle, theme)).toBe(true);
    expect(settingShown(speed, theme)).toBe(false);
    theme.extras.credits.auto_scroll = true;
    expect(settingShown(speed, theme)).toBe(true);
    expect(settingShown(speed, {})).toBe(false);
  });

  it("the title's subtitle, empty in a new project, is found by subtitle and подпись (#ns9fqdp9)", () => {
    for (const [query, ru] of [["subtitle", false], ["подпись", true]] as const) {
      expect(searchSettings(query, ru).map((item) => item.path), query).toContain("strings.title.subtitle");
    }
  });

  it("is found by scroll and прокрут, and stands among the main settings", () => {
    for (const [query, ru] of [["scroll", false], ["прокрут", true]] as const) {
      const paths = searchSettings(query, ru).map((item) => item.path);
      expect(paths, query).toContain("extras.credits.auto_scroll");
      expect(paths, query).toContain("extras.credits.scroll_speed");
    }
    const rows = inspectorRows("extras.credits.main").map((row) => row.key);
    expect(rows.indexOf("extras.credits.scroll_speed")).toBe(rows.indexOf("extras.credits.auto_scroll") + 1);
    expect(rows).toContain("credits[].sections[].body");
  });

  it("is found by speed and скорость even while the switch is off", () => {
    for (const [query, ru] of [["speed", false], ["скорость", true]] as const) {
      const paths = searchSettings(query, ru).map((item) => item.path);
      expect(paths, query).toContain("extras.credits.auto_scroll");
    }
  });

  it("shows the speed when a problem points at it, even with the switch off", () => {
    const speed = settingFor("extras.credits.scroll_speed")!;
    const theme = structuredClone(themeForEditing(null)) as any;
    expect(theme.extras.credits.auto_scroll).toBe(false);
    expect(settingShownOrFocused(speed, theme, "extras.credits.scroll_speed")).toBe(true);
    expect(settingShownOrFocused(speed, theme, "extras.credits.auto_scroll")).toBe(false);
    expect(settingShownOrFocused(speed, theme, null)).toBe(false);
    expect(inspectorFocusKey("extras.credits.main", "extras.credits.scroll_speed", theme)).toBe("extras.credits.scroll_speed");
  });
});

describe("the place of the answers", () => {
  it("is found in all settings, also when it is not in the short list", () => {
    for (const [query, ru] of [["положение", true], ["position", false]] as const) {
      const paths = searchSettings(query, ru).map((item) => item.path);
      expect(paths, query).toEqual(expect.arrayContaining(["choices.position.x", "choices.position.y"]));
    }
  });
});

describe("hotspots and captions are found by their old names too", () => {
  const found = (query: string) => searchSettings(query, true).map((item) => item.path);
  it("finds hotspots by «активные зоны», «точки», «горячие зоны» and «хотспот»", () => {
    for (const query of ["активные зоны", "точки", "горячие зоны", "хотспот"]) {
      const paths = found(query);
      expect(paths.some((path) => path.startsWith("hotspots.")), query).toBe(true);
      expect(paths.every((path) => !path.startsWith("captions.")), query).toBe(true);
    }
  });
  it("finds captions by «субтитр», «надпись» and «подпись»", () => {
    for (const query of ["субтитр", "надпись", "подпись"]) {
      expect(found(query).some((path) => path.startsWith("captions.")), query).toBe(true);
    }
  });
  it("names the owners with the agreed words", () => {
    setCurrentLocale("ru");
    try {
      expect(inspectorOwnerLabel("game.hotspots.overlay", true)).toBe("Активные зоны");
      expect(inspectorOwnerLabel("game.caption.default", true)).toBe("Субтитр");
    } finally {
      setCurrentLocale("en");
    }
  });
});

describe("settings inspector", () => {
  it("selects 5–12 main settings for the dialogue box", () => {
    const rows = inspectorRows("game.dialogue.box");
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.length).toBeLessThanOrEqual(12);
    const settings = inspectorSettings("game.dialogue.box");
    expect(settings.map((item) => item.path)).toContain("dialogue.box.color");
    expect(settings.some((item) => item.path.startsWith("dialogue.box.padding"))).toBe(true);
    expect(settings.every((item) => !item.inactive)).toBe(true);
    const all = allSettingsForOwner("game.dialogue.box");
    expect(all.length).toBeGreaterThan(settings.length);
  });

  it("converts see-through opacity with shownValue/storedValue", () => {
    const setting = settingFor("dialogue.box.opacity")!;
    expect(setting.show).toBe("see_through");
    const theme = themeForEditing(null) as Theme;
    expect(shownSettingValue(theme, setting)).toBe(12);
    const next = updateSettingDocument(theme, setting, 40, false) as Theme;
    expect(next.dialogue.box.opacity).toBeCloseTo(0.6, 5);
    expect(settingChanged(next, setting)).toBe(true);
    expect(settingChanged(theme, setting)).toBe(false);
  });

  it("converts seconds and keeps plain numbers", () => {
    const theme = themeForEditing(null) as Theme;
    const width = settingFor("dialogue.box.layout.width")!;
    const edited = updateSettingDocument(theme, width, 600, false) as Theme;
    expect(edited.dialogue.box.layout.width).toBe(600);
    const fade = settingFor("transitions.scene.duration_ms")!;
    if (fade?.show === "seconds") {
      const next = updateSettingDocument(theme, fade, 0.4, false) as Theme;
      expect(next.transitions.scene.duration_ms).toBe(400);
      expect(shownSettingValue(next, fade)).toBe(0.4);
    }
  });

  it("searches everyday and technical words and names the owner", () => {
    const margin = searchSettings("margin", false);
    expect(margin.some((item) => /dialogue\.box\.padding/.test(item.path))).toBe(true);
    const technical = searchSettings("see_through", false);
    expect(technical.length).toBeGreaterThan(0);
    expect(technical.some((item) => item.owner !== null)).toBe(true);
  });

  it("the page of file authors is found by its old names too", () => {
    for (const [query, ru] of [["asset authors", false], ["file authors", false], ["авторы файлов", true], ["Показывать авторов файлов", true]] as const)
      expect(searchSettings(query, ru).map((item) => item.path), query).toContain("extras.credits.asset_credits");
  });

  it("a setting called what was typed comes first, wherever the search starts", () => {
    for (const [query, ru] of [["Поля у слов", true], ["Word margins", false]] as const) {
      const plain = searchSettings(query, ru).map((item) => item.path);
      expect(plain[0]).toBe("quick_bar.word_margin");
      for (const owner of ["game.dialogue.box", "game.choices", "game.quick_menu"]) {
        const found = searchSettings(query, ru, owner).map((item) => item.path);
        expect(found[0], owner).toBe("quick_bar.word_margin");
        // Only the order changes.
        expect([...found].sort(), owner).toEqual([...plain].sort());
      }
    }
  });

  it("of settings with one name the selected element's comes first, a row of four sides too", () => {
    for (const [query, ru] of [["Поля внутри", true], ["Space inside", false]] as const)
      expect(searchSettings(query, ru, "game.dialogue.box")[0].path, query).toMatch(/^dialogue\.box\.padding/);
  });

  it("materializes list wildcards for editing", () => {
    const theme = themeForEditing(null) as Theme;
    expect(materializePath("fonts.player_choices[].id", theme)).toBe("fonts.player_choices[0].id");
  });

  it("writes the selected settings-screen group, not always the first one (#64yhfa38)", () => {
    const theme = {
      options: { groups: [{ id: "display", title_key: "A", items: [] }, { id: "sound", title_key: "B", items: [] }] },
    } as unknown as Theme;
    expect(materializePath("options.groups[].title_key", theme, "options.group.sound")).toBe("options.groups[1].title_key");
    const title = settingFor("options.groups[].title_key")!;
    const changed = updateSettingDocument(theme, title, "Sound", false, "options.group.sound") as any;
    expect(changed.options.groups[1].title_key).toBe("Sound");
    expect(changed.options.groups[0].title_key).toBe("A");
  });

  it("writes the selected decoration or caption style, not always the first one", () => {
    const theme = {
      title: { decorations: [{ image: "a.png", opacity: 1 }, { image: "b.png", opacity: 1 }] },
      captions: { styles: { one: { size: 20, font: null }, two: { size: 40, font: null } } },
    } as unknown as Theme;
    expect(materializePath("title.decorations[].image", theme, "title.decoration.1")).toBe("title.decorations[1].image");
    const deco = settingFor("title.decorations[].image")!;
    const changedDeco = updateSettingDocument(theme, deco, "second.png", false, "title.decoration.1") as any;
    expect(changedDeco.title.decorations[1].image).toBe("second.png");
    expect(changedDeco.title.decorations[0].image).toBe("a.png");

    expect(materializePath("captions.styles.*.size", theme, "game.caption.two")).toBe("captions.styles.two.size");
    const cap = settingFor("captions.styles.*.size")!;
    const changedCap = updateSettingDocument(theme, cap, 55, false, "game.caption.two") as any;
    expect(changedCap.captions.styles.two.size).toBe(55);
    expect(changedCap.captions.styles.one.size).toBe(20);
  });

  it("caption inspector shows outline, shadow and alignment among its main rows", () => {
    const rows = inspectorRows("game.caption.default");
    expect(rows.length).toBe(12);
    const keys = rows.map((row) => row.key);
    expect(keys).toContain("captions.styles.*.align");
    expect(keys).toContain("captions.styles.*.outline");
    expect(keys).toContain("captions.styles.*.shadow.color");
    expect(keys).toContain("captions.styles.*.shadow.offset");
    expect(keys).toContain("captions.styles.*.shadow.blur");
  });

  it("dialogue box inspector combines box, text and name letters into 5–12 rows", () => {
    const rows = inspectorRows("game.dialogue.box");
    expect(rows.length).toBe(12);
    const keys = rows.map((row) => row.key);
    expect(keys).toContain("dialogue.text.font");
    expect(keys).toContain("dialogue.text.size");
    expect(keys).toContain("dialogue.text.color");
    expect(keys).toContain("dialogue.name.text.color");
  });
  it("maps all nine pad points to schema enum values for every anchor setting", () => {
    const schema = JSON.parse(settings_field_schema()) as { theme: { path: string; variants?: string[] }[]; screens: { path: string; variants?: string[] }[] };
    const schemaAnchors = [...schema.theme, ...schema.screens].filter((field) => field.path.endsWith(".anchor") && field.variants?.length);
    expect(schemaAnchors.length).toBeGreaterThan(0);
    const settings = SETTINGS.filter((setting) => setting.control === "anchor");
    expect(settings.length).toBeGreaterThan(0);
    const pads = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"];
    const expected = ["top_left", "top_center", "top_right", "center_left", "center", "center_right", "bottom_left", "bottom_center", "bottom_right"];
    for (const setting of settings) {
      const schemaVariants = schemaAnchorVariantsForPath(setting.path);
      expect(schemaVariants.length, `schema match for ${setting.path}`).toBeGreaterThan(0);
      const variants = anchorVariantsForSetting(setting);
      expect(variants, setting.path).toEqual(schemaVariants);
      for (const variant of variants) expect(Object.keys(setting.options ?? {}), setting.path).toContain(variant);
      for (let index = 0; index < pads.length; index += 1) {
        const stored = storedAnchorFromPad(pads[index], variants);
        expect(stored, `${setting.path} ${pads[index]}`).toBe(expected[index]);
        expect(variants, `${setting.path} ${pads[index]}`).toContain(stored);
        expect(padAnchorFromStored(stored, variants)).toBe(pads[index]);
      }
    }
  });
});

describe("theme setting focus routing", () => {
  it("every theme setting is reachable from All settings focus", () => {
    const theme = themeForEditing(null) as Theme;
    for (const setting of SETTINGS.filter((entry) => entry.file === "theme")) {
      const list = allSettingsForFocus("title.background", setting.path);
      expect(list.some((entry) => entry.path === setting.path), setting.path).toBe(true);
    }
    expect(inspectorFocusKey("title.buttons", "title.button.text.color", theme)).toBe("title.button.text.color");
    expect(inspectorFocusKey("title.buttons", "title.button.hover.image", theme)).toBeNull();
    expect(inspectorFocusKey("title.decoration.0", "title.decorations[0]", theme)).not.toBeNull();
  });
});

describe("screens inspector focus routing", () => {
  it("maps content element owners to their inspector rows and highlights concrete fields", () => {
    const screens = emptyScreens();
    screens.splash = [{ id: "intro", text: "Hello", click_to_continue: false, duration_ms: 0 }];
    screens.help = [{ id: "keys", title: "Keys", rows: [{ keys: "Space", action: "Next" }] }];
    screens.credits = [{ id: "main", title: "Credits", sections: [{ heading: "Story", body: "By us" }] }];
    screens.jukebox = { tracks: [{ id: "theme", title: "Theme", asset: "assets/audio/theme.ogg", loop: true, requires_achievement: null }] };
    screens.achievements = [{ id: "first", title: "First", description: "Done", hidden: false, icon: null, condition: { all: [] } }];

    expect(inspectorFocusKey("splash.text.intro", "splash[0]", screens, "screens")).toBe("splash[].text");
    expect(inspectorFocusKey("help.section.keys", "help[0].rows[0]", screens, "screens")).toBe("help[].rows[].keys");
    expect(inspectorFocusKey("help.section.keys", "help[0]", screens, "screens")).toBe("help[].rows[].keys");
    expect(inspectorFocusKey("extras.credits.main", "credits[0]", screens, "screens")).toBe("credits[].title");
    expect(inspectorFocusKey("extras.credits.main", "credits[0].sections[0]", screens, "screens")).toBe("credits[].sections[].heading");
    expect(inspectorFocusKey("extras.jukebox.track.theme", "jukebox.tracks[0]", screens, "screens")).toBe("jukebox.tracks[].title");
    expect(inspectorFocusKey("extras.achievement.first", "achievements[0].condition", screens, "screens")).toBe("achievements[].condition");
  });
});

describe("title button inspector", () => {
  it("keeps the selected button's own fields inside the row limit, before the shared group", () => {
    const rows = inspectorRows("title.button.continue");
    expect(rows.length).toBeLessThanOrEqual(12);
    const paths = rows.flatMap((row) => row.settings.map((setting) => setting.path));
    expect(paths).toContain("title.buttons[].action");
    expect(paths).toContain("title.buttons[].label");
    expect(paths).toContain("title.buttons[].show");
    expect(paths.slice(0, 3)).toEqual(["title.buttons[].action", "title.buttons[].label", "title.buttons[].show"]);
    const groupPaths = inspectorRows("title.buttons").flatMap((row) => row.settings.map((setting) => setting.path));
    expect(groupPaths).not.toContain("title.buttons[].label");
  });
});

describe("quick button inspector", () => {
  it("keeps the selected quick button's own fields inside the row limit, before the shared group", () => {
    const rows = inspectorRows("game.quick.button.save");
    expect(rows.length).toBeLessThanOrEqual(12);
    const paths = rows.flatMap((row) => row.settings.map((setting) => setting.path));
    expect(paths.slice(0, 3)).toEqual(["quick_bar.buttons[].action", "quick_bar.buttons[].label", "quick_bar.buttons[].show"]);
    expect(inspectorRows("game.quick.inline").flatMap((row) => row.settings.map((setting) => setting.path))).not.toContain("quick_bar.buttons[].label");
  });
});

describe("screens record indices", () => {
  it("materializes every array index from the focused field and selected element id", () => {
    const screens = emptyScreens();
    screens.help = [
      { id: "keys", title: "Keys", rows: [{ keys: "H", action: "Old" }, { keys: "J", action: "Next" }, { keys: "K", action: "More" }, { keys: "L", action: "Last" }] },
    ];
    screens.credits = [{ id: "main", title: "Credits", sections: [{ heading: "A", body: "a" }, { heading: "B", body: "b" }, { heading: "C", body: "c" }] }];
    screens.achievements = [
      { id: "first", title: "First", description: "One", hidden: false, icon: null, condition: { all: [] } },
      { id: "second", title: "Second", description: "Two", hidden: false, icon: null, condition: { all: [] } },
    ];
    expect(materializePath("help[].rows[].keys", screens, undefined, "help[0].rows[3].action")).toBe("help[0].rows[3].keys");
    // The group title names the row it edits, counted from 1 (#tnbu9tpg).
    expect(numberedPart("Row {n}", "help[].rows[].keys", screens)).toBe("Row 1");
    expect(numberedPart("Строка {n}", "help[].rows[].keys", screens, undefined, "help[0].rows[3].action")).toBe("Строка 4");
    expect(numberedPart("Look", "help[].rows[].keys", screens, undefined, "help[0].rows[3].action")).toBe("Look");
    expect(settingOwnerText(settingFor("help[].rows[].keys", "screens")!, false)).toBe("Help rows › Row");
    expect(materializePath("credits[].sections[].body", screens, undefined, "credits[0].sections[2].body")).toBe("credits[0].sections[2].body");
    expect(materializePath("achievements[].title", screens, "extras.achievement.second")).toBe("achievements[1].title");

    const keys = settingFor("help[].rows[].keys", "screens")!;
    const next = updateSettingDocument(screens, keys, "Edited", true, undefined, "help[0].rows[3].action") as typeof screens;
    expect(next.help?.[0].rows?.[3].keys).toBe("Edited");
    expect(next.help?.[0].rows?.[0].keys).toBe("H");
    const title = settingFor("achievements[].title", "screens")!;
    const updated = updateSettingDocument(next, title, "Renamed", true, "extras.achievement.second") as typeof screens;
    expect(updated.achievements?.[1].title).toBe("Renamed");
    expect(updated.achievements?.[0].title).toBe("First");
    expect(storedSettingValue(updated, title, "extras.achievement.second")).toBe("Renamed");
  });
});

describe("focus path validity", () => {
  it("drops stale record indices after undo or a different selection", () => {
    const screens = emptyScreens();
    screens.help = [{ id: "keys", title: "Keys", rows: [{ keys: "H", action: "Old" }, { keys: "J", action: "Next" }, { keys: "K", action: "More" }, { keys: "L", action: "Last" }] }];
    screens.credits = [{ id: "main", title: "Credits", sections: [{ heading: "A", body: "a" }, { heading: "B", body: "b" }, { heading: "C", body: "c" }] }];
    expect(focusPathIsCurrent(screens, "help[0].rows[3].action")).toBe(true);
    expect(focusPathIsCurrent(screens, "help[0].rows[4].action")).toBe(false);
    expect(focusPathIsCurrent(screens, "credits[0].sections[2].body")).toBe(true);
    expect(focusPathIsCurrent(screens, "credits[0].sections[4].body")).toBe(false);
    expect(focusPathIsCurrent(screens, null)).toBe(false);
  });
});

describe("All settings inactive folding", () => {
  it("folds inactive rows at the bottom and keeps all rows while searching", () => {
    const active = { key: "active", settings: [{ path: "a", inactive: undefined } as any] };
    const inactive = { key: "inactive", settings: [{ path: "b", inactive: { en: "Not yet", ru: "Пока нет" } } as any] };
    const folded = foldInactiveSettingRows([active, inactive], false);
    expect(folded.active).toEqual([active]);
    expect(folded.inactive).toEqual([inactive]);
    const searching = foldInactiveSettingRows([active, inactive], true);
    expect(searching.active).toEqual([active, inactive]);
    expect(searching.inactive).toEqual([]);
  });
});

describe("menu heading words and the Help Back button (#fqrtuzj5)", () => {
  const words = (screen?: string) =>
    inspectorRows("menus.heading", screen).map((row) => row.key).filter((key) => key.startsWith("strings.headings."));

  it("lists every menu screen's heading word", () => {
    expect(words()).toEqual([
      "strings.headings.pause",
      "strings.headings.save_game",
      "strings.headings.load_game",
      "strings.headings.settings",
      "strings.headings.backlog",
    ]);
  });

  it("puts the previewed screen's own word first", () => {
    expect(words("pause")[0]).toBe("strings.headings.pause");
    expect(words("save")[0]).toBe("strings.headings.save_game");
    expect(words("load")[0]).toBe("strings.headings.load_game");
    expect(words("settings")[0]).toBe("strings.headings.settings");
    expect(words("backlog")[0]).toBe("strings.headings.backlog");
    expect(words("backlog")).toHaveLength(5);
    // The heading's look stays first; only the words reorder.
    expect(inspectorRows("menus.heading", "backlog")[0].key).toBe("menus.heading.font");
  });

  it("gives the Help Back button its word as the main field", () => {
    expect(inspectorRows("help.back").map((row) => row.key)).toEqual(["strings.menu.back"]);
  });
});
