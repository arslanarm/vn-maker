import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import type { Theme } from "../api/types";
import type { Screens } from "../gen/Screens";
import { getLocale, t } from "../i18n";
import type { MessageKey } from "../i18n";
import { settingFor } from "../theme/settingsCatalog";
import { stepKindKey } from "../scene/model";
import { groupSceneMoments, momentForStep } from "../scene/moments";
import { groupForPath } from "../theme/groups";
import { visualElementLabel } from "../visual/elementLabel";
import type { VisualElementInfo } from "../visual/types";

export interface ExpressionReference {
  scene: string;
  title: string;
  step: number;
  /** The moment card's number on the strip (1-based), as the artist sees it. */
  moment: number;
  type: Step["type"];
}

/** The strip's moment number (1-based) of a step. */
export function momentNumber(scene: Project["scenes"][string], stepIndex: number): number {
  const moments = groupSceneMoments(scene.steps, scene.exit);
  return Math.max(0, momentForStep(moments, stepIndex)) + 1;
}

/** Scene steps that show this character with this expression. */
export function expressionReferences(
  project: Project,
  characterId: string,
  expression: string,
): ExpressionReference[] {
  const refs: ExpressionReference[] = [];
  for (const [sceneId, scene] of Object.entries(project.scenes)) {
    const seen = new Set<string>();
    const add = (index: number, type: Step["type"]) => {
      const key = `${index}:${type}`;
      if (seen.has(key)) return;
      seen.add(key);
      refs.push({ scene: sceneId, title: scene.title, step: index + 1, moment: momentNumber(scene, index), type });
    };
    scene.steps.forEach((step, index) => {
      const direct = expressionStepType(step, characterId, expression);
      if (direct) add(index, direct);
      collectNestedExpressionSteps(step, index, characterId, expression, add, new Set());
    });
  }
  return refs;
}

function expressionStepType(step: Step, characterId: string, expression: string): Step["type"] | null {
  if (
    (step.type === "show" || step.type === "insert_show") &&
    step.character === characterId &&
    step.expression === expression
  ) {
    return step.type;
  }
  return null;
}

function collectNestedExpressionSteps(
  step: Step,
  topIndex: number,
  characterId: string,
  expression: string,
  add: (index: number, type: Step["type"]) => void,
  visited: Set<unknown>,
): void {
  if (step.type !== "hotspots") return;
  const hotspots = [
    ...(step.hotspots ?? []),
    ...(step.views ?? []).flatMap((view) => view.hotspots ?? []),
  ];
  for (const hotspot of hotspots) {
    if (visited.has(hotspot)) continue;
    visited.add(hotspot);
    const then = hotspot.then as unknown as { examine?: { steps?: Step[] } } | null;
    for (const nested of then?.examine?.steps ?? []) {
      const type = expressionStepType(nested, characterId, expression);
      if (type) add(topIndex, type);
      collectNestedExpressionSteps(nested, topIndex, characterId, expression, add, visited);
    }
  }
}

export type AssetReference =
  | { kind: "character.expression"; character: string; expression: string }
  | { kind: "character.talk"; character: string; expression: string }
  | { kind: "scene"; scene: string; title: string; step: number; moment: number; type: Step["type"] }
  | { kind: "theme"; path: string }
  | { kind: "screens"; path: string };

function walkStrings(value: unknown, path: string, asset: string, out: string[]): void {
  if (typeof value === "string") {
    if (value === asset && path) out.push(path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkStrings(item, `${path}[${index}]`, asset, out));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      walkStrings(child, path ? `${path}.${key}` : key, asset, out);
    }
  }
}

/** Every place an asset path is referenced: characters, scenes, theme and screens. */
export function assetReferences(
  project: Project,
  theme: Theme | null,
  screens: Screens | null,
  asset: string,
): AssetReference[] {
  const refs: AssetReference[] = [];
  for (const [characterId, character] of Object.entries(project.characters)) {
    for (const [expression, path] of Object.entries(character.expressions)) {
      if (path === asset) refs.push({ kind: "character.expression", character: characterId, expression });
    }
    for (const [expression, path] of Object.entries(character.talk ?? {})) {
      if (path === asset) refs.push({ kind: "character.talk", character: characterId, expression });
    }
  }
  for (const [sceneId, scene] of Object.entries(project.scenes)) {
    const seen = new Set<string>();
    const addScene = (stepIndex: number) => {
      const step = scene.steps[stepIndex];
      if (!step) return;
      const key = `${stepIndex}:${step.type}`;
      if (seen.has(key)) return;
      seen.add(key);
      refs.push({ kind: "scene", scene: sceneId, title: scene.title, step: stepIndex + 1, moment: momentNumber(scene, stepIndex), type: step.type });
    };
    const scenePaths: string[] = [];
    walkStrings(scene, "", asset, scenePaths);
    for (const path of scenePaths) {
      const match = /^steps\[(\d+)\]/.exec(path);
      if (match) addScene(Number(match[1]));
    }
    scene.steps.forEach((step, index) => {
      if (
        (step.type === "show" || step.type === "insert_show") &&
        step.character &&
        step.expression &&
        project.characters[step.character]?.expressions[step.expression] === asset
      ) {
        addScene(index);
      }
    });
  }
  if (theme) {
    const paths: string[] = [];
    walkStrings(theme, "", asset, paths);
    for (const path of paths) refs.push({ kind: "theme", path });
  }
  if (screens) {
    const paths: string[] = [];
    walkStrings(screens, "", asset, paths);
    for (const path of paths) refs.push({ kind: "screens", path });
  }
  return refs;
}

export type AssetDeleteStep =
  | { kind: "confirm"; refs: AssetReference[] }
  | { kind: "delete"; force: true };

/** What pressing Delete on an asset does, decided on the **live** editor
 * slices (unsaved edits included), never on the saved project (C2). A used
 * file asks first; once confirmed, or when nothing uses it, the host deletes
 * it with `force` so its own saved-project check can't disagree. */
export function assetDeleteStep(
  live: { project: Project; theme: Theme | null; screens: Screens | null } | null,
  asset: string,
  confirmed: boolean,
): AssetDeleteStep {
  if (!confirmed && live) {
    const refs = assetReferences(live.project, live.theme, live.screens, asset);
    if (refs.length > 0) return { kind: "confirm", refs };
  }
  return { kind: "delete", force: true };
}

export interface RewrittenSlices<TProject, TTheme, TScreens> {
  project: TProject;
  theme: TTheme;
  screens: TScreens;
  replaced: number;
}

function replaceStrings<T>(value: T, from: string, to: string, counter: { count: number }): T {
  if (typeof value === "string") {
    if (value === from) {
      counter.count += 1;
      return to as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceStrings(item, from, to, counter)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] = replaceStrings(child, from, to, counter);
    }
    return out as T;
  }
  return value;
}

/** The asset's credit entry (`meta.assets`, format v10) follows its file on a
 * rename (#itrtuxc5). It is a key, not a reference, so it isn't counted. */
export function moveAssetCredit(project: Project, from: string, to: string): Project {
  const credits = project.meta.assets;
  if (!credits || !(from in credits) || from === to) return project;
  const next: Record<string, NonNullable<typeof credits>[string]> = {};
  for (const [path, credit] of Object.entries(credits)) {
    if (path === from) next[to] = credit;
    else if (path !== to) next[path] = credit;
  }
  return { ...project, meta: { ...project.meta, assets: next } };
}

/** The asset's credit entry goes with a deleted file. */
export function removeAssetCredit(project: Project, path: string): Project {
  const credits = project.meta.assets;
  if (!credits || !(path in credits)) return project;
  const next = { ...credits };
  delete next[path];
  const meta: Project["meta"] = { ...project.meta, assets: next };
  if (Object.keys(next).length === 0) delete meta.assets;
  return { ...project, meta };
}

/** Rewrite one asset path in every reference kind: characters, scenes (incl.
 * nested hotspots), theme and screens. Pure: returns new slices. */
export function rewriteAssetReferences(
  project: Project,
  theme: Theme | null,
  screens: Screens | null,
  from: string,
  to: string,
): RewrittenSlices<Project, Theme | null, Screens | null> {
  if (from === to) {
    return { project, theme, screens, replaced: 0 };
  }
  const counter = { count: 0 };
  const nextProject = moveAssetCredit(replaceStrings(project, from, to, counter), from, to);
  const nextTheme = theme ? replaceStrings(theme, from, to, counter) : theme;
  const nextScreens = screens ? replaceStrings(screens, from, to, counter) : screens;
  return {
    project: nextProject,
    theme: nextTheme,
    screens: nextScreens,
    replaced: counter.count,
  };
}

function screensContext(path: string): string | null {
  const achievement = /^achievements\[(\d+)\]/.exec(path);
  if (achievement) return t("assets.ref.achievement", { number: Number(achievement[1]) + 1 });
  const track = /^jukebox\.tracks\[(\d+)\]/.exec(path);
  if (track) return t("assets.ref.track", { number: Number(track[1]) + 1 });
  const splash = /^splash\[(\d+)\]/.exec(path);
  if (splash) return t("assets.ref.splash", { number: Number(splash[1]) + 1 });
  const help = /^help\[(\d+)\]/.exec(path);
  if (help) return t("assets.ref.helpSection", { number: Number(help[1]) + 1 });
  const credits = /^credits\[(\d+)\]/.exec(path);
  if (credits) return t("assets.ref.creditsPage", { number: Number(credits[1]) + 1 });
  return null;
}

function screensScreen(path: string): string | null {
  if (/^(achievements|jukebox|credits|extras_order)(\.|\[|$)/.test(path)) return t("preview.screen.extras");
  if (/^splash(\.|\[|$)/.test(path)) return t("preview.screen.splash");
  if (/^help(\.|\[|$)/.test(path)) return t("preview.screen.help");
  return null;
}

function readableSettingLabel(path: string, file: "theme" | "screens"): string | null {
  const entry = settingFor(path, file);
  if (!entry) return null;
  const label = getLocale() === "ru" ? entry.label.ru : entry.label.en;
  const owner = entry.owner
    ? visualElementLabel({ id: entry.owner } as VisualElementInfo)
    : null;
  const group = file === "theme" ? groupForPath(entry.path) : null;
  const screen =
    file === "theme"
      ? group
        ? t(`theme.group.${group}` as MessageKey)
        : null
      : screensScreen(path);
  const context = file === "screens" ? screensContext(path) : null;
  return [screen, owner, context, label].filter(Boolean).join(" › ");
}

function lowerFirst(text: string): string {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** A scene in a list: its title. The technical id is said only where the title
 * is not enough to tell it from the others. */
export function sceneOptionLabel(scene: { id: string; title: string }, scenes: { id: string; title: string }[]): string {
  const title = scene.title.trim();
  if (!title) return scene.id;
  const same = scenes.some((other) => other.id !== scene.id && other.title.trim() === title);
  return same ? `${title} (${scene.id})` : title;
}

/** A place in the story named the way the strip does, the same in the
 * Library's "Used:" and in Problems: «Rooftop › момент 3: фон». `what` is
 * left out when only the moment is known. */
export function placeLabel(title: string, sceneId: string, moment: number | null, what?: string | null): string {
  const sceneName = title.trim() || sceneId;
  if (moment === null) return sceneName;
  return `${sceneName} › ${t("problems.moment", { number: moment })}${what ? `: ${what}` : ""}`;
}

/** The lower-case name of a step kind, as "what" in a place label. */
export function stepKindName(type: Step["type"]): string {
  return lowerFirst(t(stepKindKey(type)));
}

export function formatSceneStep(title: string, sceneId: string, moment: number, type: Step["type"]): string {
  return placeLabel(title, sceneId, moment, stepKindName(type));
}

export function formatExpressionReference(ref: ExpressionReference): string {
  return formatSceneStep(ref.title, ref.scene, ref.moment, ref.type);
}

export function formatAssetReference(ref: AssetReference): string {
  switch (ref.kind) {
    case "character.expression":
      return t("assets.ref.characterExpression", { character: ref.character, expression: ref.expression });
    case "character.talk":
      return t("assets.ref.characterTalk", { character: ref.character, expression: ref.expression });
    case "scene":
      return formatSceneStep(ref.title, ref.scene, ref.moment, ref.type);
    case "theme":
      return readableSettingLabel(ref.path, "theme") ?? t("assets.ref.theme", { path: ref.path });
    case "screens":
      return readableSettingLabel(ref.path, "screens") ?? t("assets.ref.screens", { path: ref.path });
  }
}
