// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { FixTarget } from "../gen/FixTarget";
import { useEditor } from "../store";
import { navigateToTarget, targetIsFixable } from "./navigate";
import { targetActionLabel } from "../problems/present";

// Exhaustive by type: a new `kind` in gen/FixTarget.ts fails `tsc` here until it
// gets a sample (and so a handler and label check below).
const samples: { [K in FixTarget["kind"]]: Extract<FixTarget, { kind: K }> } = {
  story_field: { kind: "story_field", sceneId: "s", stepIndex: 1, field: "text" },
  story_scene: { kind: "story_scene", sceneId: "s" },
  theme_field: { kind: "theme_field", path: "dialogue.box.color" },
  theme_reset: { kind: "theme_reset" },
  screens_field: { kind: "screens_field", path: "help[0].title" },
  screens_element: { kind: "screens_element", elementId: "help.title" },
  asset: { kind: "asset", assetPath: "assets/images/a.png" },
  project_field: { kind: "project_field", field: "start_scene" },
  export_target: { kind: "export_target", target: "web", action: "build_templates" },
  project_folder: { kind: "project_folder" },
  none: { kind: "none", reason: "global" },
};

describe("FixTarget navigator guard", () => {
  const original = useEditor.getState();
  afterEach(() => { useEditor.setState(original, true); });
  it("handles every FixTarget kind and has en/ru labels", () => {
    const tabs: string[] = []; const scenes: string[] = [];
    useEditor.setState({
      setTab: (t: string) => { tabs.push(t); },
      openSceneInEditor: (id: string) => { scenes.push(id); },
      selectScene: (id: string) => { scenes.push(id); },
    } as any);
    for (const kind of Object.keys(samples) as FixTarget["kind"][]) {
      const target: FixTarget = samples[kind];
      expect(target.kind).toBe(kind);
      expect(targetActionLabel(target, "en").length).toBeGreaterThan(0);
      expect(targetActionLabel(target, "ru").length).toBeGreaterThan(0);
      expect(targetActionLabel(target, "en")).not.toBe(targetActionLabel(target, "ru"));
      expect(targetIsFixable(target)).toBe(kind !== "none");
      expect(navigateToTarget(target, { keepTab: true })).toBe(kind !== "none");
    }
    expect(tabs).toEqual([]);
    expect(scenes).toEqual([]);
    navigateToTarget(samples.story_field, {}); navigateToTarget(samples.asset, {}); navigateToTarget(samples.project_field, {}); navigateToTarget(samples.export_target, {}); navigateToTarget(samples.theme_reset, {}); navigateToTarget(samples.project_folder, {});
    expect(scenes).toContain("s");
    expect(useEditor.getState().requestedAsset).toBe("assets/images/a.png");
    expect(useEditor.getState().requestedExportTarget).toBe("web");
    expect(tabs).toContain("library"); expect(tabs).toContain("project"); expect(tabs).toContain("export"); expect(tabs).toContain("theme");
    expect(useEditor.getState().requestedProjectField).toBe("start_scene");
    expect(useEditor.getState().requestedThemeReset).toBe(true);
  });
});

describe("a fix that opens a Screens element keeps it selected (QA P2-4)", () => {
  const original = useEditor.getState();
  afterEach(() => { useEditor.setState(original, true); });
  for (const from of ["scenes", "problems"] as const) {
    it(`from ${from}`, () => {
      useEditor.setState({ tab: from, visualSelectedId: "game.choice.0" });
      navigateToTarget({ kind: "screens_element", elementId: "help.title" });
      expect(useEditor.getState().tab).toBe("theme");
      expect(useEditor.getState().visualSelectedId).toBe("help.title");
      useEditor.setState({ tab: from, visualSelectedId: "game.choice.0" });
      navigateToTarget({ kind: "screens_field", path: "help[0].title", elementId: "help.title" });
      expect(useEditor.getState().visualSelectedId).toBe("help.title");
    });
  }
});
