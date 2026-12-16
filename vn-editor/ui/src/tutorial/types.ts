export const TUTORIAL_STEP_IDS = [
  "change_line",
  "add_choice",
  "swap_background",
  "change_box_colour",
  "move_quick_bar",
  "apply_style",
  "press_play",
  "export_web",
] as const;

export type TutorialStepId = (typeof TUTORIAL_STEP_IDS)[number];

export const TUTORIAL_ACTION_STEPS: TutorialStepId[] = ["apply_style", "press_play", "export_web"];

export interface TutorialQuickBarPlacement {
  positioning: unknown;
  position: string | null;
  align: string | null;
  margin: number | null;
}

export interface TutorialBaseline {
  change_line: { text: string };
  add_choice: { options: number };
  swap_background: { asset: string };
  change_box_colour: { color: string };
  move_quick_bar: TutorialQuickBarPlacement;
}

export interface TutorialStyleFloor {
  box_color?: string | null;
  quick_bar?: TutorialQuickBarPlacement | null;
}

export interface TutorialInfo {
  available: boolean;
  reason?: string | null;
  source_hash: string;
  working_project: string | null;
  baseline: TutorialBaseline | null;
  completed: TutorialStepId[];
  locale_variant: "en" | "ru";
  style_floor: TutorialStyleFloor;
}

export interface TutorialApi {
  tutorialInfo(locale?: string): Promise<TutorialInfo>;
  tutorialStart(locale?: string): Promise<import("../api/types").ProjectSnapshot>;
  tutorialReset(locale?: string): Promise<import("../api/types").ProjectSnapshot>;
  tutorialSetProgress(completed: TutorialStepId[], styleFloor: TutorialStyleFloor): Promise<void>;
  exampleOpen(): Promise<import("../api/types").ProjectSnapshot>;
}

export function tutorialApi(api: unknown): TutorialApi | null {
  const candidate = api as Partial<TutorialApi> | null;
  if (
    candidate &&
    typeof candidate.tutorialInfo === "function" &&
    typeof candidate.tutorialStart === "function" &&
    typeof candidate.tutorialReset === "function" &&
    typeof candidate.tutorialSetProgress === "function" &&
    typeof candidate.exampleOpen === "function"
  ) {
    return candidate as TutorialApi;
  }
  return null;
}

export function isActionStep(step: TutorialStepId): boolean {
  return TUTORIAL_ACTION_STEPS.includes(step);
}

export function normalizeTutorialPath(path: string | null | undefined): string | null {
  if (!path) return null;
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.length > 0 ? trimmed : path;
}

export function isTutorialProjectPath(current: string | null, info: TutorialInfo | null): boolean {
  if (!info?.available || !info.working_project || !current) return false;
  return normalizeTutorialPath(current) === normalizeTutorialPath(info.working_project);
}
