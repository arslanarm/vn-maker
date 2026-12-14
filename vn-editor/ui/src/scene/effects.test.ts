import { describe, expect, it } from "vitest";
import { DEFAULT_THEME } from "../theme/defaults";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import { createStep, stepKindKey, stepSummary } from "./model";

const project: Project = {
  meta: { format_version: 6, title: "T", game_id: "t", start_scene: "s", variables: [] },
  characters: {},
  scenes: {},
};
const scene: Scene = {
  id: "s",
  title: "S",
  graph_pos: { x: 0, y: 0 },
  steps: [],
  exit: { type: "end" },
};

describe("scene effect and insert step models", () => {
  it("creates and labels all three new step types", () => {
    expect(stepKindKey("scene_effect")).toBe("step.scene_effect");
    expect(stepKindKey("insert_show")).toBe("step.insert_show");
    expect(stepKindKey("insert_hide")).toBe("step.insert_hide");

    const effect = createStep("scene_effect", project, scene);
    expect(effect).toMatchObject({ type: "scene_effect" });
    expect(stepSummary(effect)).toBe("no effect changes");

    const show = createStep("insert_show", project, scene);
    expect(show).toMatchObject({
      type: "insert_show",
      insert: "insert",
      position: { x: 0.5, y: 0.43 },
      width: 0.24,
      style: "default",
      z: 0,
    });
    expect(stepSummary(show)).toBe("insert · default");
    const hide = createStep("insert_hide", project, scene);
    expect(hide).toMatchObject({ type: "insert_hide", insert: "insert" });
    expect(stepSummary(hide)).toBe("insert");
  });

  it("summarises the changed effect fields", () => {
    expect(
      stepSummary({
        type: "scene_effect",
        id: "e",
        blur: 8,
        dim: 0.25,
        tint: "#204060",
        tint_strength: 0.15,
        desaturate: 0.5,
      }),
    ).toBe("blur 8 · dim 0.25 · tint #204060 · desat 0.5");
  });

  it("ships default and plain insert styles in the default theme", () => {
    const styles = (DEFAULT_THEME as { inserts?: { styles?: Record<string, unknown> } }).inserts?.styles ?? {};
    expect(Object.keys(styles)).toEqual(expect.arrayContaining(["default", "plain"]));
  });
});
