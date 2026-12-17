// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditor } from "../store";
import type { EditorApi } from "../api/types";
import { LibraryScreen } from "./LibraryScreen";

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
    pickImportFiles.mockResolvedValue(["/tmp/qa/a.png", "/tmp/qa/b.png"]);
    await render();
    const modal = await openImportModal();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    await act(async () => button(modal, "Choose files…")!.click());
    expect(pickImportFiles).toHaveBeenCalledTimes(1);
    expect(pickImportFiles).toHaveBeenCalledWith("image");
    expect(modal.textContent).toContain("a.png, b.png");

    await act(async () => button(modal, "Import")!.click());
    expect(pickImportFiles).toHaveBeenCalledTimes(1);
    expect(assetsImport).toHaveBeenCalledWith({
      kind: "image",
      sources: [
        { kind: "path", path: "/tmp/qa/a.png" },
        { kind: "path", path: "/tmp/qa/b.png" },
      ],
    });
    expect(container.textContent).toContain("Imported 2; errors 0; skipped 0");
  });

  it("opens exactly one picker when Import is clicked without choosing first, and imports that selection", async () => {
    pickImportFiles.mockResolvedValue(["/tmp/qa/only.png"]);
    await render();
    const modal = await openImportModal();
    await act(async () => button(modal, "Import")!.click());
    expect(pickImportFiles).toHaveBeenCalledTimes(1);
    expect(pickImportFiles).toHaveBeenCalledWith("image");
    expect(assetsImport).toHaveBeenCalledWith({
      kind: "image",
      sources: [{ kind: "path", path: "/tmp/qa/only.png" }],
    });
  });
});
