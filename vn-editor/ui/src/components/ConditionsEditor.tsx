import { useState } from "react";
import type { CompareOp } from "../gen/CompareOp";
import type { Comparison } from "../gen/Comparison";
import type { Condition } from "../gen/Condition";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import { variableLabel } from "../variables/variables";
import { Segments } from "../v2/controls";
import { t } from "../i18n";
import { useEditor } from "../store";
import { coerceValue, compareOpsForKind, defaultComparison, defaultFor, type Value } from "../scene/model";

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
  onChange: (value: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<VariableKind>("bool");
  const [error, setError] = useState<string | null>(null);

  function create() {
    setError(null);
    const variable: Variable = {
      id: name,
      kind,
      default: kind === "bool" ? false : kind === "int" ? 0 : "",
    };
    if (!useEditor.getState().addVariable(variable)) {
      setError(t("scene.uniqueName"));
      return;
    }
    onChange(variable.id);
    setName("");
    setCreating(false);
  }

  return (
    <div className="variable-select">
      <select
        data-issue-field={field}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {value === "" && <option value="">{t("scene.pickVariable")}</option>}
        {value !== "" && !variables.some((variable) => variable.id === value) && <option value={value}>{value}</option>}
        {variables.map((variable) => (
          <option key={variable.id} value={variable.id}>
            {variableLabel({ meta: { variables } }, variable.id)} ({variableKindLabel(variable.kind)})
          </option>
        ))}
      </select>
      <button type="button" className="small" onClick={() => setCreating((open) => !open)}>
        {t("scene.new")}
      </button>
      {creating && (
        <div className="variable-create">
          <input
            placeholder={t("scene.variablePlaceholder")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label={t("scene.newVariableName")}
          />
          <select value={kind} onChange={(event) => setKind(event.target.value as VariableKind)} aria-label={t("scene.newVariableType")}>
            <option value="bool">{t("project.kind.bool")}</option>
            <option value="int">{t("project.kind.int")}</option>
            <option value="text">{t("project.kind.text")}</option>
          </select>
          <button type="button" className="small" onClick={create}>
            {t("scene.addButton")}
          </button>
          {error && <span className="error-text">{error}</span>}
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
  onChange,
}: {
  variables: Variable[];
  variable: string;
  value: Value;
  field?: string;
  onChange: (value: Value) => void;
}) {
  const kind = findVariable(variables, variable)?.kind ?? "text";
  if (kind === "bool") {
    return (
      <label>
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
              onChange={(next) => {
                const kind = findVariable(variables, next)?.kind;
                const ops = compareOpsForKind(kind).map((item) => item.op);
                update(index, {
                  ...comparison,
                  variable: next,
                  op: ops.includes(comparison.op) && kind !== "bool" ? comparison.op : "eq",
                  value: defaultFor(findVariable(variables, next)),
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
            ) : (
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
