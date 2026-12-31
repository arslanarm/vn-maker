import { expressionLabel } from "./expressionLabel";
import { stepEffect, type EffectKind } from "../visual/effectTarget";
import { assetDisplayName } from "../project/assetNames";
import type { Step } from "../gen/Step";
import type { Exit } from "../gen/Exit";
import { sceneTargets } from "./targets";

export type Moment = {
  index: number;
  start: number;
  end: number;
  stepIds: string[];
  waits: boolean;
  exitChoice?: number;
  exitOnly?: boolean;
};

export function isWaitStep(step: Step): boolean {
  return step.type === "line" || step.type === "choice" || step.type === "hotspots";
}

export function groupMoments(steps: Step[]): Moment[] {
  const moments: Moment[] = [];
  let start = 0;
  const push = (end: number, waits: boolean) => {
    moments.push({
      index: moments.length,
      start,
      end,
      stepIds: steps.slice(start, end + 1).map((s) => s.id),
      waits,
    });
    start = end + 1;
  };
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (isWaitStep(step)) push(i, true);
    else if (step.type === "jump") push(i, false);
  }
  if (start < steps.length) push(steps.length - 1, false);
  return moments;
}

export function groupSceneMoments(steps: Step[], exit: import("../gen/Scene").Scene["exit"]): Moment[] {
  const moments = groupMoments(steps);
  if (exit.type !== "choice") return moments;
  const exitMoment = (index: number): Moment => ({
    index, start: steps.length, end: steps.length - 1, stepIds: [], waits: true,
    exitChoice: exit.options.length, exitOnly: true,
  });
  if (moments.length === 0) return [exitMoment(0)];
  const last = moments[moments.length - 1];
  const lastStep = steps[steps.length - 1];
  if (!last.waits && lastStep?.type !== "jump") {
    moments[moments.length - 1] = { ...last, waits: true, exitChoice: exit.options.length };
    return moments;
  }
  moments.push(exitMoment(moments.length));
  return moments;
}

export function momentForStep(moments: Moment[], stepIndex: number): number {
  if (moments.length === 0 || stepIndex < 0) return -1;
  const found = moments.findIndex((m) => stepIndex >= m.start && stepIndex <= m.end);
  if (found >= 0) return found;
  return stepIndex >= moments[moments.length - 1].end ? moments.length - 1 : -1;
}

export function stepForMoment(moments: Moment[], momentIndex: number): number {
  if (moments.length === 0) return 0;
  const clamped = Math.min(Math.max(0, momentIndex), moments.length - 1);
  return Math.max(0, moments[clamped].end);
}

/** The selected moment is the choice the scene ends with: the stage shows
 * its answers (one past the last step). An end choice of its own moment is
 * selected by `exitSelected`; one that shares the last moment is shown with it. */
export function showsExitChoice(moments: Moment[], stepIndex: number, exitSelected: boolean): boolean {
  const last = moments[moments.length - 1];
  if (!last?.exitChoice) return false;
  if (last.exitOnly) return exitSelected;
  return momentForStep(moments, stepIndex) === moments.length - 1;
}

/** The step that shows a scene's first moment as its card does: the moment's
 * last step (its line or choice), not the background set before it (QA F3). */
export function firstMomentStep(scene: { steps: Step[]; exit: import("../gen/Scene").Scene["exit"] }): number {
  return stepForMoment(groupSceneMoments(scene.steps, scene.exit), 0);
}

/**
 * Where Play starts for the selected moment: the moment's first step, so the
 * whole moment plays, and its 1-based number for the label. The scene start
 * (`stepId: null`) for the first moment, an end choice of its own, a scene
 * without steps or an index outside the scene; `moment` is null when the label
 * has no moment to name.
 */
export function playStart(
  scene: { steps: Step[]; exit: import("../gen/Scene").Scene["exit"] },
  stepIndex: number,
  exitSelected: boolean,
): { stepId: string | null; moment: number | null } {
  const moments = groupSceneMoments(scene.steps, scene.exit);
  if (scene.steps.length === 0 || moments.length === 0) return { stepId: null, moment: null };
  if (exitSelected && moments[moments.length - 1]?.exitOnly) return { stepId: null, moment: null };
  if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex >= scene.steps.length) return { stepId: null, moment: null };
  const index = momentForStep(moments, stepIndex);
  const moment = moments[index];
  if (!moment || moment.exitOnly) return { stepId: null, moment: null };
  return { stepId: index === 0 ? null : scene.steps[moment.start]?.id ?? null, moment: index + 1 };
}

export function momentPreviewStep(moments: Moment[], momentIndex: number): number {
  return stepForMoment(moments, momentIndex);
}

export interface NewMomentPlacement {
  /** Index in `scene.steps` where the new step goes (the same as the insert). */
  index: number;
  /** 1-based moment it stands after, when it follows one. */
  after?: number;
  /** 1-based closing choice moment it stands before. */
  beforeChoice?: number;
}

/** Where a new moment from the menu goes, and how to say it in words. A
 * waiting step marks the inserted place (every new-moment type is one). */
export function newMomentPlacement(
  steps: Step[],
  exit: Exit,
  slot: number,
): NewMomentPlacement {
  const moments = groupSceneMoments(steps, exit);
  const index =
    slot <= 0 ? 0 : Math.min(steps.length, (moments[slot - 1]?.end ?? steps.length - 1) + 1);
  const probe = [...steps];
  probe.splice(index, 0, { id: "__new_moment__", type: "hotspots", complete: "manual" } as Step);
  const after = groupSceneMoments(probe, exit);
  const mine = momentForStep(after, index);
  const next = after[mine + 1];
  if (next?.exitOnly && next.exitChoice) return { index, beforeChoice: moments.length };
  // The number is the badge of the card it was asked for on, also when the new
  // step joins that card (the scene's last steps wait for nothing).
  const cards = moments.length - (moments[moments.length - 1]?.exitOnly ? 1 : 0);
  const chosen = Math.min(slot, cards);
  return chosen > 0 ? { index, after: chosen } : { index };
}

/** `step` / `effect`: the chip opens that step's effect on the stage (frame 08). */
export type MomentChip = { kind: string; label: string; step?: number; effect?: EffectKind };

export function cleanAssetName(path: string | null | undefined): string {
  if (!path) return "";
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.[^.]+$/, "");
}

export function characterName(project: { characters?: Record<string, { display_name?: string }> }, id: string | null | undefined): string {
  if (!id) return "";
  return project.characters?.[id]?.display_name || id;
}

export function momentChips(moment: Moment, steps: Step[], translate: (key: any, vars?: Record<string, string | number>) => string, project?: { characters?: Record<string, { display_name?: string }> }): MomentChip[] {
  const chips: MomentChip[] = [];
  // Who is already on the stage, and how they look.
  const shown = new Map<string, string>();
  for (const step of steps.slice(0, moment.start)) {
    if (step.type === "show") shown.set(step.character, step.expression);
    else if (step.type === "hide") shown.delete(step.character);
  }
  for (let at = moment.start; at <= moment.end && at < steps.length; at += 1) {
    const step = steps[at];
    const count = chips.length;
    const was = step.type === "show" ? { shown: shown.has(step.character), expression: shown.get(step.character) } : { shown: false };
    if (step.type === "background") chips.push({ kind: "background", label: "" });
    else if (step.type === "show") {
      const name = characterName(project ?? {}, step.character);
      const before = shown.get(step.character);
      shown.set(step.character, step.expression);
      if (before === undefined) chips.push({ kind: "show", label: `+ ${name}` });
      else if (before !== step.expression) chips.push({ kind: "face", label: `${name}, ${expressionLabel(step.expression)}` });
      else chips.push({ kind: "move", label: name });
    } else if (step.type === "hide") {
      shown.delete(step.character);
      chips.push({ kind: "hide", label: `− ${characterName(project ?? {}, step.character)}` });
    } else if (step.type === "music") chips.push({ kind: "music", label: "" });
    else if (step.type === "sound") chips.push({ kind: "sound", label: (step.asset ? assetDisplayName(step.asset) : "") || translate("step.sound") });
    else if (step.type === "choice") chips.push({ kind: "choice", label: translate("step.choice") });
    else if (step.type === "jump") chips.push({ kind: "jump", label: translate("step.jump") });
    else if (step.type === "camera") chips.push({ kind: "camera", label: translate("step.camera") });
    else if (step.type === "insert_show" || step.type === "insert_hide") chips.push({ kind: "insert", label: translate("step.insert_show") });
    else if (step.type === "set") chips.push({ kind: "set", label: translate("step.set") });
    else if (step.type === "scene_effect") chips.push({ kind: "effect", label: translate("step.scene_effect") });
    else if (step.type === "camera_shake") chips.push({ kind: "effect", label: translate("step.camera_shake") });
    else if (step.type === "hotspots") chips.push({ kind: "hotspots", label: translate("step.hotspots") });
    const effect = stepEffect(step, was);
    if (effect && chips.length > count) Object.assign(chips[chips.length - 1], { step: at, effect });
  }
  return chips;
}

/** Sounds played in the moment, by name. A card shows them as ♪ even when it
 * has no room for chips. */
export function momentSounds(moment: Moment, steps: Step[]): string[] {
  return steps
    .slice(moment.start, moment.end + 1)
    .flatMap((step) => (step.type === "sound" ? [assetDisplayName(step.asset)] : []));
}

/** `♪` for one sound, `♪2` for two. */
export function soundBadge(count: number): string {
  return count > 1 ? `♪${count}` : "♪";
}

export function momentThumbnail(moment: Moment, steps: Step[]) {
  let background: string | null = null;
  for (let i = 0; i <= Math.min(moment.end, steps.length - 1); i += 1) {
    const step = steps[i];
    if (step.type === "background") background = step.asset;
  }
  const wait = moment.exitOnly ? undefined : steps[moment.end];
  return {
    background,
    waiting: moment.exitChoice ? "choice" : wait?.type ?? null,
    src: null as string | null,
    key: moment.stepIds.join("|"),
  };
}

export function momentMusicLane(steps: Step[], sceneId: string) {
  let current: string | null = null;
  let from = -1;
  const lanes: { asset: string; from: number; to: number }[] = [];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (step.type !== "music") continue;
    if (step.asset === null) {
      if (current && from >= 0) lanes.push({ asset: current, from, to: i });
      current = null;
      from = -1;
      continue;
    }
    if (current !== step.asset) {
      if (current && from >= 0) lanes.push({ asset: current, from, to: i - 1 });
      current = step.asset;
      from = i;
    }
  }
  if (from >= 0 && current) lanes.push({ asset: current, from, to: steps.length - 1 });
  return lanes.map((lane) => ({
    ...lane,
    label: assetDisplayName(lane.asset),
    key: `${sceneId}:${lane.asset}:${lane.from}`,
  }));
}

export function nextSceneTargets(scene: { steps: Step[]; exit: import("../gen/Scene").Scene["exit"] }): string[] {
  return [...new Set(sceneTargets(scene as any))];
}

/** Where the story can go after a scene, and which answers lead there. A
 * scene reached only through some answers names them; one reached anyway (the
 * scene's own ending, a jump, a hotspot) names none (QA F21). */
export interface NextScene {
  scene: string;
  /** The words of the answers that lead there; empty: not only through answers. */
  answers: string[];
}

const ANSWER_LETTERS = 24;
/** An answer's words without formatting, shortened for the strip's footer. */
export function shortAnswer(text: string): string {
  const plain = text.replace(/\{[^{}]*\}/g, "").replace(/\s+/g, " ").trim();
  return plain.length > ANSWER_LETTERS ? `${plain.slice(0, ANSWER_LETTERS - 1).trimEnd()}…` : plain;
}

export function nextScenes(scene: { steps: Step[]; exit: import("../gen/Scene").Scene["exit"] }): NextScene[] {
  const found = new Map<string, { answers: string[]; anyway: boolean }>();
  const add = (to: string, answer: string | null) => {
    const entry = found.get(to) ?? { answers: [], anyway: false };
    if (answer === null) entry.anyway = true;
    else if (!entry.answers.includes(answer)) entry.answers.push(answer);
    found.set(to, entry);
  };
  for (const step of scene.steps) {
    if (step.type === "choice") {
      for (const option of step.options) {
        if (typeof option.then === "object" && option.then !== null && "goto" in option.then) add(option.then.goto, shortAnswer(option.label));
      }
    } else for (const to of sceneTargets({ steps: [step], exit: { type: "end" } } as never)) add(to, null);
  }
  if (scene.exit.type === "choice") for (const option of scene.exit.options) add(option.target, shortAnswer(option.text));
  else for (const to of sceneTargets({ steps: [], exit: scene.exit } as never)) add(to, null);
  return [...found].map(([to, entry]) => ({ scene: to, answers: entry.anyway ? [] : entry.answers }));
}

/** One way the scene's end leads: a scene, or the end of the story (null),
 * with the answers that lead there (empty: not chosen by an answer). With
 * conditions deciding, `when` is the way's condition and `otherwise` marks the
 * way taken when none holds. */
export interface EndingWay {
  scene: string | null;
  answers: string[];
  when?: import("../gen/Condition").Condition;
  otherwise?: boolean;
}

/** What the strip's footer says the scene's real end does (QA P2-1):
 * - `end`: the story ends here;
 * - `goes`: it goes on to one scene (the scene's "Go to scene", or a last
 *   jump that always happens);
 * - `answers`: the answers decide (the last step is a choice that leaves the
 *   scene, or the scene ends with a choice); answers that go on here lead to
 *   the scene's own ending;
 * - `conditions`: flags decide (a branch, or a last jump with a condition).
 * `earlier`: scenes a step before the end can leave for (a choice in the
 * middle, a jump, a hotspot); never shown as where the story goes. */
export interface StripEnding {
  kind: "end" | "goes" | "answers" | "conditions";
  ways: EndingWay[];
  earlier: NextScene[];
}

type EndingScene = { steps: Step[]; exit: import("../gen/Scene").Scene["exit"] };

function addWay(ways: EndingWay[], scene: string | null, answer: string | null) {
  let way = ways.find((item) => item.scene === scene && !item.when && !item.otherwise);
  if (!way) {
    way = { scene, answers: [] };
    ways.push(way);
  }
  if (answer !== null && !way.answers.includes(answer)) way.answers.push(answer);
}

/** The scene's own ending (its `exit`), as ways. */
function exitEnding(exit: EndingScene["exit"]): Pick<StripEnding, "kind" | "ways"> {
  if (exit.type === "goto") return { kind: "goes", ways: [{ scene: exit.scene, answers: [] }] };
  if (exit.type === "choice") {
    const ways: EndingWay[] = [];
    for (const option of exit.options) addWay(ways, option.target, shortAnswer(option.text));
    return { kind: "answers", ways };
  }
  if (exit.type === "branch") {
    const ways: EndingWay[] = exit.cases.map((item) => ({ scene: item.target, answers: [], when: item.condition }));
    ways.push({ scene: exit.default, answers: [], otherwise: true });
    return { kind: "conditions", ways };
  }
  return { kind: "end", ways: [] };
}

const leaves = (then: unknown): then is { goto: string } => typeof then === "object" && then !== null && "goto" in then;

export function stripEnding(scene: EndingScene): StripEnding {
  const steps = scene.steps;
  const last = steps[steps.length - 1];
  const own = exitEnding(scene.exit);
  let ending: Pick<StripEnding, "kind" | "ways"> = own;
  let used = steps.length;
  if (last?.type === "jump") {
    used = steps.length - 1;
    if (!last.when || last.when.all.length === 0) ending = { kind: "goes", ways: [{ scene: last.to, answers: [] }] };
    else {
      // The jump happens when its condition holds; otherwise the scene's own ending.
      const ways: EndingWay[] = [{ scene: last.to, answers: [], when: last.when }];
      if (own.kind === "end" || own.kind === "goes") ways.push({ scene: own.ways[0]?.scene ?? null, answers: [], otherwise: true });
      else ways.push(...own.ways);
      ending = { kind: "conditions", ways };
    }
  } else if (last?.type === "choice" && last.options.some((option) => leaves(option.then))) {
    used = steps.length - 1;
    const ways: EndingWay[] = [];
    const goOn: string[] = [];
    for (const option of last.options) {
      const answer = shortAnswer(option.label);
      if (leaves(option.then)) addWay(ways, option.then.goto, answer);
      else goOn.push(answer);
    }
    // Answers that go on here reach the scene's own ending.
    if (goOn.length) {
      if (own.kind === "end") for (const answer of goOn) addWay(ways, null, answer);
      else if (own.kind === "goes") for (const answer of goOn) addWay(ways, own.ways[0].scene, answer);
      else ways.push(...own.ways);
    }
    ending = { kind: "answers", ways };
  }
  // A scene the end reaches anyway needs no second button.
  const anyway = new Set(ending.ways.filter((way) => way.answers.length === 0 && !way.when && !way.otherwise).map((way) => way.scene));
  const earlier = nextScenes({ steps: steps.slice(0, used), exit: { type: "end" } }).filter((item) => !anyway.has(item.scene));
  return { ...ending, earlier };
}

/** Where a line goes when the author clicks the ghost dialogue box of the
 * moment that shows `stepIndex` (QA P2-9), or null when that moment has no
 * room for one: it already waits on a line, its answers or its hotspots. A
 * moment that ends in a jump gets the line before the jump. */
export function ghostLineAt(steps: Step[], exit: import("../gen/Scene").Scene["exit"], stepIndex: number): number | null {
  const moments = groupSceneMoments(steps, exit);
  if (moments.length === 0) return 0;
  const at = momentForStep(moments, stepIndex);
  const moment = moments[at];
  if (!moment || moment.waits || moment.exitChoice) return null;
  if (moment.exitOnly) return null;
  return steps[moment.end]?.type === "jump" ? moment.end : moment.end + 1;
}
