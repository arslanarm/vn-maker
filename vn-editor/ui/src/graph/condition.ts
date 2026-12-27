import type { CompareOp } from "../gen/CompareOp";
import type { Comparison } from "../gen/Comparison";
import type { Condition } from "../gen/Condition";
import { t } from "../i18n";
import { variableLabel, type VariableLookup } from "../variables/variables";

/// Symbols shown to the artist; kept close to maths notation so `trust ≥ 2`
/// reads the same in a scene form and on a graph edge.
export const OP_SYMBOLS: Record<CompareOp, string> = {
  eq: "=",
  ne: "≠",
  lt: "<",
  le: "≤",
  gt: ">",
  ge: "≥",
};

export function formatValue(value: boolean | number | string): string {
  if (typeof value === "boolean") return t(value ? "condition.yes" : "condition.no");
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

export function formatComparison(
  comparison: Comparison,
  project?: VariableLookup,
): string {
  const label = variableLabel(project ?? { meta: { variables: [] } }, comparison.variable);
  // Yes/no reads as the answer itself: "≠ yes" is "= no".
  if (typeof comparison.value === "boolean" && comparison.op === "ne") {
    return `${label} = ${formatValue(!comparison.value)}`;
  }
  return `${label} ${OP_SYMBOLS[comparison.op]} ${formatValue(comparison.value)}`;
}

/// Readable one-line form of a condition. `all: []` means "always true" and
/// therefore has no text.
export function formatCondition(
  condition: Condition | null | undefined,
  project?: VariableLookup,
): string {
  if (!condition || condition.all.length === 0) return "";
  return condition.all
    .map((comparison) => formatComparison(comparison, project))
    .join(` ${t("graph.and")} `);
}

/// Label for a choice edge: option text, then the condition when there is one.
export function choiceLabel(
  text: string | undefined,
  condition: Condition | null | undefined,
  project?: VariableLookup,
): string {
  const conditionText = formatCondition(condition, project);
  const base = text?.trim() || t("graph.choice");
  return conditionText ? `${base} · ${conditionText}` : base;
}

/// Label for a branch case: the condition is the useful part; an unconditional
/// case keeps its index.
export function caseLabel(
  index: number,
  condition: Condition | null | undefined,
  project?: VariableLookup,
): string {
  const conditionText = formatCondition(condition, project);
  const label = t("graph.case", { number: index + 1 });
  return conditionText ? `${label}: ${conditionText}` : label;
}

/// Shorten edge labels on the canvas; the full text stays in the tooltip.
export function truncateLabel(text: string, max = 48): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}
