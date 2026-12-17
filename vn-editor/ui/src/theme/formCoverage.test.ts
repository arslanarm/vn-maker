// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditor } from "../store";
import type { EditorApi } from "../api/types";
import { DEFAULT_THEME, clone, getPath, setPath } from "./defaults";
import { BUTTON_STYLE_ROOTS, OPTIONAL_COLOR_PATHS, OPTIONAL_IMAGE_PATHS } from "./blockForms";
import { flattenTheme } from "./groups";
import { compositeFor } from "./controls";
import themePaths from "./theme-paths.json";
import { initSync, visual_elements as wasmVisualElements } from "../wasm/vn_core_wasm.js";
import { groupForPath } from "./groups";
import { themeTargetPath } from "./issueFields";
import { focusTargetForElement } from "../visual/protocol";
import type { VisualElementInfo } from "../visual/types";

initSync({
  module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm"),
});

/// Documented CLEAN_EXCEPTIONS for additive theme v3 toast fields: their
/// dedicated form arrives in C-editor. Each path is listed explicitly so the
/// exception can be removed pointwise when the form lands.
const TOASTS_CLEAN_EXCEPTIONS: { pattern: RegExp; reason: string }[] = [
  { pattern: /^toasts\.color$/, reason: "toasts style field (theme v3); form arrives in C-editor" },
  { pattern: /^toasts\.background$/, reason: "toasts style field (theme v3); form arrives in C-editor" },
  { pattern: /^toasts\.border_color$/, reason: "toasts style field (theme v3); form arrives in C-editor" },
];

vi.mock("../screens/ScreenPreview", () => ({
  ScreenPreview: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { ThemeScreen } from "../screens/ThemeScreen";

function probeTheme(): Record<string, any> {
  const theme = clone(DEFAULT_THEME);
  const button = clone(theme.menus.button);
  const decoration = {
    image: "assets/probe.png",
    color: "#ffffff",
    anchor: "center",
    position: { x: 0.0, y: 0.0 },
    width: 10.0,
    height: 10.0,
    opacity: 1.0,
    layer: "back",
  };
  theme.screen.icon = "assets/probe.png";
  theme.dialogue.box.image = "assets/probe.png";
  theme.dialogue.name.plate.image = "assets/probe.png";
  theme.dialogue.name.plate.color = "#ffffff";
  theme.dialogue.continue_indicator.image = "assets/probe.png";
  theme.dialogue.typewriter_sound = { path: "assets/probe.ogg", volume: 0.5, every_chars: 2, min_interval_ms: 30 };
  theme.dialogue.adv.continue_indicator.image = "assets/probe.png";
  theme.title.background = "assets/probe.png";
  theme.title.logo = "assets/probe.png";
  theme.title.music = "assets/probe.ogg";
  theme.title.decorations = [decoration];
  theme.menus.background_images = {
    pause: "assets/probe.png", save: "assets/probe.png", load: "assets/probe.png",
    settings: "assets/probe.png", backlog: "assets/probe.png",
  };
  theme.menus.chrome = {
    ...(theme.menus.chrome ?? {}),
    decorations: [{ ...decoration, layer: "front" }],
    watermark: { image: "assets/probe.png", position: { x: 0.5, y: 0.5 }, width: 10.0, opacity: 1.0 },
    side_tab: { label_key: "tab", side: "right", width: 34, style: clone(button) },
    close_button: { style: clone(button), icon: "assets/probe.png", position: { x: 0.9, y: 0.1 }, label_key: "close" },
  };
  theme.quick_bar.drawer.frame.image = "assets/probe.png";
  theme.options = {
    tabs: {
      orientation: "horizontal",
      gap: 12,
      style: clone(button),
      items: [{ id: "toggle", label_key: "options.tab.toggle" }],
    },
    groups: [],
  };
  theme.extras.divider.image = "assets/probe.png";
  theme.extras.achievements.card.image = "assets/probe.png";
  theme.extras.achievements.card.thumb.frame_image = "assets/probe.png";
  theme.hotspots.hover_image = "assets/probe.png";
  theme.hotspots.visited = { ...(theme.hotspots.visited ?? {}), dim: 0, tint: "#ffffff", mark: "assets/probe.png" };
  theme.hotspots.nav_arrows = Object.fromEntries(
    ["left", "right", "up", "down"].map((side) => [
      side,
      { image: "assets/probe.png", hover_image: "assets/probe.png", position: { x: 0, y: 0 }, size: 56, opacity: 1, visible: "auto" },
    ]),
  );
  theme.hotspots.hint_button = {
    ...(theme.hotspots.hint_button ?? {}),
    image: "assets/probe.png",
    hover_image: "assets/probe.png",
    hover: clone(button),
    disabled: clone(button),
  };
  theme.hotspots.progress.background = "#ffffff";
  theme.captions = {
    styles: {
      default: {
        font: "dialogue", size: 32, color: "#ffffff", letter_spacing: 0, line_spacing: 0,
        outline: { color: "#ffffff", width: 1 },
        shadow: { color: "#ffffff", offset_x: 0, offset_y: 2, blur: 2 },
        position: { x: 0.5, y: 0.5 }, max_width: 0.8, max_height: 0.4, align: "center",
        frame: { image: "assets/probe.png", mode: "nine_slice", slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }, padding: { left: 0, top: 0, right: 0, bottom: 0 }, opacity: 1, color: "#ffffff" },
      },
    },
  };
  theme.inserts.styles.plain = {
    ...(theme.inserts.styles.plain ?? {}),
    frame: "assets/probe.png",
    background: "#ffffff",
    shadow: { color: "#ffffff", opacity: 0.5, offset_x: 0, offset_y: 4 },
  };
  return theme;
}

const project = {
  meta: { format_version: 5, title: "Probe", game_id: "probe", start_scene: "s", variables: [] },
  characters: {},
  scenes: {},
};

describe("Design form coverage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const previewStill = vi.fn(async () => ({ url: "/preview", mock: true }));
    useEditor.setState({
      snapshot: { project: project as never, theme: probeTheme(), screens: null, assets: [], issues: [] },
      api: {
        previewStill,
        previewStillCleanup: vi.fn(async () => undefined),
        assetPreview: vi.fn(async () => ""),
      } as unknown as EditorApi,
      infoMock: true,
      path: "probe",
      tab: "theme",
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function renderLegacy() {
    await act(async () => {
      root.render(createElement(ThemeScreen));
    });
    const button = container.querySelector<HTMLButtonElement>('[data-testid="open-legacy-fields"]');
    if (!button) throw new Error("legacy fields view button missing");
    await act(async () => {
      button.click();
    });
  }

  it("renders an image picker or colour control for every core asset/colour path", async () => {
    const theme = probeTheme();
    await renderLegacy();
    const byPath = new Map<string, HTMLElement[]>();
    for (const node of container.querySelectorAll<HTMLElement>("[data-theme-path]")) {
      const key = node.dataset.themePath;
      if (!key) continue;
      const list = byPath.get(key) ?? [];
      list.push(node);
      byPath.set(key, list);
    }
    const hasImage = (path: string) => {
      const decorationRoot = path.match(/^(title\.decorations|menus\.chrome\.decorations)\[\d+\]\.image$/);
      if (decorationRoot) return (byPath.get(decorationRoot[1]) ?? []).some((n) => n.querySelector(".asset-picker-field"));
      if ((byPath.get(path) ?? []).some((n) => n.querySelector(".asset-picker-field"))) return true;
      const buttonRoot = BUTTON_STYLE_ROOTS.find((r) => path.startsWith(`${r}.`));
      if (buttonRoot) return (byPath.get(buttonRoot) ?? []).some((n) => n.querySelector(".asset-picker-field"));
      const insertRoot = path.match(/^(inserts\.styles\.[^.]+)\.frame$/);
      if (insertRoot) return (byPath.get(insertRoot[1]) ?? []).some((n) => n.querySelector(".asset-picker-field"));
      const captionRoot = path.match(/^(captions\.styles\.[^.]+)\./);
      const composite = compositeFor(path, theme);
      if (captionRoot && (byPath.get(captionRoot[1]) ?? []).some((n) => n.querySelector(".asset-picker-field"))) return true;
      if (composite) return (byPath.get(composite.root) ?? []).some((n) => n.querySelector(".asset-picker-field"));
      return false;
    };
    const hasColor = (path: string) => {
      const decorationRoot = path.match(/^(title\.decorations|menus\.chrome\.decorations)\[\d+\]\.color$/);
      if (decorationRoot) return (byPath.get(decorationRoot[1]) ?? []).some((n) => n.querySelector('input[type="color"]'));
      if ((byPath.get(path) ?? []).some((n) => n.querySelector('input[type="color"]'))) return true;
      const buttonRoot = BUTTON_STYLE_ROOTS.find((r) => path.startsWith(`${r}.`));
      if (buttonRoot) return (byPath.get(buttonRoot) ?? []).some((n) => n.querySelector('input[type="color"]'));
      const insertRoot = path.match(/^(inserts\.styles\.[^.]+)\.(?:background|border\.color|shadow\.color)$/);
      if (insertRoot) return (byPath.get(insertRoot[1]) ?? []).some((n) => n.querySelector('input[type="color"]'));
      const captionRoot = path.match(/^(captions\.styles\.[^.]+)\./);
      const composite = compositeFor(path, theme);
      if (captionRoot && (byPath.get(captionRoot[1]) ?? []).some((n) => n.querySelector('input[type="color"]'))) return true;
      if (composite) return (byPath.get(composite.root) ?? []).some((n) => n.querySelector('input[type="color"]'));
      return false;
    };
    const missingImages = themePaths.images.filter(
      (path) => !hasImage(path) && !TOASTS_CLEAN_EXCEPTIONS.some((entry) => entry.pattern.test(path)),
    );
    const missingColors = themePaths.colors.filter(
      (path) => !hasColor(path) && !TOASTS_CLEAN_EXCEPTIONS.some((entry) => entry.pattern.test(path)),
    );
    expect(missingImages).toEqual([]);
    expect(missingColors).toEqual([]);
  });

  it("renders every core asset/colour path missing from the default theme on a clean theme", async () => {
    useEditor.setState({
      snapshot: { project: project as never, theme: null, screens: null, assets: [], issues: [] },
    });
    await renderLegacy();
    const byPath = new Map<string, HTMLElement[]>();
    for (const node of container.querySelectorAll<HTMLElement>("[data-theme-path]")) {
      const key = node.dataset.themePath;
      if (!key) continue;
      const list = byPath.get(key) ?? [];
      list.push(node);
      byPath.set(key, list);
    }
    // Paths whose control only appears after an explicit "Add ..." action are
    // listed here with the reason, so the clean-theme guard stays exact.
    const CLEAN_EXCEPTIONS: { pattern: RegExp; reason: string }[] = [
      {
        pattern: /^menus\.chrome\.(watermark|side_tab|close_button)\./,
        reason: "appears after Add watermark / side tab / close button in ChromeOptionButtons",
      },
      {
        pattern: /^(?:menus\.chrome|title)\.decorations\[\d+\]\./,
        reason: "appears after Add decoration in DecorationList",
      },
      {
        pattern: /^captions\.styles\./,
        reason: "appears after Add default caption style / Add caption frame in HotspotThemeExtras",
      },
      {
        pattern: /^inserts\.styles\.[^.]+\.shadow\.color$/,
        reason: "appears after enabling Shadow on an insert style card",
      },
      {
        pattern: /^dialogue\.typewriter_sound\.path$/,
        reason: "appears after enabling Typewriter sound",
      },
      {
        pattern: /^options\./,
        reason: "custom options layout fields appear after the layout is edited in OptionsEditor",
      },
      {
        pattern: /^hotspots\.nav_arrows\./,
        reason: "appears after adding a navigation arrow in HotspotThemeExtras",
      },
      {
        pattern: /^hotspots\.hint_button\.(hover|disabled)\./,
        reason: "optional hint hover/disabled ButtonStyle appears after Customize style in OptionalStateStyles",
      },
      ...TOASTS_CLEAN_EXCEPTIONS,
    ];
    const allowed = (path: string) => CLEAN_EXCEPTIONS.some((entry) => entry.pattern.test(path));
    const theme = clone(DEFAULT_THEME);
    const defaultPaths = new Set(flattenTheme(theme));
    const hasImage = (path: string) => {
      const decorationRoot = path.match(/^(title\.decorations|menus\.chrome\.decorations)\[\d+\]\.image$/);
      if (decorationRoot) return (byPath.get(decorationRoot[1]) ?? []).some((n) => n.querySelector(".asset-picker-field"));
      if ((byPath.get(path) ?? []).some((n) => n.querySelector(".asset-picker-field"))) return true;
      // ButtonStyle, caption and composite roots own their nested fields; the
      // whole block is checked for an image picker (not each state/path).
      const buttonRoot = BUTTON_STYLE_ROOTS.find((r) => path.startsWith(`${r}.`));
      if (buttonRoot) return (byPath.get(buttonRoot) ?? []).some((n) => n.querySelector(".asset-picker-field"));
      const insertRoot = path.match(/^(inserts\.styles\.[^.]+)\.frame$/);
      if (insertRoot) return (byPath.get(insertRoot[1]) ?? []).some((n) => n.querySelector(".asset-picker-field"));
      const captionRoot = path.match(/^(captions\.styles\.[^.]+)\./);
      const composite = compositeFor(path, theme);
      if (captionRoot && (byPath.get(captionRoot[1]) ?? []).some((n) => n.querySelector(".asset-picker-field"))) return true;
      if (composite) return (byPath.get(composite.root) ?? []).some((n) => n.querySelector(".asset-picker-field"));
      return false;
    };
    const hasColor = (path: string) => {
      const decorationRoot = path.match(/^(title\.decorations|menus\.chrome\.decorations)\[\d+\]\.color$/);
      if (decorationRoot) return (byPath.get(decorationRoot[1]) ?? []).some((n) => n.querySelector('input[type="color"]'));
      if ((byPath.get(path) ?? []).some((n) => n.querySelector('input[type="color"]'))) return true;
      // ButtonStyle, caption, insert and composite roots own nested fields;
      // checking the root block is sufficient for those grouped editors.
      const buttonRoot = BUTTON_STYLE_ROOTS.find((r) => path.startsWith(`${r}.`));
      if (buttonRoot) return (byPath.get(buttonRoot) ?? []).some((n) => n.querySelector('input[type="color"]'));
      const insertRoot = path.match(/^(inserts\.styles\.[^.]+)\.(?:background|border\.color|shadow\.color)$/);
      if (insertRoot) return (byPath.get(insertRoot[1]) ?? []).some((n) => n.querySelector('input[type="color"]'));
      const captionRoot = path.match(/^(captions\.styles\.[^.]+)\./);
      const composite = compositeFor(path, theme);
      if (captionRoot && (byPath.get(captionRoot[1]) ?? []).some((n) => n.querySelector('input[type="color"]'))) return true;
      if (composite) return (byPath.get(composite.root) ?? []).some((n) => n.querySelector('input[type="color"]'));
      return false;
    };
    const missing: string[] = [];
    const matchedExceptions = new Set<RegExp>();
    for (const [kind, paths] of [
      ["image", themePaths.images],
      ["color", themePaths.colors],
    ] as const) {
      for (const path of paths) {
        if (defaultPaths.has(path)) continue;
        const ok = kind === "image" ? hasImage(path) : hasColor(path);
        if (ok) continue;
        const exception = CLEAN_EXCEPTIONS.find((entry) => entry.pattern.test(path));
        if (exception) {
          matchedExceptions.add(exception.pattern);
          continue;
        }
        missing.push(`${kind}: ${path}`);
      }
    }
    expect(missing).toEqual([]);
    // Keep the allow-list honest: no stale regex may linger after a path gains
    // a clean-theme control or leaves the core export.
    for (const entry of CLEAN_EXCEPTIONS) {
      if (!matchedExceptions.has(entry.pattern)) {
        // Exceptions are matched against missing-default paths in both kinds.
        const isToastsEntry = TOASTS_CLEAN_EXCEPTIONS.some(
          (toast) => toast.pattern.source === entry.pattern.source,
        );
        // Toasts colours are in the default theme, so those exceptions are
        // checked against all theme paths; every other exception must still
        // match a path that is missing from the default theme.
        const matchingPaths = [
          ...themePaths.images.map((p) => ["image", p] as const),
          ...themePaths.colors.map((p) => ["color", p] as const),
        ].filter(([, p]) => (isToastsEntry || !defaultPaths.has(p)) && entry.pattern.test(p));
        expect(matchingPaths.length, `stale exception ${entry.pattern} (${entry.reason})`).toBeGreaterThan(0);
      }
    }
  });

  it("resolves every registry theme focus path to a form node or nearest section", async () => {
    await renderLegacy();
    const available = Array.from(container.querySelectorAll<HTMLElement>("[data-theme-path]"))
      .map((node) => node.dataset.themePath ?? "")
      .filter(Boolean);
    const raw = wasmVisualElements(JSON.stringify(DEFAULT_THEME), "null");
    const parsed = JSON.parse(raw) as VisualElementInfo[] | { error?: string };
    if (!Array.isArray(parsed)) throw new Error(raw.slice(0, 400));
    const elements = parsed;
    const missing: string[] = [];
    for (const element of elements) {
      const target = focusTargetForElement(element);
      if (!target || target.kind !== "theme") continue;
      const direct = available.includes(target.path);
      const ancestor = themeTargetPath(target.path, available);
      const group = groupForPath(target.path);
      const section = group
        ? container.querySelector(`details[data-theme-group="${group}"]`)
        : null;
      if (!direct && !ancestor && !section) missing.push(`${element.id} -> ${target.path}`);
    }
    expect(missing).toEqual([]);
  });
});
