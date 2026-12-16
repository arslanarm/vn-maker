import type { Project } from "../gen/Project";
import type { Theme } from "../api/types";
import type { Screens } from "../gen/Screens";
import { t } from "../i18n";

export interface ExpressionReference {
  scene: string;
  step: number;
  type: string;
}

/** Scene steps that show this character with this expression. */
export function expressionReferences(
  project: Project,
  characterId: string,
  expression: string,
): ExpressionReference[] {
  const refs: ExpressionReference[] = [];
  for (const [sceneId, scene] of Object.entries(project.scenes)) {
    scene.steps.forEach((step, index) => {
      if (step.type === "show" && step.character === characterId && step.expression === expression) {
        refs.push({ scene: sceneId, step: index + 1, type: "show" });
      }
      if (
        step.type === "insert_show" &&
        step.character === characterId &&
        step.expression === expression
      ) {
        refs.push({ scene: sceneId, step: index + 1, type: "insert_show" });
      }
    });
  }
  return refs;
}

export type AssetReference =
  | { kind: "character.expression"; character: string; expression: string }
  | { kind: "character.talk"; character: string; expression: string }
  | { kind: "scene"; scene: string; step: number; type: string }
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
      refs.push({ kind: "scene", scene: sceneId, step: stepIndex + 1, type: step.type });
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

export function formatAssetReference(ref: AssetReference): string {
  switch (ref.kind) {
    case "character.expression":
      return t("assets.ref.characterExpression", { character: ref.character, expression: ref.expression });
    case "character.talk":
      return t("assets.ref.characterTalk", { character: ref.character, expression: ref.expression });
    case "scene":
      return t("assets.ref.scene", { scene: ref.scene, step: ref.step, type: ref.type });
    case "theme":
      return t("assets.ref.theme", { path: ref.path });
    case "screens":
      return t("assets.ref.screens", { path: ref.path });
  }
}
