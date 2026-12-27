// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import { useEditor } from "../store";
import type { EditorApi } from "../api/types";

vi.mock("../rich/rich-text", () => ({
  parseRichText: vi.fn(async () => ({ runs: [], controls: [], plain_text: "", tags: [], diagnostics: [] })),
}));

vi.mock("../scene/visual-state", () => ({
  visualStateAt: vi.fn(async (_project: unknown, scene: string, stepIndex: number) => ({
    scene,
    step: stepIndex,
    visual: { sprites: {}, camera: { zoom: 1, x: 0.5, y: 0.5 } },
    line: { text: `Line ${stepIndex}` },
    choice: [],
    assumed: [],
    finished: false,
  })),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { StepPreview } from "./StepPreview";

const scene: Scene = {
  id: "s",
  title: "S",
  graph_pos: { x: 0, y: 0 },
  steps: [
    { type: "line", id: "l1", text: "One" },
    { type: "line", id: "l2", text: "Two" },
  ],
  exit: { type: "end" },
};

function projectFor(title: string): Project {
  return {
    meta: { format_version: 5, title, game_id: "t", start_scene: "s", variables: [] },
    characters: {},
    scenes: { s: scene },
  };
}

describe("StepPreview", () => {
  let container: HTMLDivElement;
  let root: Root;
  let previewStill: ReturnType<typeof vi.fn>;
  let previewStillCleanup: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    previewStill = vi.fn(async () => ({ url: "/mock-player/index.html?still=1&audio=0", mock: true }));
    previewStillCleanup = vi.fn(async () => undefined);
    useEditor.setState({
      snapshot: { project: projectFor("T"), theme: null, screens: null, assets: [], issues: [] },
      api: { previewStill, previewStillCleanup } as unknown as EditorApi,
      infoMock: true,
      tab: "scenes",
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  async function waitDebounce() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it("sends show_state on step change without rebuilding, and rebuilds once per content window", async () => {
    await act(async () => {
      root.render(createElement(StepPreview, { scene, step: scene.steps[0], stepIndex: 0 }));
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledTimes(1);
    const frame = container.querySelector('iframe[data-testid="preview-frame"]') as HTMLIFrameElement;
    expect(frame).toBeTruthy();
    const post = vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => undefined);
    await act(async () => {
      frame.dispatchEvent(new Event("load"));
      await vi.advanceTimersByTimeAsync(0);
    });

    // Selecting another step: no previewStill call, only show_state.
    await act(async () => {
      root.render(createElement(StepPreview, { scene, step: scene.steps[1] as Step, stepIndex: 1 }));
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "show_state", scene: "s", step: "l2", all_answers: true }), "*");

    // Two rapid content edits in one debounce window: exactly one rebuild call.
    await act(async () => {
      useEditor.setState({ snapshot: { project: projectFor("T1"), theme: null, screens: null, assets: [], issues: [] } });
      useEditor.setState({ snapshot: { project: projectFor("T2"), theme: null, screens: null, assets: [], issues: [] } });
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledTimes(2);
  });

  it("passes the current unsaved screens snapshot to previewStill", async () => {
    const screens = {
      screens_version: 1,
      help: [{ id: "keys", title: "Keys", rows: [{ keys: "H", action: "Hide" }] }],
    };
    useEditor.setState({
      snapshot: { project: projectFor("T"), theme: null, screens, assets: [], issues: [] },
    });
    await act(async () => {
      root.render(createElement(StepPreview, { scene, step: scene.steps[0], stepIndex: 0 }));
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledWith(
      expect.objectContaining({ screens_json: JSON.stringify(screens) }),
    );
  });

  it("carries screens_json on hot-swap and reloads the iframe when screens change", async () => {
    previewStill.mockImplementation(async (req: { generation?: string }) => ({
      url: `/still/${req.generation}/player.html?still=1&audio=0`,
      mock: false,
    }));
    useEditor.setState({ infoMock: false });
    const oldScreens = {
      screens_version: 1,
      help: [{ id: "h", title: "Help", rows: [{ keys: "H", action: "Old help" }] }],
    };
    const newScreens = {
      screens_version: 1,
      help: [{ id: "h", title: "Help", rows: [{ keys: "H", action: "New help" }] }],
    };
    useEditor.setState({
      snapshot: { project: projectFor("T"), theme: null, screens: oldScreens, assets: [], issues: [] },
    });
    await act(async () => {
      root.render(createElement(StepPreview, { scene, step: scene.steps[0], stepIndex: 0 }));
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledTimes(1);
    const first = container.querySelector('iframe[data-testid="preview-frame"]') as HTMLIFrameElement;
    const post = vi.spyOn(first.contentWindow!, "postMessage").mockImplementation(() => undefined);
    await act(async () => {
      first.dispatchEvent(new Event("load"));
      window.dispatchEvent(
        new MessageEvent("message", {
          source: first.contentWindow,
          data: { type: "vn-preview-capabilities", swap_project: true, max_swap_bytes: 8 * 1024 * 1024 },
        }),
      );
      await vi.advanceTimersByTimeAsync(0);
    });

    await act(async () => {
      useEditor.setState({
        snapshot: { project: projectFor("T-edited"), theme: null, screens: oldScreens, assets: [], issues: [] },
      });
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "swap_project",
        screens_json: JSON.stringify(oldScreens),
      }),
      "*",
    );
    expect(first.getAttribute("src")).toContain("/still/");

    await act(async () => {
      useEditor.setState({
        snapshot: { project: projectFor("T-edited"), theme: null, screens: newScreens, assets: [], issues: [] },
      });
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledTimes(2);
    expect(previewStill).toHaveBeenLastCalledWith(
      expect.objectContaining({ screens_json: JSON.stringify(newScreens) }),
    );
    const second = container.querySelector('iframe[data-slot="b"]') as HTMLIFrameElement;
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
  });

  it("swaps the already-loaded preloaded iframe without remounting or reloading it", async () => {
    previewStill.mockImplementation(async (req: { generation?: string }) => ({
      url: `/still/${req.generation}/player.html?still=1&audio=0`,
      mock: false,
    }));
    useEditor.setState({ infoMock: false });
    await act(async () => {
      root.render(createElement(StepPreview, { scene, step: scene.steps[0], stepIndex: 0 }));
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledTimes(1);
    const first = container.querySelector('iframe[data-testid="preview-frame"]') as HTMLIFrameElement;
    expect(first).toBeTruthy();
    await act(async () => {
      first.dispatchEvent(new Event("load"));
      await vi.advanceTimersByTimeAsync(0);
    });

    await act(async () => {
      useEditor.setState({ snapshot: { project: projectFor("T-edited"), theme: null, screens: null, assets: [], issues: [] } });
    });
    await waitDebounce();
    expect(previewStill).toHaveBeenCalledTimes(2);
    const second = container.querySelector('iframe[data-slot="b"]') as HTMLIFrameElement;
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    const sent = vi.spyOn(second.contentWindow!, "postMessage");
    await act(async () => {
      second.dispatchEvent(new Event("load"));
      await vi.advanceTimersByTimeAsync(0);
    });
    // Its player has not drawn yet: the old picture stays, no black flash.
    expect(container.querySelector('iframe[data-testid="preview-frame"]')).toBe(first);
    const asked = sent.mock.calls.map(([message]) => message as { op?: string; seq?: number }).find((message) => message.op === "elements");
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        source: second.contentWindow,
        data: { type: "vn-preview-visual-result", seq: asked!.seq, screen: "game", elements: [] },
      }));
      await vi.advanceTimersByTimeAsync(0);
    });
    // The loaded iframe element is promoted as-is (no new iframe, same src).
    const shown = container.querySelector('iframe[data-testid="preview-frame"]') as HTMLIFrameElement;
    expect(shown).toBe(second);
    expect(shown.getAttribute("src")).toContain("/still/");
    expect(container.querySelectorAll("iframe").length).toBe(1);
    expect(previewStillCleanup).toHaveBeenCalledWith({ keep: [expect.any(String)] });
  });
});
