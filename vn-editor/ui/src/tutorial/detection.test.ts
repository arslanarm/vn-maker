import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { completedSteps, defaultTutorialBaseline, detectSnapshotSteps, styleFloorAfterApply, withAction } from "./detection";
import type { TutorialBaseline, TutorialStepId } from "./types";

const baseline: TutorialBaseline = {
  ...defaultTutorialBaseline(),
  change_line: { text: "Rewrite me" },
  add_choice: { options: 2 },
  swap_background: { asset: "assets/images/bg_rooftop.png" },
  change_box_colour: { color: "#2a1420" },
  move_quick_bar: { positioning: null, position: "box_bottom", align: "center", margin: 8 },
};

function project(overrides: { text?: string; options?: number; asset?: string } = {}): Project {
  return {
    meta: { format_version: 7, title: "Tutorial", game_id: "tutorial", start_scene: "welcome", variables: [] },
    characters: {},
    scenes: {
      welcome: {
        id: "welcome",
        title: "Welcome",
        graph_pos: { x: 0, y: 0 },
        steps: [
          { type: "background", id: "bg", asset: overrides.asset ?? "assets/images/bg_rooftop.png" },
          { type: "line", id: "intro_line", text: overrides.text ?? "Rewrite me" },
        ],
        exit: { type: "goto", to: "workshop" },
      },
      workshop: {
        id: "workshop",
        title: "Workshop",
        graph_pos: { x: 0, y: 0 },
        steps: [
          {
            type: "choice",
            id: "branch",
            options: Array.from({ length: overrides.options ?? 2 }, (_, index) => ({
              label: `Option ${index + 1}`,
              then: "continue",
            })),
          },
        ],
        exit: { type: "end" },
      },
    },
  } as unknown as Project;
}

function input(extra: Partial<Parameters<typeof completedSteps>[0]> = {}) {
  return {
    project: project(),
    theme: { dialogue: { box: { color: "#2a1420" } }, quick_bar: { position: "box_bottom", align: "center", margin: 8 } },
    issues: [],
    baseline,
    styleFloor: {},
    previous: [] as TutorialStepId[],
    ...extra,
  };
}

describe("tutorial detection", () => {
  it("detects all four snapshot edits from project and merged theme", () => {
    const done = completedSteps(input({
      project: project({ text: "  My line  ", options: 3, asset: "assets/images/bg_hallway.png" }),
      theme: { dialogue: { box: { color: "#ff00aa" } }, quick_bar: { positioning: { anchor: "top_center", offset: { x: 0, y: 80 } }, position: "box_bottom", align: "center", margin: 8 } },
    }));
    expect(done).toEqual(["change_line", "add_choice", "swap_background", "change_box_colour", "move_quick_bar"]);
    expect(completedSteps(input())).toEqual([]);
    // Whitespace-trimmed text equal to baseline is not an edit.
    expect(completedSteps(input({ project: project({ text: "  Rewrite me " }) }))).toEqual([]);
  });

  it("does not tick invalid choice edits or unchanged background", () => {
    const withIssue = input({
      project: project({ options: 3 }),
      issues: [{ kind: "scene", severity: "error", scope: "project", scene: "workshop", step: 0, field: "steps[0].options[2].label", message: "bad" } as never],
    });
    expect(detectSnapshotSteps(withIssue).add_choice).toBe(false);
    expect(completedSteps(input({ project: project({ asset: "assets/images/other.png" }) }))).toEqual(["swap_background"]);
  });

  it("style_floor: Apply alone does not tick box colour; a manual edit after Apply does; undo unchecks", () => {
    const afterStyle = { dialogue: { box: { color: "#fffaf0" } }, quick_bar: { position: "box_bottom", align: "center", margin: 8 } };
    const floor = styleFloorAfterApply({}, { dialogue: { box: { color: "#2a1420" } } }, afterStyle);
    expect(floor.box_color).toBe("#fffaf0");
    expect(detectSnapshotSteps(input({ theme: afterStyle, styleFloor: floor })).change_box_colour).toBe(false);
    const manual = { ...afterStyle, dialogue: { box: { color: "#112233" } } };
    expect(detectSnapshotSteps(input({ theme: manual, styleFloor: floor })).change_box_colour).toBe(true);
    expect(detectSnapshotSteps(input({ theme: { ...afterStyle, dialogue: { box: { color: "#2a1420" } } }, styleFloor: floor })).change_box_colour).toBe(false);
    // A style that did not change box colour keeps the previous floor (manual edit stays ticked).
    const floor2 = styleFloorAfterApply(floor, manual, { ...manual, dialogue: { box: { color: "#112233" } } });
    expect(floor2.box_color).toBe("#fffaf0");
    expect(detectSnapshotSteps(input({ theme: manual, styleFloor: floor2 })).change_box_colour).toBe(true);
  });

  it("style_floor for quick bar applies only when placement changes", () => {
    const positioned = { quick_bar: { positioning: { anchor: "top_center", offset: { x: 0, y: 80 } }, position: "box_bottom", align: "center", margin: 8 } };
    const floor = styleFloorAfterApply({}, { quick_bar: { position: "box_bottom", align: "center", margin: 8 } }, positioned);
    expect(floor.quick_bar?.positioning).toBeTruthy();
    expect(detectSnapshotSteps(input({ theme: positioned, styleFloor: floor })).move_quick_bar).toBe(false);
    const moved = { quick_bar: { positioning: { anchor: "top_center", offset: { x: 20, y: 80 } }, position: "box_bottom", align: "center", margin: 8 } };
    expect(detectSnapshotSteps(input({ theme: moved, styleFloor: floor })).move_quick_bar).toBe(true);
    expect(styleFloorAfterApply(floor, moved, moved).quick_bar).toEqual(floor.quick_bar);
  });

  it("action steps stay sticky until Reset", () => {
    const previous: TutorialStepId[] = ["apply_style", "press_play", "export_web"];
    expect(completedSteps(input({ previous }))).toEqual(["apply_style", "press_play", "export_web"]);
    expect(withAction([], "press_play")).toEqual(["press_play"]);
    expect(withAction(["press_play"], "apply_style")).toEqual(["apply_style", "press_play"]);
  });
});

describe("a done task stays done (QA M2)", () => {
  it("applying a style after the box colour was changed keeps the box colour ticked", () => {
    const manual = { dialogue: { box: { color: "#ff00aa" } } };
    const t4 = completedSteps(input({ theme: manual }));
    expect(t4).toEqual(["change_box_colour"]);
    // T6: the style brings its own box colour and becomes the new floor.
    const afterStyle = { dialogue: { box: { color: "#fffaf0" } } };
    const floor = styleFloorAfterApply({}, manual, afterStyle);
    expect(detectSnapshotSteps(input({ theme: afterStyle, styleFloor: floor })).change_box_colour).toBe(false);
    const t6 = completedSteps(input({ theme: afterStyle, styleFloor: floor, previous: withAction(t4, "apply_style") }));
    expect(t6).toEqual(["change_box_colour", "apply_style"]);
  });

  it("walking T1 to T8 in order ends with every task done", () => {
    let done: TutorialStepId[] = [];
    const walk = (overrides: Partial<Parameters<typeof input>[0]>) => {
      done = completedSteps(input({ ...overrides, previous: done }));
    };
    walk({ project: project({ text: "Mine" }) });
    walk({ project: project({ options: 3 }) });
    walk({ project: project({ asset: "assets/images/bg_hallway.png" }) });
    walk({ theme: { dialogue: { box: { color: "#ff00aa" } } } });
    walk({ theme: { quick_bar: { positioning: { anchor: "top_center", offset: { x: 0, y: 80 } } } } });
    const afterStyle = { dialogue: { box: { color: "#fffaf0" } } };
    done = withAction(done, "apply_style");
    walk({ theme: afterStyle, styleFloor: styleFloorAfterApply({}, {}, afterStyle) });
    done = withAction(withAction(done, "press_play"), "export_web");
    expect(done).toEqual(["change_line", "add_choice", "swap_background", "change_box_colour", "move_quick_bar", "apply_style", "press_play", "export_web"]);
  });
});
