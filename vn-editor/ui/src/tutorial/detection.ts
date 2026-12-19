import type { Project } from "../gen/Project";
import type { Issue } from "../gen/Issue";
import type { Theme } from "../api/types";
import { DEFAULT_THEME, themeForEditing } from "../theme/defaults";
import {
  TUTORIAL_STEP_IDS,
  type TutorialBaseline,
  type TutorialQuickBarPlacement,
  type TutorialStepId,
  type TutorialStyleFloor,
} from "./types";

export interface TutorialSnapshotInput {
  project: Project;
  theme: Theme | null;
  issues: Issue[];
  baseline: TutorialBaseline;
  styleFloor: TutorialStyleFloor;
  previous: TutorialStepId[];
}

export function quickBarPlacement(theme: Theme | null | undefined): TutorialQuickBarPlacement {
  const merged = themeForEditing(theme ?? null);
  const quick = (merged.quick_bar ?? {}) as Record<string, unknown>;
  return {
    positioning: quick.positioning ?? null,
    position: typeof quick.position === "string" ? quick.position : null,
    align: typeof quick.align === "string" ? quick.align : null,
    margin: typeof quick.margin === "number" ? quick.margin : null,
  };
}

export function placementSignature(placement: TutorialQuickBarPlacement | null | undefined): string {
  if (!placement) return "null";
  return JSON.stringify({
    positioning: placement.positioning ?? null,
    position: placement.position ?? null,
    align: placement.align ?? null,
    margin: placement.margin ?? null,
  });
}

export function boxColor(theme: Theme | null | undefined): string {
  const merged = themeForEditing(theme ?? null);
  return String(merged.dialogue?.box?.color ?? "");
}

export function samePlacement(
  a: TutorialQuickBarPlacement | null | undefined,
  b: TutorialQuickBarPlacement | null | undefined,
): boolean {
  return placementSignature(a) === placementSignature(b);
}

export function detectSnapshotSteps(input: TutorialSnapshotInput): Record<TutorialStepId, boolean> {
  const { project, theme, issues, baseline, styleFloor } = input;
  const scenes = project.scenes ?? {};
  const welcome = scenes["welcome"] as { steps?: Array<Record<string, any>> } | undefined;
  const workshop = scenes["workshop"] as { steps?: Array<Record<string, any>> } | undefined;
  const line = welcome?.steps?.find((step) => step.id === "intro_line" && step.type === "line");
  const background = welcome?.steps?.find((step) => step.id === "bg" && step.type === "background");
  const choiceIndex = workshop?.steps?.findIndex((step) => step.id === "branch" && step.type === "choice") ?? -1;
  const choice = choiceIndex >= 0 ? workshop?.steps?.[choiceIndex] : undefined;
  const choiceErrors = issues.some(
    (issue) => issue.severity === "error" && issue.scene === "workshop" && (issue.step == null || issue.step === choiceIndex),
  );
  const merged = themeForEditing(theme ?? null);
  const color = boxColor(merged);
  const baselineColor = baseline.change_box_colour.color;
  const floorColor = styleFloor.box_color;
  const placement = quickBarPlacement(merged);
  const defaultQuick = (DEFAULT_THEME.quick_bar ?? {}) as Record<string, unknown>;
  const rawBaseline = baseline.move_quick_bar;
  const baselinePlacement: TutorialQuickBarPlacement = {
    positioning: rawBaseline.positioning ?? null,
    position: rawBaseline.position ?? (typeof defaultQuick.position === "string" ? defaultQuick.position : null),
    align: rawBaseline.align ?? (typeof defaultQuick.align === "string" ? defaultQuick.align : null),
    margin: rawBaseline.margin ?? (typeof defaultQuick.margin === "number" ? defaultQuick.margin : null),
  };
  const floorPlacement = styleFloor.quick_bar ?? null;
  const previous = new Set(input.previous ?? []);
  return {
    change_line: Boolean(line) && String(line?.text ?? "").trim() !== baseline.change_line.text.trim(),
    add_choice:
      Boolean(choice) &&
      !choiceErrors &&
      Array.isArray(choice?.options) &&
      choice.options.length > baseline.add_choice.options,
    swap_background: Boolean(background) && String(background?.asset ?? "") !== baseline.swap_background.asset,
    change_box_colour:
      color !== baselineColor && (floorColor == null || color !== floorColor),
    move_quick_bar:
      !samePlacement(placement, baselinePlacement) &&
      (floorPlacement == null || !samePlacement(placement, floorPlacement)),
    apply_style: previous.has("apply_style"),
    press_play: previous.has("press_play"),
    export_web: previous.has("export_web"),
  };
}

/** A task once done stays done (QA M2): applying a style changes the box
 * colour back, but the author did change it. Only Reset clears progress. */
export function completedSteps(input: TutorialSnapshotInput): TutorialStepId[] {
  const detected = detectSnapshotSteps(input);
  const previous = new Set(input.previous ?? []);
  return TUTORIAL_STEP_IDS.filter((id) => detected[id] || previous.has(id));
}

export function sameProgress(a: TutorialStepId[], b: TutorialStepId[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export function withAction(completed: TutorialStepId[], step: TutorialStepId): TutorialStepId[] {
  if (completed.includes(step)) return completed;
  return TUTORIAL_STEP_IDS.filter((id) => id === step || completed.includes(id));
}

/** Update style_floor after a successful Styles Apply; unchanged fields keep their floor. */
export function styleFloorAfterApply(
  floor: TutorialStyleFloor | null | undefined,
  beforeTheme: Theme | null | undefined,
  afterTheme: Theme | null | undefined,
): TutorialStyleFloor {
  const next: TutorialStyleFloor = { ...(floor ?? {}) };
  const beforeColor = boxColor(beforeTheme);
  const afterColor = boxColor(afterTheme);
  if (beforeColor !== afterColor) next.box_color = afterColor;
  const beforeQuick = quickBarPlacement(beforeTheme);
  const afterQuick = quickBarPlacement(afterTheme);
  if (!samePlacement(beforeQuick, afterQuick)) next.quick_bar = afterQuick;
  return next;
}

export function defaultTutorialBaseline(): TutorialBaseline {
  return {
    change_line: { text: "" },
    add_choice: { options: 2 },
    swap_background: { asset: "assets/images/bg_rooftop.png" },
    change_box_colour: { color: String(DEFAULT_THEME.dialogue?.box?.color ?? "") },
    move_quick_bar: quickBarPlacement(null),
  };
}
