// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditor } from "../store";
import type { EditorApi } from "../api/types";
import type { Theme } from "../api/types";
import { clone } from "../theme/defaults";
import { getValueAtPath } from "../theme/themeEdit";
import { DEFAULT_THEME } from "../theme/defaults";
import themePaths from "../theme/theme-paths.json";
import { settingFor } from "../theme/settingsCatalog";
import { AllSettingsPanel, assetKind } from "./SettingsPanels";
import { initSync, visual_elements as wasmVisualElements } from "../wasm/vn_core_wasm.js";
import { focusTargetForElement } from "../visual/protocol";
import type { VisualElementInfo } from "../visual/types";
import { allSettingsForFocus } from "../theme/inspector";

initSync({
  module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm"),
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const assets = [
  { path: "assets/other.png", kind: "image", bytes: 1 },
  { path: "assets/other.ogg", kind: "audio", bytes: 1 },
  { path: "assets/probe.png", kind: "image", bytes: 1 },
  { path: "assets/probe.ogg", kind: "audio", bytes: 1 },
];

describe("v2 All settings covers every theme asset and colour path", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useEditor.setState({
      snapshot: { project: project as never, theme: probeTheme(), screens: null, assets: assets as never, issues: [] },
      api: {
        previewStill: vi.fn(async () => ({ url: "/preview", mock: true })),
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

  function concreteOwner(path: string): string {
    let match = path.match(/^captions\.styles\.([^.]+)\./);
    if (match) return `game.caption.${match[1]}`;
    match = path.match(/^inserts\.styles\.([^.]+)\./);
    if (match) return `game.insert.${match[1]}`;
    match = path.match(/^title\.decorations\[(\d+)\]/);
    if (match) return `title.decoration.${match[1]}`;
    match = path.match(/^menus\.chrome\.decorations\[(\d+)\]/);
    if (match) return `menus.chrome.decoration.${match[1]}`;
    return "title.background";
  }

  function groupKey(path: string): string {
    const setting = settingFor(path)!;
    return setting.owner ? `owner:${setting.owner}:${concreteOwner(path)}` : `area:${setting.area}`;
  }

  async function renderPanel(path: string) {
    const state: { theme: Theme } = { theme: probeTheme() };
    const owner = concreteOwner(path);
    function Harness() {
      const [theme, setTheme] = useState<Theme>(state.theme);
      return createElement(AllSettingsPanel, {
        theme,
        screens: null,
        assets: assets as never,
        project: project as never,
        owner,
        focusPath: path,
        onTheme: (next: unknown) => {
          state.theme = next as Theme;
          setTheme(next as Theme);
        },
        onScreens: () => undefined,
      });
    }
    await act(async () => {
      root.render(createElement(Harness));
    });
    return state;
  }

  function rowFor(path: string): HTMLElement {
    const setting = settingFor(path)!;
    const key = setting.join ?? setting.path;
    const row = Array.from(container.querySelectorAll<HTMLElement>("[data-setting-path]")).find((node) => node.dataset.settingPath === key);
    if (!row) throw new Error(`no row for ${path} (${key})`);
    return row;
  }

  async function editColor(path: string, row: HTMLElement, state: { theme: Theme }) {
    const input = row.querySelector<HTMLInputElement>('input[type="color"]');
    if (!input) throw new Error(`no colour control for ${path}`);
    // An empty field shows the colour of another one, edited above: choosing
    // that same colour is no change.
    const color = settingFor(path)!.emptyFrom ? "#654321" : "#123456";
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, color);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(getValueAtPath(state.theme, path), path).toBe(color);
  }

  async function editAsset(path: string, row: HTMLElement, state: { theme: Theme }) {
    const picker = row.querySelector<HTMLElement>(".asset-picker-field");
    if (!picker) throw new Error(`no asset control for ${path}`);
    const open = picker.querySelector<HTMLButtonElement>("button");
    if (!open) throw new Error(`no asset picker button for ${path}`);
    await act(async () => {
      open.click();
    });
    const dialog = row.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error(`no asset dialog for ${path}`);
    const kind = assetKind(settingFor(path)!);
    const target = kind === "image"
      ? dialog.querySelector<HTMLElement>(".asset-picker-tile")
      : dialog.querySelector<HTMLElement>(".asset-modal-list li button");
    if (!target) throw new Error(`no asset option for ${path}`);
    await act(async () => {
      target.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(getValueAtPath(state.theme, path), path).toBe(kind === "image" ? "assets/other.png" : "assets/other.ogg");
  }

  it("shows a control and edits every image and colour path", async () => {
    const missing: string[] = [];
    const groups = new Map<string, { kind: "image" | "colour"; paths: string[] }>();
    for (const path of themePaths.images) {
      const key = `image:${groupKey(path)}`;
      const group = groups.get(key) ?? { kind: "image", paths: [] };
      group.paths.push(path);
      groups.set(key, group);
    }
    for (const path of themePaths.colors) {
      const key = `colour:${groupKey(path)}`;
      const group = groups.get(key) ?? { kind: "colour", paths: [] };
      group.paths.push(path);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      let state: { theme: Theme } | null = null;
      try {
        state = await renderPanel(group.paths[0]);
      } catch (cause) {
        for (const path of group.paths) missing.push(`${group.kind} ${path}: render ${cause instanceof Error ? cause.message : String(cause)}`);
        continue;
      }
      for (const path of group.paths) {
        try {
          const row = rowFor(path);
          if (group.kind === "image") await editAsset(path, row, state);
          else await editColor(path, row, state);
        } catch (cause) {
          missing.push(`${group.kind} ${path}: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
      }
    }
    expect(missing).toEqual([]);
  }, 120_000);

  it("resolves focusTargetForElement to a theme or screens setting that All settings can show", () => {
    const raw = wasmVisualElements(JSON.stringify(DEFAULT_THEME), "null");
    const parsed = JSON.parse(raw) as VisualElementInfo[] | { error?: string };
    if (!Array.isArray(parsed)) throw new Error(raw.slice(0, 400));
    const missing: string[] = [];
    for (const element of parsed) {
      const target = focusTargetForElement(element);
      if (!target) {
        missing.push(`${element.id}: no focus target`);
        continue;
      }
      const setting = settingFor(target.path, target.kind);
      if (!setting) {
        missing.push(`${element.id} -> ${target.path}: no catalog setting`);
        continue;
      }
      if (target.kind === "theme") {
        const reachable = allSettingsForFocus("title.background", target.path).some(
          (item) => item.path === setting.path || (setting.join && item.join === setting.join),
        );
        if (!reachable) missing.push(`${element.id} -> ${target.path}: not in All settings`);
      }
    }
    expect(missing).toEqual([]);
  });
});
