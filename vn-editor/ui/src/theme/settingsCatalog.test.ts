// Guard for settingsCatalog.ts. The expected paths, limits and options come
// from vn-core itself: field names from its source, ranges from its validator.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync, settings_field_schema, validate_screens, validate_theme, visual_elements } from "../wasm/vn_core_wasm.js";
import type { VisualElementInfo } from "../visual/types";
import { EXPLICIT_OPTIONAL_PATHS } from "./blockForms";
import { DEFAULT_THEME } from "./defaults";
import { flattenTheme } from "./groups";
import themePaths from "./theme-paths.json";
import {
  MAIN_SETTINGS,
  SETTINGS,
  mainSettings,
  settingFor,
  settingPattern,
  shownValue,
  storedValue,
  type Setting,
} from "./settingsCatalog";

initSync({ module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)) });

// ---------------------------------------------------------------------------
// Fields declared by vn-core
// ---------------------------------------------------------------------------

interface CoreField {
  path: string;
  type: string;
  optional: boolean;
  variants?: string[];
}

const schema = JSON.parse(settings_field_schema()) as {
  theme: CoreField[];
  screens: CoreField[];
};
const THEME = schema.theme;
const SCREENS = schema.screens;

const entries = (file: Setting["file"]) => SETTINGS.filter((entry) => entry.file === file);
const missing = (wanted: Iterable<string>, file: Setting["file"] = "theme") =>
  [...new Set(wanted)].filter((path) => !settingFor(path, file)).sort();

// ---------------------------------------------------------------------------
// Asking the validator
// ---------------------------------------------------------------------------

interface Issue {
  field: string;
  reason?: string;
  message: string;
  params: Record<string, string>;
}

/** A file that holds only one value; vn-core fills in the rest. */
function fileWith(path: string, value: unknown, versionKey: string, version: number): Record<string, unknown> {
  const root: Record<string, any> = { [versionKey]: version };
  const tokens = path.replace(/\*/g, "default").replace(/\[\]/g, ".0").split(".");
  let current: any = root;
  tokens.forEach((token, index) => {
    const key = token === "0" ? 0 : token;
    if (index === tokens.length - 1) current[key] = value;
    else current = current[key] ??= tokens[index + 1] === "0" ? [] : {};
  });
  return root;
}

const PROJECT = JSON.stringify({
  meta: { format_version: 5, title: "Probe", game_id: "probe", start_scene: "s", variables: [] },
  characters: {},
  scenes: {},
});

function issuesFor(file: Setting["file"], path: string, value: unknown): Issue[] {
  const raw =
    file === "theme"
      ? validate_theme(JSON.stringify(fileWith(path, value, "theme_version", 4)), [])
      : validate_screens(JSON.stringify(fileWith(path, value, "screens_version", 1)), PROJECT, []);
  const parsed = JSON.parse(raw) as Issue[] | { error: string };
  if (!Array.isArray(parsed)) throw new Error(`${path}: ${parsed.error}`);
  const parse = parsed.find((issue) => issue.field === "theme");
  if (parse) throw new Error(`${path}: ${parse.message}`);
  return parsed.filter((issue) => settingPattern(issue.field) === path);
}

function coreRange(file: Setting["file"], field: CoreField): [number, number] | null {
  const unsigned = field.type === "u32";
  for (const value of unsigned ? [4e9, 0] : [1e9, -1e9]) {
    for (const issue of issuesFor(file, field.path, value)) {
      if (issue.reason !== "range") continue;
      if (issue.params.min !== undefined) return [Number(issue.params.min), Number(issue.params.max)];
      const range = issue.message.match(/(\d+)\.\.=(\d+)/);
      if (range) return [Number(range[1]), Number(range[2])];
    }
  }
  return null;
}

const isNumber = (field: CoreField) => field.type === "f64" || field.type === "u32";

// ---------------------------------------------------------------------------

describe("settings catalog coverage", () => {
  it("reads the fields of vn-core", () => {
    // A changed source layout must not turn the guard into an empty check.
    expect(THEME.length).toBeGreaterThan(900);
    expect(SCREENS.length).toBeGreaterThan(20);
    expect(THEME.some((field) => field.path === "hotspots.highlight.glow")).toBe(true);
  });

  it("has an entry for every theme.json field", () => {
    expect(missing(THEME.map((field) => field.path))).toEqual([]);
  });

  it("has an entry for every screens.json field", () => {
    expect(missing(SCREENS.map((field) => field.path), "screens")).toEqual([]);
  });

  it("has an entry for every path of the Design form guard", () => {
    // flattenTheme stops at lists and font blocks; their fields are checked above.
    const whole = ["title.buttons", "quick_bar.buttons", "fonts.dialogue", "fonts.name", "fonts.ui", "dialogue.typewriter_sound"];
    const lists = ["options.tabs.items", "theme_version"];
    const form = flattenTheme(DEFAULT_THEME).filter((path) => !whole.includes(path) && !lists.includes(path));
    expect(missing([...themePaths.images, ...themePaths.colors, ...form, ...EXPLICIT_OPTIONAL_PATHS])).toEqual([]);
  });

  it("has no entry for a field that vn-core does not know, and no duplicates", () => {
    for (const [file, fields] of [["theme", THEME], ["screens", SCREENS]] as const) {
      const known = new Set(fields.map((field) => field.path));
      const paths = entries(file).map((entry) => entry.path);
      expect(paths.filter((path) => !known.has(path))).toEqual([]);
      expect(paths.filter((path, index) => paths.indexOf(path) !== index)).toEqual([]);
    }
  });
});

describe("settings catalog matches vn-core", () => {
  it("has exactly the limits the validator enforces", () => {
    const wrong: string[] = [];
    let ranges = 0;
    for (const [file, fields] of [["theme", THEME], ["screens", SCREENS]] as const) {
      for (const field of fields.filter(isNumber)) {
        const entry = settingFor(field.path, file);
        const range = coreRange(file, field);
        if (range) ranges += 1;
        const own = entry?.min === undefined && entry?.max === undefined ? null : [entry.min, entry.max];
        if (JSON.stringify(own) !== JSON.stringify(range)) wrong.push(`${field.path}: catalog ${own}, core ${range}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(ranges).toBeGreaterThan(300);
  });

  it("has exactly the text lengths the validator enforces", () => {
    const wrong: string[] = [];
    for (const [file, fields] of [["theme", THEME], ["screens", SCREENS]] as const) {
      for (const field of fields.filter((item) => item.type === "String")) {
        const entry = settingFor(field.path, file);
        const issue = issuesFor(file, field.path, "x".repeat(6000)).find((item) => /too_long/.test(item.reason ?? ""));
        const max = issue && Number(issue.params.max ?? issue.message.match(/at most (\d+)/)?.[1]);
        if (entry?.maxLength !== max) wrong.push(`${field.path}: catalog ${entry?.maxLength}, core ${max}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("names exactly the options the validator accepts", () => {
    const wrong: string[] = [];
    for (const field of THEME.filter((item) => item.variants)) {
      const accepted = field.variants!.filter((value) => issuesFor("theme", field.path, value).length === 0);
      // A direction is valid only together with some effects.
      const expected = field.path.endsWith(".direction") ? field.variants! : field.path.endsWith(".phase") ? field.variants! : accepted;
      const own = Object.keys(settingFor(field.path)?.options ?? {});
      if ([...own].sort().join() !== [...expected].sort().join()) wrong.push(`${field.path}: catalog ${own}, core ${expected}`);
    }
    expect(wrong).toEqual([]);
  });

  it("uses a control that fits the type of the field", () => {
    const fits: Record<string, string[]> = {
      bool: ["switch"],
      f64: ["slider", "number", "place", "inset", "border", "time"],
      u32: ["slider", "number", "stepper", "inset", "time"],
    };
    const wrong = THEME.concat(SCREENS).filter((field) => {
      const control = (settingFor(field.path) ?? settingFor(field.path, "screens"))!.control;
      return fits[field.type] ? !fits[field.type].includes(control) : false;
    });
    expect(wrong.map((field) => field.path)).toEqual([]);
    expect(themePaths.images.filter((path) => settingFor(path)!.control !== "asset")).toEqual([]);
    expect(themePaths.colors.filter((path) => !["color", "border"].includes(settingFor(path)!.control))).toEqual([]);
  });

  it("says what an empty value means for every optional field", () => {
    const silent = [
      ...THEME.filter((field) => field.optional && !settingFor(field.path)!.whenEmpty),
      ...SCREENS.filter((field) => field.optional && !settingFor(field.path, "screens")!.whenEmpty),
    ];
    expect(silent.map((field) => field.path)).toEqual([]);
  });

  it("gives each setting an owner from the element registry that really owns it", () => {
    const optional = {
      theme_version: 4,
      title: { decorations: [{}] },
      menus: { chrome: { decorations: [{}], watermark: {}, side_tab: {}, close_button: {} } },
      options: { groups: [{ id: "g" }] },
      captions: { styles: { default: {} } },
      // Cards have a free place, the rows of a list do not.
      save_slots: { layout: "grid" },
    };
    const elements = JSON.parse(visual_elements(JSON.stringify(optional), "null")) as VisualElementInfo[];
    expect(Array.isArray(elements)).toBe(true);
    const wildcard = (id: string) =>
      id.replace(/^(game\.(?:caption|insert)|options\.group|title\.decoration|menus\.chrome\.decoration)\.[^.]+$/, "$1.*");
    const owned = (paths: string[], path: string) =>
      paths.map(settingPattern).some((own) => path === own || path.startsWith(`${own}.`) || path.startsWith(`${own}[`));
    const wrong: string[] = [];
    for (const entry of SETTINGS) {
      const owners = elements
        .filter((element) => {
          // Free placement is listed only among the fields that a drag changes.
          const dragged = [...element.move_fields, ...element.resize_fields].map((field) => field.path);
          return owned(entry.file === "theme" ? [...element.theme_paths, ...dragged] : element.screens_paths, entry.path);
        })
        .map((element) => wildcard(element.id));
      if (entry.owner === null ? owners.length > 0 || !entry.area : !owners.includes(entry.owner)) {
        wrong.push(`${entry.path}: catalog ${entry.owner}, registry ${[...new Set(owners)]}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("settings catalog wording", () => {
  const texts = (entry: Setting) => [entry.label, entry.hint, entry.part, entry.unit, entry.whenEmpty, entry.inactive, ...Object.values(entry.options ?? {})].filter((text) => text !== undefined);

  it("has non-empty en and ru texts and search words", () => {
    const empty = SETTINGS.filter(
      (entry) =>
        texts(entry).some((text) => !text.en.trim() || !text.ru.trim()) ||
        !entry.search.en.length ||
        !entry.search.ru.length ||
        [...entry.search.en, ...entry.search.ru].some((word) => !word),
    );
    expect(empty.map((entry) => entry.path)).toEqual([]);
  });

  it("leaves no English in the Russian texts and no Russian in the English ones", () => {
    const allowed = /\{(?:done|total|slot|title|error|n)\}|\b(?:px|TTF|OTF|F11|S)\b/g;
    const wrong = SETTINGS.filter((entry) =>
      texts(entry).some((text) => /[A-Za-z]/.test(text.ru.replace(allowed, "")) || /[А-Яа-яЁё]/.test(text.en)),
    );
    expect(wrong.map((entry) => entry.path)).toEqual([]);
  });

  it("uses the agreed words (audit A-39 to A-42)", () => {
    const banned = /opacity|alpha|slice|\bid\b|\bms\b/i;
    const wrong = SETTINGS.filter((entry) => [entry.label, entry.part].some((text) => text && (banned.test(text.en) || /непрозрачн|плашк|врезк|кадр-|(^|[^а-яё])точка/i.test(text.ru))));
    expect(wrong.map((entry) => entry.path)).toEqual([]);
    for (const entry of SETTINGS.filter((item) => item.path.endsWith("opacity"))) expect(entry.show).toBe("see_through");
  });

  it("names the disabled state the same way everywhere", () => {
    const disabled = SETTINGS.filter((entry) => /\.disabled\./.test(entry.path));
    expect(disabled.length).toBeGreaterThan(100);
    const wrong = disabled.filter((entry) => !/not available/i.test(entry.part?.en ?? "") || !/когда недоступно/i.test(entry.part?.ru ?? ""));
    expect(wrong.map((entry) => entry.path)).toEqual([]);
    const sections = new Set(disabled.filter((entry) => !entry.path.startsWith("hotspots.hint_button.")).map((entry) => `${entry.part!.en} / ${entry.part!.ru}`.replace(/^Buttons: |(?<=\/ )Кнопки: /g, "")));
    expect([...sections]).toEqual(["Not available / Когда недоступно"]);
  });

  it("keeps labels and hints short", () => {
    const long = SETTINGS.filter((entry) => entry.label.en.length > 34 || entry.label.ru.length > 34 || entry.hint.en.length > 130 || entry.hint.ru.length > 150);
    expect(long.map((entry) => `${entry.path}: ${entry.label.ru} / ${entry.hint.ru}`)).toEqual([]);
  });

  it("never shows two settings with the same name in one section (audit A-12)", () => {
    for (const locale of ["en", "ru"] as const) {
      const seen = new Map<string, string>();
      const twins: string[] = [];
      for (const entry of SETTINGS) {
        const key = [entry.owner ?? entry.area, entry.part?.[locale], entry.label[locale]].join(" › ");
        if (seen.has(key)) twins.push(`${key}: ${seen.get(key)} and ${entry.path}`);
        seen.set(key, entry.path);
      }
      expect(twins).toEqual([]);
    }
  });
});

describe("inactive flag audit", () => {
  it("gives every button a text colour next to the fill of each state but the usual one", () => {
    const roots = SETTINGS.filter((setting) => setting.path.endsWith(".text_colors.pressed")).map((setting) => setting.path.replace(".text_colors.pressed", ""));
    expect(roots).toHaveLength(15);
    const paths = SETTINGS.map((setting) => setting.path);
    for (const root of roots) {
      // The usual look has its colour under "Words"; a second field would say the same.
      expect(settingFor(`${root}.text_colors.normal`)).toBeUndefined();
      for (const state of ["hover", "pressed", "disabled"]) {
        const words = settingFor(`${root}.text_colors.${state}`)!;
        const fill = settingFor(`${root}.${state}.color`)!;
        expect(paths.indexOf(words.path)).toBe(paths.indexOf(fill.path) + 1);
        expect(words.part).toEqual(fill.part);
        expect(words.label).toEqual({ en: "Text colour", ru: "Цвет текста" });
        // Empty, it shows the button's own colour.
        expect(words.whenEmpty).toEqual({ en: "As normal", ru: "Как обычно" });
        expect(settingFor(words.emptyFrom!)?.control).toBe("color");
      }
    }
  });

  it("keeps settings the player actually reads active", () => {
    for (const path of [
      "title.decorations[].position.x",
      "title.decorations[].position.y",
      "menus.chrome.decorations[].position.x",
      "menus.chrome.decorations[].position.y",
      "menus.slider.fill_image",
      "menus.slider.knob_hover_image",
      "menus.slider.knob_active_image",
    ]) {
      expect(settingFor(path)?.inactive, path).toBeUndefined();
    }
    const fill = settingFor("menus.slider.fill_image")!;
    expect(fill.hint.en).not.toContain("Music tab");
    const art = settingFor("menus.slider.settings_art")!;
    expect(art.inactive).toBeUndefined();
    expect(art.hint.en).toContain("Music tab");
    expect(art.hint.ru).toContain("Музыка");
    const paths = entries("theme").map((entry) => entry.path);
    expect(paths.indexOf("menus.slider.settings_art")).toBeGreaterThan(
      paths.indexOf("menus.slider.fill_image"),
    );
    for (const path of [
      "captions.styles.*.letter_spacing",
      "captions.styles.*.line_spacing",
      "captions.styles.*.align",
      "captions.styles.*.outline.color",
      "captions.styles.*.outline.width",
      "captions.styles.*.shadow.color",
      "captions.styles.*.shadow.offset_x",
      "captions.styles.*.shadow.offset_y",
      "captions.styles.*.shadow.blur",
      "extras.achievements.card.thumb.frame_image",
      "extras.achievements.card.thumb.frame_slice.scale",
      "menus.checkbox.knob_on_image",
      "menus.checkbox.knob_off_image",
      "menus.checkbox.knob_hover_image",
      "hotspots.tooltip.style.font",
      "hotspots.tooltip.style.line_spacing",
      "hotspots.tooltip.max_width",
      "hotspots.outline.opacity",
      "hotspots.progress.background",
      "hotspots.progress.opacity",
      "hotspots.progress.style.font",
      "extras.credits.heading_style.line_spacing",
      "extras.credits.body_style.line_spacing",
      "extras.credits.scroll_speed",
    ]) {
      expect(settingFor(path)?.inactive, path).toBeUndefined();
    }
  });
});

describe("settings that depend on a switch", () => {
  it("name a real switch of the same element", () => {
    const dependent = SETTINGS.filter((entry) => entry.onlyWhen);
    expect(dependent.map((entry) => entry.path)).toContain("extras.credits.scroll_speed");
    for (const entry of dependent) {
      const own = settingFor(entry.onlyWhen!, entry.file);
      expect(own?.control, entry.path).toBe("switch");
      expect(own?.owner, entry.path).toBe(entry.owner);
    }
  });
});

describe("main settings", () => {
  it("has 5 to 12 for every owner, or all of them when there are fewer", () => {
    const owners = new Set(SETTINGS.flatMap((entry) => entry.owner ?? []));
    expect(Object.keys(MAIN_SETTINGS).sort()).toEqual([...owners].sort());
    for (const owner of owners) {
      const controls = (list: Setting[]) => new Set(list.map((entry) => entry.join ?? entry.path)).size;
      const usable = controls(SETTINGS.filter((entry) => entry.owner === owner && !entry.inactive));
      const main = controls(mainSettings(owner));
      expect(main, owner).toBe(MAIN_SETTINGS[owner].length);
      expect(main, owner).toBeLessThanOrEqual(12);
      expect(main, owner).toBeGreaterThanOrEqual(Math.min(5, usable));
    }
  });

  it("offers only settings that work and belong to the owner", () => {
    for (const owner of Object.keys(MAIN_SETTINGS)) {
      for (const key of MAIN_SETTINGS[owner]) {
        const found = SETTINGS.filter((entry) => entry.path === key || entry.join === key);
        expect(found.length, key).toBeGreaterThan(0);
        expect(found.filter((entry) => entry.owner !== owner || entry.inactive).map((entry) => entry.path)).toEqual([]);
      }
    }
  });
});

describe("lookup and shown values", () => {
  it("finds concrete paths", () => {
    expect(settingFor("title.decorations[3].image")?.path).toBe("title.decorations[].image");
    expect(settingFor("captions.styles.tutorial.size")?.owner).toBe("game.caption.*");
    expect(settingFor("splash[0].text", "screens")?.maxLength).toBe(2000);
    expect(settingFor("dialogue.box.nothing")).toBeUndefined();
  });

  it("shows opacity as see-through, fractions as percent and ms as seconds, and back", () => {
    const opacity = settingFor("title.logo_reflection.opacity")!;
    expect(opacity.show).toBe("see_through");
    expect(shownValue(opacity.show, 0.7)).toBe(30);
    expect(storedValue(opacity.show, 30)).toBe(0.7);
    expect(shownValue("see_through", 0.88)).toBe(12);
    expect(storedValue("see_through", 12)).toBe(0.88);
    expect(shownValue("percent", 0.62)).toBe(62);
    expect(shownValue("seconds", 140)).toBe(0.14);
    expect(storedValue("seconds", 0.14)).toBe(140);
    for (let value = 0; value <= 100; value += 1) expect(shownValue("see_through", storedValue("see_through", value))).toBe(value);
  });
});
