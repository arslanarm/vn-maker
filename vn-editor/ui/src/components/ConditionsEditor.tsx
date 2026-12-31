import { useRef, useState } from "react";
import type { CompareOp } from "../gen/CompareOp";
import type { Comparison } from "../gen/Comparison";
import type { Condition } from "../gen/Condition";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import { variableDefault, variableIdFromName, variableLabel } from "../variables/variables";
import { Segments } from "../v2/controls";
import { t } from "../i18n";
import { useEditor } from "../store";
import { coerceValue, compareOpsForKind, conditionValueFor, defaultComparison, type Value } from "../scene/model";

export function findVariable(variables: Variable[], id: string): Variable | undefined {
  return variables.find((variable) => variable.id === id);
}

export function variableKindLabel(kind: VariableKind): string {
  return t(kind === "bool" ? "project.kind.bool" : kind === "int" ? "project.kind.int" : "project.kind.text");
}

export function VariableSelect({
  variables,
  value,
  field,
  onChange,
}: {
  variables: Variable[];
  value: string;
  field?: string;
  /** `variable` is passed along because a new one is not in `variables` yet. */
  onChange: (value: string, variable: Variable | undefined) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<VariableKind>("bool");
  const selectRef = useRef<HTMLSelectElement>(null);
  const displayName = name.trim();
  const optionLabel = (variable: Variable) =>
    `${variableLabel({ meta: { variables } }, variable.id)} (${variableKindLabel(variable.kind).toLowerCase()})`;
  const chosen = findVariable(variables, value);

  function close() {
    setName("");
    setCreating(false);
    selectRef.current?.focus();
  }

  function create() {
    const editor = useEditor.getState();
    if (!displayName || !editor.snapshot) return;
    const variable: Variable = {
      id: variableIdFromName(displayName, editor.snapshot.project.meta.variables),
      name: displayName,
      kind,
      default: variableDefault(kind),
    };
    // The variable and its use here are one step for Undo.
    editor.endHistoryGroup();
    editor.beginHistoryGroup();
    const added = editor.addVariable(variable);
    if (added) onChange(variable.id, variable);
    editor.endHistoryGroup();
    if (added) close();
  }

  return (
    <div className="variable-select">
      <select
        className={value === "" ? "unfilled" : undefined}
        ref={selectRef}
        data-issue-field={field}
        // The panel is narrow: a long name ends in "…", whole in the tooltip.
        title={chosen && optionLabel(chosen)}
        value={value}
        onChange={(event) => onChange(event.target.value, findVariable(variables, event.target.value))}
      >
        {value === "" && <option value="">{t("scene.pickVariable")}</option>}
        {value !== "" && !variables.some((variable) => variable.id === value) && <option value={value}>{value}</option>}
        {variables.map((variable) => (
          <option key={variable.id} value={variable.id}>
            {optionLabel(variable)}
          </option>
        ))}
      </select>
      <button type="button" className="small" aria-expanded={creating} onClick={() => setCreating((open) => !open)}>
        {t("scene.new")}
      </button>
      {creating && (
        <div
          className="variable-create"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            close();
          }}
        >
          <input
            autoFocus
            maxLength={60}
            placeholder={t("scene.variablePlaceholder")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              create();
            }}
            aria-label={t("scene.newVariableName")}
          />
          <select value={kind} onChange={(event) => setKind(event.target.value as VariableKind)} aria-label={t("scene.newVariableType")}>
            <option value="bool">{t("project.kind.bool")}</option>
            <option value="int">{t("project.kind.int")}</option>
            <option value="text">{t("project.kind.text")}</option>
          </select>
          <button type="button" className="small" disabled={!displayName} onClick={create}>
            {t("scene.addButton")}
          </button>
        </div>
      )}
    </div>
  );
}

export interface ConditionIssue {
  field: string;
  message: string;
  severity?: string;
}

function ConditionIssueList({ issues }: { issues: ConditionIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <div className="v2-setting-issues condition-issues" data-testid="condition-issues">
      {issues.map((issue, index) => (
        <div key={`${issue.field}-${issue.message}-${index}`} className="v2-setting-issue">
          <p
            className={issue.severity === "warning" ? "muted stage-condition-issue warning" : "error-text stage-condition-issue"}
            role={issue.severity === "warning" ? undefined : "alert"}
            data-stage-issue-field={issue.field}
          >
            {issue.message}
          </p>
        </div>
      ))}
    </div>
  );
}

export function ValueField({
  variables,
  variable,
  value,
  field,
  caption = false,
  onChange,
}: {
  variables: Variable[];
  variable: string;
  value: Value;
  field?: string;
  /** Its name in words over it; in a row of a condition the row says it. */
  caption?: boolean;
  onChange: (value: Value) => void;
}) {
  const kind = findVariable(variables, variable)?.kind;
  // Nothing to compare or set until a variable is chosen.
  if (!kind) return null;
  if (kind === "bool") {
    return (
      <label>
        {caption && t("scene.value")}
        <select
          aria-label={t("scene.value")}
          data-issue-field={field}
          value={String(value)}
          onChange={(event) => onChange(event.target.value === "true")}
        >
          <option value="true">{t("project.yes")}</option>
          <option value="false">{t("project.no")}</option>
        </select>
      </label>
    );
  }
  if (kind === "int") {
    return (
      <label>
        {caption && t("scene.value")}
        <input
          aria-label={t("scene.value")}
          data-issue-field={field}
          type="number"
          value={Number(value)}
          onChange={(event) => onChange(coerceValue("int", event.target.value))}
        />
      </label>
    );
  }
  return (
    <label>
      {caption && t("scene.value")}
      <input
        aria-label={t("scene.value")}
        data-issue-field={field}
        value={String(value)}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}


export function ConditionsEditor({
  variables,
  condition,
  onChange,
  fieldPrefix,
  showAllLabel = true,
  canAdd = true,
  addLabel,
  issues = [],
}: {
  variables: Variable[];
  condition: Condition;
  onChange: (condition: Condition) => void;
  /** Optional validation field prefix, e.g. `achievements[0].condition` for inline issues. */
  fieldPrefix?: string;
  /** The ChoicePanel fold has its own 12 px header; hide the generic one. */
  showAllLabel?: boolean;
  /** A new answer condition starts with one draft picker, not "+ Condition". */
  canAdd?: boolean;
  addLabel?: string;
  issues?: ConditionIssue[];
}) {
  const update = (index: number, comparison: Comparison) => {
    onChange({
      all: condition.all.map((current, currentIndex) =>
        currentIndex === index ? comparison : current,
      ),
    });
  };
  return (
    <div className="nested" data-screens-field={fieldPrefix}>
      {showAllLabel && <span className="muted">{t("scene.allTrue")}</span>}
      {condition.all.map((comparison, index) => {
        const base = fieldPrefix ? `${fieldPrefix}.all[${index}]` : undefined;
        const variable = findVariable(variables, comparison.variable);
        const bool = variable?.kind === "bool";
        const text = variable?.kind === "text";
        const opLabel = (item: { op: CompareOp; label: string }) =>
          text ? (item.op === "eq" ? t("scene.opEquals") : t("scene.opNotEquals")) : item.label;
        const yes = comparison.op === "ne" ? !Boolean(comparison.value) : Boolean(comparison.value);
        const rowIssues = base ? issues.filter((issue) => issue.field.startsWith(`${base}.`)) : [];
        const variableIssues = base ? rowIssues.filter((issue) => issue.field === `${base}.variable`) : [];
        const otherIssues = rowIssues.filter((issue) => issue.field !== `${base}.variable`);
        return (
          <div className="condition-row" key={index} data-screens-field={base}>
            <VariableSelect
              variables={variables}
              value={comparison.variable}
              field={base ? `${base}.variable` : undefined}
              onChange={(next, chosen) => {
                const kind = chosen?.kind;
                const ops = compareOpsForKind(kind).map((item) => item.op);
                update(index, {
                  ...comparison,
                  variable: next,
                  op: ops.includes(comparison.op) && kind !== "bool" ? comparison.op : "eq",
                  value: conditionValueFor(chosen),
                });
              }}
            />
            <ConditionIssueList issues={variableIssues} />
            {bool ? (
              <div className="condition-bool" data-issue-field={base ? `${base}.value` : undefined}>
                <Segments
                  label={t("scene.value")}
                  value={yes ? "yes" : "no"}
                  options={[
                    { value: "yes", label: t("condition.yes") },
                    { value: "no", label: t("condition.no") },
                  ]}
                  onChange={(choice) =>
                    update(index, { ...comparison, op: "eq", value: choice === "yes" })
                  }
                />
              </div>
            ) : variable && (
              <>
                <select
                  data-issue-field={base ? `${base}.op` : undefined}
                  value={comparison.op}
                  onChange={(event) =>
                    update(index, { ...comparison, op: event.target.value as CompareOp })
                  }
                >
                  {compareOpsForKind(variable?.kind).map((item) => (
                    <option key={item.op} value={item.op}>
                      {opLabel(item)}
                    </option>
                  ))}
                </select>
                <ValueField
                  variables={variables}
                  variable={comparison.variable}
                  value={comparison.value}
                  field={base ? `${base}.value` : undefined}
                  onChange={(value) => update(index, { ...comparison, value })}
                />
              </>
            )}
            {condition.all.length > 1 && (
              <button
                type="button"
                className="icon danger"
                title={t("scene.removeCondition")}
                onClick={() =>
                  onChange({ all: condition.all.filter((_, i) => i !== index) })
                }
              >
                ×
              </button>
            )}
            <ConditionIssueList issues={otherIssues} />
          </div>
        );
      })}
      {canAdd && (
        <button
          type="button"
          className="small"
          onClick={() => onChange({ all: [...condition.all, defaultComparison(variables)] })}
        >
          {addLabel ?? t("scene.addCondition")}
        </button>
      )}
    </div>
  );
}
