// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import { useEditor } from "../store";
import { StagePanel } from "./StagePanel";
import { useStage } from "./stageSession";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("the stage shelf", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setCurrentLocale("en");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    useStage.setState({ shelfTab: "pictures" });
    useEditor.setState({
      snapshot: {
        project: {
          meta: { format_version: 9, title: "T", game_id: "t", start_scene: "s", variables: [] },
          characters: {},
          scenes: { s: { id: "s", steps: [], exit: { type: "end" } } },
        },
        theme: null,
        screens: null,
        assets: [{ path: "assets/images/kai_wave.png", kind: "image", bytes: 10 }],
        issues: [],
      },
      // Undo took back the character this sprite selection points at.
      visualSelectedId: "game.sprite.kai_wave",
    } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    useEditor.setState({ visualSelectedId: null } as never);
    useStage.setState({ shelfTab: "pictures" });
  });

  it("stays on the tab the author picked when a gone selection is cleared (stage-drops F7)", () => {
    act(() => root.render(createElement(StagePanel, { sceneId: "s", stepIndex: 0 })));
    const checked = () => host.querySelector('[data-testid=stage-shelf] [role=radio][aria-checked=true]')?.textContent;
    expect(checked()).toBe("Pictures");
    const characters = Array.from(host.querySelectorAll<HTMLElement>("[role=radio]")).find((radio) => radio.textContent === "Characters")!;
    act(() => characters.click());
    expect(checked()).toBe("Characters");
    expect(host.textContent).toContain("Nothing here yet.");

    // The stage finds the sprite gone and drops the selection: another shelf takes its place.
    act(() => useEditor.getState().setVisualSelectedId(null));
    expect(checked()).toBe("Characters");
    expect(host.textContent).toContain("Nothing here yet.");
    expect(host.textContent).not.toContain("kai_wave");
  });

  it("names pictures as the Library does (#w3djrmeg)", () => {
    act(() => useEditor.setState({ visualSelectedId: null } as never));
    act(() => root.render(createElement(StagePanel, { sceneId: "s", stepIndex: 0 })));
    const tile = host.querySelector('[data-shelf-item="picture:assets/images/kai_wave.png"]');
    expect(tile?.textContent).toContain("kai wave");
    expect(host.textContent).not.toContain("kai_wave");
  });
});
