// Default theme values mirroring vn-core's Theme::default()/spec/theme §2.
// The UI edits a merged copy; the host still serialises canonically (defaults
// are omitted from theme.json).
export type Theme = Record<string, any>;

export const DEFAULT_THEME: Theme = {
  theme_version: 2,
  screen: {
    base_width: 1280,
    base_height: 720,
    scaling: "native",
    letterbox_color: "#000000",
    window_title: null,
    icon: null,
  },
  fonts: { dialogue: null, name: null, ui: null },
  dialogue: {
    box: {
      layout: { anchor: "bottom", margin_left: 24, margin_right: 24, bottom: 24, width: null, height: 250, align: "center" },
      color: "#080a12",
      opacity: 0.88,
      image: null,
      slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 },
      border: { color: "#7896d2", width: 2 },
      padding: { left: 24, top: 20, right: 24, bottom: 58 },
    },
    text: { font: null, color: "#ffffff", size: 30, line_spacing: 10 },
    name: {
      offset: { x: 24, y: 20 },
      plate: {
        color: null,
        opacity: 1,
        image: null,
        slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 },
        border: { color: null, width: 0 },
        padding: { x: 0, y: 0 },
      },
      text: { font: "name", color: "#96beff", size: 28, line_spacing: 0 },
    },
    continue_indicator: { image: null, color: "#b4c8f0", size: 16 },
    typewriter_sound: null,
  },
  title: {
    background: null,
    background_color: "#0a0e1a",
    logo: null,
    music: null,
    title_text: { font: "ui", color: "#ffffff", size: 64, line_spacing: 0 },
    subtitle_text: { font: "ui", color: "#96b4e6", size: 24, line_spacing: 0 },
    button_layout: "vertical",
    button_position: { x: 0.5, y: 0.5 },
    button_width: 820,
    button_gap: 12,
    button: {
      normal: { color: "#141a28", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#465a82", width: 2 } },
      hover: { color: "#3c5a96", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#aac8ff", width: 2 } },
      pressed: { color: "#2d4678", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#aac8ff", width: 2 } },
      text: { font: "ui", color: "#ffffff", size: 24, line_spacing: 0 },
      sounds: { hover: null, click: null },
    },
    buttons: [
      { action: "new_game", label: null, show: true },
      { action: "continue", label: null, show: true },
      { action: "load", label: null, show: true },
      { action: "settings", label: null, show: true },
      { action: "quit", label: null, show: true },
    ],
  },
  menus: {
    background_color: "#04060c",
    background_opacity: 0.78,
    background_images: { pause: null, save: null, load: null, settings: null, backlog: null },
    heading: { font: "ui", color: "#ffffff", size: 34, line_spacing: 0 },
    hint: { font: "ui", color: "#96aad2", size: 18, line_spacing: 0 },
    button: {
      normal: { color: "#141a28", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#465a82", width: 2 } },
      hover: { color: "#3c5a96", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#aac8ff", width: 2 } },
      pressed: { color: "#2d4678", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#aac8ff", width: 2 } },
      text: { font: "ui", color: "#ffffff", size: 24, line_spacing: 0 },
      sounds: { hover: null, click: null },
    },
    slider: { track_color: "#283246", track_height: 8, fill_color: "#7896d2", knob_color: "#d2e6ff", knob_size: 18, knob_image: null },
    checkbox: { off_color: "#2d374b", on_color: "#4682c8", knob_color: "#e1ebff", width: 54, height: 28, off_image: null, on_image: null },
  },
  quick_bar: {
    enabled: true,
    position: "box_bottom",
    align: "center",
    margin: 8,
    gap: 6,
    button: {
      normal: { color: "#182032", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#50648c", width: 1 } },
      hover: { color: "#32466e", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#50648c", width: 1 } },
      pressed: { color: "#4682c8", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#bedcff", width: 1 } },
      text: { font: "ui", color: "#cddcf5", size: 16, line_spacing: 0 },
      sounds: { hover: null, click: null },
    },
    buttons: [
      { action: "backlog", label: null, show: true },
      { action: "skip", label: null, show: true },
      { action: "auto", label: null, show: true },
      { action: "save", label: null, show: true },
      { action: "load", label: null, show: true },
      { action: "quicksave", label: null, show: true },
      { action: "quickload", label: null, show: true },
      { action: "settings", label: null, show: true },
    ],
  },
  choices: {
    layout: "vertical",
    position: { x: 0.5, y: 0.5 },
    width: 0.62,
    max_width: 760,
    height: 58,
    gap: 14,
    button: {
      normal: { color: "#141a28", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#50648c", width: 2 } },
      hover: { color: "#3c5a96", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#aac8ff", width: 2 } },
      pressed: { color: "#2d4678", opacity: 1, image: null, slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, border: { color: "#aac8ff", width: 2 } },
      text: { font: "dialogue", color: "#ffffff", size: 26, line_spacing: 0 },
      sounds: { hover: null, click: null },
    },
  },
  save_slots: { thumbnail: "off", layout: "list", columns: 1 },
  transitions: { scene_fade_ms: 0, color: "#000000" },
  strings: {
    menu: { new_game: "New Game", continue: "Continue", load: "Load", settings: "Settings", quit: "Quit", resume: "Resume", save: "Save", backlog: "Backlog", title: "Title", back: "Back", empty_slot: "— empty —" },
    quick: { backlog: "Backlog", skip: "Skip", auto: "Auto", save: "Save", load: "Load", quicksave: "Q.Save", quickload: "Q.Load", settings: "Settings" },
    headings: { pause: "Paused", save_game: "Save game", load_game: "Load game", settings: "Settings", backlog: "Backlog", the_end: "The End" },
    settings: { text_speed: "Text speed", auto_advance: "Auto-advance", auto_delay: "Auto delay", skip_unread: "Skip unread", music_volume: "Music volume", sound_volume: "Sound volume", text_speed_unit: "chars/s", auto_delay_unit: "s", decimal_separator: "." },
    toasts: { quick_saved: "Quick saved", nothing_to_load: "Nothing to load", loaded_quick_save: "Loaded quick save", no_saved_game: "No saved game yet", saved_slot: "Saved to slot {slot}", empty_slot: "Slot {slot} is empty" },
    title: { subtitle: "VN-Maker" },
    hints: { backlog: "Up/Down or wheel to scroll; Esc/right-click to go back", save: "Click a slot; wheel to scroll; Esc/right-click to go back", load: "Click a saved slot; wheel to scroll; Esc/right-click to go back", settings: "Click or drag a slider, wheel or Left/Right to adjust; Esc/right-click to go back", end: "Click or press Enter to return to the title" },
  },
};

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function deepMerge(base: any, override: any): any {
  if (override === undefined) return clone(base);
  if (override === null) return null;
  if (Array.isArray(base) || Array.isArray(override)) return clone(override);
  if (typeof base === "object" && base !== null && typeof override === "object") {
    const out: Record<string, unknown> = { ...clone(base) };
    for (const key of Object.keys(override)) {
      out[key] = deepMerge((base as Record<string, unknown>)[key], override[key]);
    }
    return out;
  }
  return clone(override);
}

export function getPath(value: any, path: string): any {
  return path.split(".").reduce((current, key) => current?.[key], value);
}

export function setPath(value: any, path: string, next: any): any {
  const keys = path.split(".");
  const root = clone(value);
  let current = root;
  keys.slice(0, -1).forEach((key) => {
    if (typeof current[key] !== "object" || current[key] === null) current[key] = {};
    current = current[key];
  });
  current[keys[keys.length - 1]] = next;
  return root;
}

export function defaultAt(path: string): any {
  return clone(getPath(DEFAULT_THEME, path));
}

export function themeForEditing(theme: Theme | null): Theme {
  return theme ? deepMerge(DEFAULT_THEME, theme) : clone(DEFAULT_THEME);
}

export function isDefault(path: string, value: any): boolean {
  return structuredClone(value) === structuredClone(defaultAt(path));
}
