import type { Condition } from "../gen/Condition";
import type { Effect } from "../gen/Effect";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import { slugify, uniqueSlug } from "../project/slug";

export function isValidVariableId(id: string): boolean {
  return /^[a-z0-9_]+$/.test(id);
}

export function isWindowsReservedName(name: string): boolean {
  const lower = name.toLowerCase();
  if (["con", "prn", "aux", "nul"].includes(lower)) return true;
  return /^(com|lpt)[1-9]$/.test(lower);
}

export function isValidGameId(id: string): boolean {
  return isValidVariableId(id) && !isWindowsReservedName(id);
}

export type VariableLookup = { meta: { variables: Variable[] } };

/** Artist-facing variable label: trimmed display name, or the stable id. */
export function variableLabel(project: VariableLookup, id: string): string {
  const variable = project.meta.variables.find((item) => item.id === id);
  const name = variable?.name?.trim();
  return name ? name : id;
}

/** A new variable's id, made from the name the artist typed in any language:
 * transliterated, never starting with a digit, unique in the project. */
export function variableIdFromName(name: string, variables: Variable[]): string {
  const slug = slugify(name, "variable");
  return uniqueSlug(/^[0-9]/.test(slug) ? `variable_${slug}` : slug, variables.map((variable) => variable.id));
}

export function variableDefault(kind: VariableKind): boolean | number | string {
  if (kind === "bool") return false;
  if (kind === "int") return 0;
  return "";
}

function mapCondition(
  condition: Condition | null | undefined,
  from: string,
  to: string,
): Condition | null | undefined {
  if (!condition) return condition;
  return {
    all: condition.all.map((comparison) =>
      comparison.variable === from ? { ...comparison, variable: to } : comparison,
    ),
  };
}

function mapEffects(effects: Effect[] | undefined, from: string, to: string): Effect[] | undefined {
  return effects?.map((effect) =>
    effect.variable === from ? { ...effect, variable: to } : effect,
  );
}

function mapStep(step: Step, from: string, to: string): { step: Step; count: number } {
  let count = 0;
  switch (step.type) {
    case "set":
      if (step.variable === from) {
        count += 1;
        return { step: { ...step, variable: to }, count };
      }
      return { step, count };
    case "jump": {
      const condition = mapCondition(step.when, from, to);
      count += condition?.all.filter((item) => item.variable === to).length ?? 0;
      return { step: { ...step, when: condition }, count };
    }
    case "choice": {
      const options = step.options.map((option) => {
        const condition = mapCondition(option.condition, from, to);
        count += condition?.all.filter((item) => item.variable === to).length ?? 0;
        const effects = mapEffects(option.effects, from, to);
        count += effects?.filter((effect) => effect.variable === to).length ?? 0;
        return { ...option, condition, effects };
      });
      return { step: { ...step, options }, count };
    }
    default:
      return { step, count };
  }
}

export function countVariableReferences(project: Project, id: string): number {
  return renameVariableInProject(project, id, id).count;
}

export function renameVariableInProject(
  project: Project,
  from: string,
  to: string,
): { project: Project; count: number } {
  let count = 0;
  const scenes = Object.fromEntries(
    Object.entries(project.scenes).map(([sceneId, scene]) => {
      const steps = scene.steps.map((step) => {
        const result = mapStep(step, from, to);
        count += result.count;
        return result.step;
      });
      let exit = scene.exit;
      if (exit.type === "choice") {
        exit = {
          ...exit,
          options: exit.options.map((option) => {
            const condition = mapCondition(option.condition, from, to);
            count += condition?.all.filter((item) => item.variable === to).length ?? 0;
            const effects = mapEffects(option.effects, from, to);
            count += effects?.filter((effect) => effect.variable === to).length ?? 0;
            return { ...option, condition, effects };
          }),
        };
      } else if (exit.type === "branch") {
        exit = {
          ...exit,
          cases: exit.cases.map((branchCase) => {
            const condition = mapCondition(branchCase.condition, from, to) ?? { all: [] };
            count += condition.all.filter((item) => item.variable === to).length;
            return { ...branchCase, condition };
          }),
        };
      }
      return [sceneId, { ...scene, steps, exit }];
    }),
  );
  return {
    project: { ...project, meta: { ...project.meta }, scenes },
    count,
  };
}

export function withRenamedVariable(project: Project, from: string, to: string): Project {
  const renamed = renameVariableInProject(project, from, to).project;
  return {
    ...renamed,
    meta: {
      ...renamed.meta,
      variables: renamed.meta.variables.map((variable) =>
        variable.id === from ? { ...variable, id: to } : variable,
      ),
    },
  };
}

export function normalizeDefault(kind: VariableKind, value: boolean | number | string): boolean | number | string {
  if (kind === "bool") return typeof value === "boolean" ? value : value === "true";
  if (kind === "int") {
    const number = typeof value === "number" ? value : Number(value);
    const truncated = Math.trunc(number);
    return Number.isFinite(number) && Number.isSafeInteger(truncated) ? truncated : 0;
  }
  return String(value);
}
