// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditor } from "../store";
import type { EditorApi } from "../api/types";
import { LibraryScreen, assetDisplayName, assetSelectionStep } from "./LibraryScreen";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("LibraryScreen native import", () => {
  let container: HTMLDivElement;
  let root: Root;
  let pickImportFiles: ReturnType<typeof vi.fn>;
  let assetsImport: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    pickImportFiles = vi.fn(async () => [] as string[]);
    assetsImport = vi.fn(async (req: any) => ({
      imported: req.sources.map((source: any) => source.path),
      skipped: [],
      errors: [],
    }));
    useEditor.setState({
      snapshot: {
        project: {
          meta: { format_version: 9, title: "T", game_id: "t", start_scene: "s", variables: [] },
          characters: {},
          scenes: {},
        },
        theme: null,
        screens: null,
        assets: [],
        issues: [],
      },
      api: {
        pickImportFiles,
        assetsImport,
        fontCheck: vi.fn(async () => ({ name: "Own", licence: "/tmp/qa/OFL.txt" })),
        assetsList: vi.fn(async () => []),
        assetPreview: vi.fn(async () => null),
      } as unknown as EditorApi,
      infoMock: false,
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const button = (scope: ParentNode, label: string) =>
    Array.from(scope.querySelectorAll("button")).find(
      (item) => item.textContent?.trim() === label,
    ) as HTMLButtonElement | undefined;

  async function render() {
    await act(async () => {
      root.render(createElement(LibraryScreen));
    });
  }

  async function openImportModal() {
    await act(async () => button(container, "Import")!.click());
    await act(async () => button(container, "Import files…")!.click());
    return container.querySelector(".modal") as HTMLElement;
  }

  it("uses one native picker and imports the chosen files, with no browser file input", async () => {
    pickImportFiles.mockResolvedValue(["/tmp/qa/a.png", "/tmp/qa/b.ogg"]);
    await render();
    const modal = await openImportModal();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    await act(async () => button(modal, "Choose files…")!.click());
    expect(pickImportFiles).toHaveBeenCalledTimes(1);
    expect(pickImportFiles).toHaveBeenCalledWith("files");
    expect(Array.from(modal.querySelectorAll("li"), (item) => item.querySelector("span")!.textContent)).toEqual(["a.png", "b.ogg"]);

    await act(async () => button(modal, "Import (2)")!.click());
    expect(pickImportFiles).toHaveBeenCalledTimes(1);
    expect(assetsImport.mock.calls).toEqual([
      [{ kind: "image", sources: [{ kind: "path", path: "/tmp/qa/a.png" }] }],
      [{ kind: "audio", sources: [{ kind: "path", path: "/tmp/qa/b.ogg" }] }],
    ]);
    expect(container.textContent).toContain("Added 2 files.");
  });

  it("takes the licence found next to a font, and shows which", async () => {
    pickImportFiles.mockResolvedValue(["/tmp/qa/Own.ttf"]);
    await render();
    const modal = await openImportModal();
    expect(button(modal, "Import")!.disabled).toBe(true);
    await act(async () => button(modal, "Choose files…")!.click());
    expect(modal.querySelector("li")!.textContent).toContain("Licence: OFL.txt (found next to the font)");
    expect(modal.querySelector('[data-testid="import-licence"]')).toBeNull();
    await act(async () => button(modal, "Import (1)")!.click());
    expect(assetsImport.mock.calls).toEqual([
      [{ kind: "font", sources: [{ kind: "path", path: "/tmp/qa/Own.ttf" }, { kind: "path", path: "/tmp/qa/OFL.txt" }] }],
    ]);
  });
});

describe("Library requested asset (P6 F4)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useEditor.setState({
      snapshot: {
        project: {
          meta: { format_version: 9, title: "T", game_id: "t", start_scene: "s", variables: [] },
          characters: {},
          scenes: {},
        },
        theme: null,
        screens: null,
        assets: [
          { path: "assets/audio/chime.ogg", kind: "audio", bytes: 10 },
          { path: "assets/audio/theme.ogg", kind: "audio", bytes: 20 },
        ],
        issues: [],
      },
      api: {
        assetsList: vi.fn(async () => []),
        assetPreview: vi.fn(async () => null),
      } as unknown as EditorApi,
      infoMock: false,
      requestedAsset: "assets/audio/theme.ogg",
    } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useEditor.setState({ requestedAsset: null } as never);
  });

  it("selects the requested asset, not the first in its section, when Library opens on Characters", async () => {
    await act(async () => {
      root.render(createElement(LibraryScreen));
    });
    const active = container.querySelector(".asset-card.active") as HTMLElement | null;
    expect(active?.dataset.assetPath).toBe("assets/audio/theme.ogg");
    expect(useEditor.getState().requestedAsset ?? null).toBeNull();
  });

  it("the selection step waits for the requested section, then keeps the requested asset", () => {
    const pending = { path: "assets/audio/theme.ogg", section: "music" as const };
    const audio = ["assets/audio/chime.ogg", "assets/audio/theme.ogg"];
    // Same commit as the request: the effect still sees the old section and selection.
    expect(assetSelectionStep({ section: "characters", paths: [], selected: null, pending })).toEqual({ pendingDone: false });
    // Next render: requested section shown.
    expect(assetSelectionStep({ section: "music", paths: audio, selected: "assets/audio/theme.ogg", pending })).toEqual({
      selected: undefined,
      clearCharacter: true,
      pendingDone: true,
    });
    expect(assetSelectionStep({ section: "music", paths: audio, selected: null, pending })).toMatchObject({
      selected: "assets/audio/theme.ogg",
      pendingDone: true,
    });
    // Without a request the section's first asset is the default.
    expect(assetSelectionStep({ section: "music", paths: audio, selected: null, pending: null })).toMatchObject({
      selected: "assets/audio/chime.ogg",
    });
    expect(assetSelectionStep({ section: "characters", paths: [], selected: "x", pending: null })).toMatchObject({ selected: null });
    // A requested asset that is gone falls back to the default and clears the request.
    expect(
      assetSelectionStep({ section: "music", paths: ["assets/audio/chime.ogg"], selected: null, pending }),
    ).toMatchObject({ selected: "assets/audio/chime.ogg", pendingDone: true });
  });
});

describe("assetDisplayName", () => {
  // Same table as `DISPLAY_NAMES` in vn-core/src/credits.rs: Problems name a
  // file the way its Library card does.
  it.each([
    ["assets/images/bg_roof.png", "bg roof"],
    ["assets/images/run.anim.json", "run"],
    ["assets/images/Walk.ANIM.JSON", "Walk"],
    ["assets/audio/door--open_01.ogg", "door open 01"],
    ["assets/images/_edge_.png", "edge"],
    ["assets/audio/.hidden", ".hidden"],
    ["assets/images/___.png", "___.png"],
    ["assets/x", "x"],
    ["assets/images/a.b.png", "a.b"],
  ])("%s → %s", (path, name) => {
    expect(assetDisplayName(path)).toBe(name);
  });
});
