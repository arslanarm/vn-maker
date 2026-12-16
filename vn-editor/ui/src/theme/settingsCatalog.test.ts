// Guard for settingsCatalog.ts. The expected paths, limits and options come
// from vn-core itself: field names from its source, ranges from its validator.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync, validate_screens, validate_theme, visual_elements } from "../wasm/vn_core_wasm.js";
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

const snake = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();

function coreFields(file: string, rootType: string, atomic: string[] = []): CoreField[] {
  const source = fs.readFileSync(new URL(`../../../../vn-core/src/${file}`, import.meta.url), "utf8");
  const structs = new Map<string, [string, string][]>();
  for (const [, name, body] of source.matchAll(/^pub struct (\w+) \{\n([\s\S]*?)^\}/gm)) {
    structs.set(name, [...body.matchAll(/^    pub (?:r#)?(\w+): (.+),$/gm)].map((m) => [m[1], m[2]]));
  }
  const enums = new Map<string, string[]>();
  for (const [, name, body] of source.matchAll(/^pub enum (\w+) \{\n([\s\S]*?)^\}/gm)) {
    enums.set(name, [...body.matchAll(/^    (\w+),$/gm)].map((m) => snake(m[1])));
  }
  const out: CoreField[] = [];
  const walk = (type: string, path: string, optional: boolean): void => {
    const name = type.replace(/^(?:std::collections::)/, "");
    const inner = name.match(/^(Option|Vec|BTreeMap)<(?:String, )?(.+)>$/);
    if (inner?.[1] === "Option") return walk(inner[2], path, true);
    if (inner?.[1] === "BTreeMap") return walk(inner[2], `${path}.*`, optional);
    if (inner?.[1] === "Vec" && structs.has(inner[2])) return walk(inner[2], `${path}[]`, optional);
    const fields = structs.get(name);
    if (!fields) {
      out.push({ path, type: name, optional, variants: enums.get(name) });
      return;
    }
    // An optional parent does not make its fields optional.
    for (const [field, fieldType] of fields) walk(fieldType, path ? `${path}.${field}` : field, false);
  };
  walk(rootType, "", false);
  return out.filter((field) => !atomic.includes(field.path));
}

const THEME = coreFields("theme.rs", "Theme", ["theme_version"]);
const SCREENS = coreFields("screens.rs", "Screens", ["screens_version"]);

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
      ? validate_theme(JSON.stringify(fileWith(path, value, "theme_version", 3)), [])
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

/** Limits the catalog keeps although vn-core does not check them. Remove a line when it does. */
const UNCHECKED_LIMITS = [
  "options.tabs.position.x",
  "options.tabs.position.y",
  ...["left", "right", "up", "down"].map((side) => `hotspots.nav_arrows.${side}.hover_style.opacity`),
];
const UNCHECKED_LENGTHS = ["strings.quick.back", "strings.toasts.fullscreen", "strings.toasts.windowed"];

const isNumber = (field: CoreField) => field.type === "f64" || field.type === "u32";

// ---------------------------------------------------------------------------

describe("settings catalog coverage", () => {
  it("reads the fields of vn-core", () => {
    // A changed source layout must not turn the guard into an empty check.
    expect(THEME.length).toBeGreaterThan(900);
    expect(SCREENS.length).toBeGreaterThan(20);
    expect(THEME.some((field) => field.path === "hotspots.nav_arrows.up.hover_style.glow")).toBe(true);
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
    const lists = ["extras.tabs.items", "help.tabs.items", "theme_version"];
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
        if (UNCHECKED_LIMITS.includes(field.path)) {
          if (range || !own) wrong.push(`${field.path}: remove it from UNCHECKED_LIMITS`);
        } else if (JSON.stringify(own) !== JSON.stringify(range)) wrong.push(`${field.path}: catalog ${own}, core ${range}`);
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
        if (UNCHECKED_LENGTHS.includes(field.path)) {
          if (max || !entry?.maxLength) wrong.push(`${field.path}: remove it from UNCHECKED_LENGTHS`);
        } else if (entry?.maxLength !== max) wrong.push(`${field.path}: catalog ${entry?.maxLength}, core ${max}`);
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
      theme_version: 3,
      title: { decorations: [{}] },
      menus: { chrome: { decorations: [{}], watermark: {}, side_tab: {}, close_button: {} } },
      options: { groups: [{ id: "g" }] },
      captions: { styles: { default: {} } },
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
    const allowed = /\{(?:done|total|slot|title|error)\}|\b(?:px|TTF|OTF|F11|S)\b/g;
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
