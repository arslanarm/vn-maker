// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditor } from "../store";
import type { EditorApi } from "../api/types";
import { AssetsScreen } from "./AssetsScreen";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("AssetsScreen native import", () => {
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
          meta: { format_version: 8, title: "T", game_id: "t", start_scene: "s", variables: [] },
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

  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.trim() === label) as HTMLButtonElement | undefined;

  async function render() {
    await act(async () => {
      root.render(createElement(AssetsScreen));
    });
  }

  it("uses one native picker and imports the chosen files, with no browser file input", async () => {
    pickImportFiles.mockResolvedValue(["/tmp/qa/a.png", "/tmp/qa/b.png"]);
    await render();
    await act(async () => button("Import…")!.click());
    expect(container.querySelector('input[type="file"]')).toBeNull();
    await act(async () => button("Choose files…")!.click());
    expect(pickImportFiles).toHaveBeenCalledTimes(1);
    expect(pickImportFiles).toHaveBeenCalledWith("image");
    expect(container.textContent).toContain("a.png, b.png");

    await act(async () => button("Import")!.click());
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
    await act(async () => button("Import…")!.click());
    await act(async () => button("Import")!.click());
    expect(pickImportFiles).toHaveBeenCalledTimes(1);
    expect(assetsImport).toHaveBeenCalledWith({
      kind: "image",
      sources: [{ kind: "path", path: "/tmp/qa/only.png" }],
    });
  });
});
