import init, {
  insert_achievement as wasmInsertAchievement,
  insert_credit_block as wasmInsertCreditBlock,
  insert_credit_page as wasmInsertCreditPage,
  insert_help_row as wasmInsertHelpRow,
  insert_help_section as wasmInsertHelpSection,
  insert_jukebox_track as wasmInsertJukeboxTrack,
  insert_menu_chrome_decoration as wasmInsertMenuChromeDecoration,
  insert_quick_button as wasmInsertQuickButton,
  insert_splash as wasmInsertSplash,
  insert_title_button as wasmInsertTitleButton,
  insert_title_decoration as wasmInsertTitleDecoration,
  visual_elements as wasmVisualElements,
} from "../wasm/vn_core_wasm.js";
import type { Screens } from "../gen/Screens";
import type { ScreensInsertion } from "../gen/ScreensInsertion";
import type { ThemeInsertion } from "../gen/ThemeInsertion";
import type { Theme } from "../api/types";
import type { EditorState } from "../state/editor";
import { t } from "../i18n";

export type PaletteSupportedKind =
  | "splash"
  | "help_section"
  | "help_row"
  | "credit_page"
  | "credit_block"
  | "jukebox_track"
  | "achievement"
  | "title_button"
  | "quick_button"
  | "title_decoration"
  | "menu_chrome_decoration";

export type PaletteUnsupportedKind =
  | "custom_element"
  | "new_screen"
  | "nvl"
  | "per_screen_element";

export const UNSUPPORTED_PALETTE_KINDS: PaletteUnsupportedKind[] = [
  "custom_element",
  "new_screen",
  "nvl",
  "per_screen_element",
];

export const TITLE_BUTTON_ACTIONS = [
  "new_game",
  "continue",
  "load",
  "settings",
  "extras",
  "help",
  "credits",
  "quit",
] as const;

export const QUICK_BUTTON_ACTIONS = [
  "back",
  "backlog",
  "skip",
  "auto",
  "save",
  "load",
  "quicksave",
  "quickload",
  "settings",
  "show_hotspots",
  "hint",
] as const;

export const MENU_SCREENS = new Set(["settings", "save", "load", "pause", "backlog", "help", "extras"]);

export function paletteKindsForScreen(screen: string): PaletteSupportedKind[] {
  switch (screen) {
    case "title":
      return ["title_decoration", "title_button"];
    case "splash":
      return ["splash"];
    case "help":
      return ["help_section", "help_row", "menu_chrome_decoration"];
    case "extras":
      return ["credit_page", "credit_block", "jukebox_track", "achievement", "menu_chrome_decoration"];
    case "game":
      return ["quick_button"];
    case "settings":
    case "save":
    case "load":
    case "pause":
    case "backlog":
      return ["menu_chrome_decoration"];
    default:
      return [];
  }
}

export function actionsForKind(kind: "title_button" | "quick_button"): readonly string[] {
  return kind === "title_button" ? TITLE_BUTTON_ACTIONS : QUICK_BUTTON_ACTIONS;
}

export function defaultPaletteAction(kind: "title_button" | "quick_button", theme: Theme | null): string {
  const actions = actionsForKind(kind);
  const buttons = (
    (theme as unknown as Record<string, { buttons?: Array<{ action?: string; show?: boolean }> }> | null)?.[
      kind === "title_button" ? "title" : "quick_bar"
    ]?.buttons ?? []
  );
  const byAction = new Map(buttons.map((button) => [button.action, button.show]));
  return actions.find((action) => !byAction.get(action)) ?? actions[0];
}

export interface PaletteInsertRequest {
  kind: PaletteSupportedKind;
  theme: Theme | null;
  screens: Screens | null;
  action?: string;
  asset?: string;
}

export interface PaletteInsertion {
  target: "theme" | "screens";
  value: Theme | Screens;
  item_id: string | null;
  element_id: string;
  editor_path: string;
  created: boolean;
  changed: boolean;
}

interface PaletteWasmState {
  ready: Promise<unknown> | null;
}

const paletteWasm: PaletteWasmState = { ready: null };

async function ensurePaletteWasm(): Promise<void> {
  if (!paletteWasm.ready) paletteWasm.ready = init();
  await paletteWasm.ready;
}

function parseWasm<T>(text: string): T {
  const value = JSON.parse(text) as T | { error?: unknown };
  if (value && typeof value === "object" && !Array.isArray(value) && "error" in value) {
    throw new Error(String((value as { error: unknown }).error));
  }
  return value as T;
}

function fromScreens(raw: string): PaletteInsertion {
  const result = parseWasm<ScreensInsertion>(raw);
  return {
    target: "screens",
    value: result.value,
    item_id: result.item_id,
    element_id: result.element_id,
    editor_path: result.editor_path,
    created: result.created,
    changed: result.changed,
  };
}

function fromTheme(raw: string): PaletteInsertion {
  const result = parseWasm<ThemeInsertion>(raw);
  return {
    target: "theme",
    value: result.value as unknown as Theme,
    item_id: result.item_id,
    element_id: result.element_id,
    editor_path: result.editor_path,
    created: result.created,
    changed: result.changed,
  };
}

export async function insertPaletteEntry(request: PaletteInsertRequest): Promise<PaletteInsertion> {
  await ensurePaletteWasm();
  const themeJson = JSON.stringify(request.theme ?? null);
  const screensJson = JSON.stringify(request.screens ?? null);
  switch (request.kind) {
    case "splash":
      return fromScreens(wasmInsertSplash(screensJson));
    case "help_section":
      return fromScreens(wasmInsertHelpSection(screensJson));
    case "help_row": {
      const count = request.screens?.help?.length ?? 0;
      if (count === 0) throw new Error(t("visual.addHelpRowNeedsSection"));
      return fromScreens(wasmInsertHelpRow(screensJson, count - 1));
    }
    case "credit_page":
      return fromScreens(wasmInsertCreditPage(screensJson));
    case "credit_block": {
      const count = request.screens?.credits?.length ?? 0;
      if (count === 0) throw new Error(t("visual.addCreditBlockNeedsPage"));
      return fromScreens(wasmInsertCreditBlock(screensJson, count - 1));
    }
    case "jukebox_track": {
      if (!request.asset || !request.asset.trim()) throw new Error(t("visual.pickAudioFirst"));
      return fromScreens(wasmInsertJukeboxTrack(screensJson, request.asset));
    }
    case "achievement":
      return fromScreens(wasmInsertAchievement(screensJson));
    case "title_button":
      if (!TITLE_BUTTON_ACTIONS.includes(request.action as (typeof TITLE_BUTTON_ACTIONS)[number])) {
        throw new Error(t("visual.addFailed", { message: `unknown title action ${request.action ?? ""}` }));
      }
      return fromTheme(wasmInsertTitleButton(themeJson, request.action ?? ""));
    case "quick_button":
      if (!QUICK_BUTTON_ACTIONS.includes(request.action as (typeof QUICK_BUTTON_ACTIONS)[number])) {
        throw new Error(t("visual.addFailed", { message: `unknown quick action ${request.action ?? ""}` }));
      }
      return fromTheme(wasmInsertQuickButton(themeJson, request.action ?? ""));
    case "title_decoration":
      return fromTheme(wasmInsertTitleDecoration(themeJson));
    case "menu_chrome_decoration":
      return fromTheme(wasmInsertMenuChromeDecoration(themeJson));
  }
}

export function visualElementsJson(theme: Theme | null, screens: Screens | null): string {
  return wasmVisualElements(JSON.stringify(theme ?? null), JSON.stringify(screens ?? null));
}

export interface PaletteStore {
  getState(): Pick<
    EditorState,
    | "snapshot"
    | "historyRevision"
    | "updateTheme"
    | "setScreens"
    | "setVisualEditMode"
    | "setVisualSelectedId"
  >;
  setState(
    partial: Partial<
      Pick<
        EditorState,
        "tab" | "requestedScreensField" | "requestedThemeField" | "notice" | "historyRevision"
      >
    >,
  ): void;
}

export function paletteFocusField(kind: PaletteSupportedKind, editorPath: string): string {
  return kind === "achievement" ? `${editorPath}.condition` : editorPath;
}

export function applyPaletteInsertion(
  store: PaletteStore,
  insertion: PaletteInsertion,
  kind: PaletteSupportedKind,
): boolean {
  const before = store.getState();
  if (!before.snapshot) return false;
  if (insertion.changed) {
    if (insertion.target === "theme") before.updateTheme(insertion.value as Theme);
    else before.setScreens(insertion.value as Screens);
  }
  const after = store.getState();
  if (!after.snapshot) return false;
  after.setVisualEditMode(true);
  after.setVisualSelectedId(insertion.element_id);
  const field = paletteFocusField(kind, insertion.editor_path);
  store.setState({
    tab: "theme",
    ...(insertion.target === "screens"
      ? { requestedScreensField: field, requestedThemeField: null }
      : { requestedThemeField: field, requestedScreensField: null }),
    notice: insertion.changed ? t("visual.elementAdded") : null,
    ...(insertion.target === "theme" && insertion.changed
      ? { historyRevision: after.historyRevision + 1 }
      : {}),
  });
  return true;
}
