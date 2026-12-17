import { useState } from "react";
import type { CompareOp } from "../gen/CompareOp";
import type { Comparison } from "../gen/Comparison";
import type { Condition } from "../gen/Condition";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import { variableLabel } from "../variables/variables";
import { t } from "../i18n";
import { useEditor } from "../store";
import { COMPARE_OPS, coerceValue, defaultComparison, defaultFor, type Value } from "../scene/model";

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
        {variables.length === 0 && <option value="">{t("scene.noVariables")}</option>}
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
        {t("scene.value")}
        <select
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
        {t("scene.value")}
        <input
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
      {t("scene.value")}
      <input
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
}: {
  variables: Variable[];
  condition: Condition;
  onChange: (condition: Condition) => void;
  /** Optional validation field prefix, e.g. `achievements[0].condition` for inline issues. */
  fieldPrefix?: string;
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
      <span className="muted">{t("scene.allTrue")}</span>
      {condition.all.map((comparison, index) => {
        const base = fieldPrefix ? `${fieldPrefix}.all[${index}]` : undefined;
        return (
          <div className="condition-row" key={index} data-screens-field={base}>
            <VariableSelect
              variables={variables}
              value={comparison.variable}
              field={base ? `${base}.variable` : undefined}
              onChange={(variable) =>
                update(index, {
                  ...comparison,
                  variable,
                  value: defaultFor(findVariable(variables, variable)),
                })
              }
            />
            <select
              data-issue-field={base ? `${base}.op` : undefined}
              value={comparison.op}
              onChange={(event) =>
                update(index, { ...comparison, op: event.target.value as CompareOp })
              }
            >
              {COMPARE_OPS.map((item) => (
                <option key={item.op} value={item.op}>
                  {item.label}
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
          </div>
        );
      })}
      <button
        type="button"
        className="small"
        onClick={() => onChange({ all: [...condition.all, defaultComparison(variables)] })}
      >
        {t("scene.addCondition")}
      </button>
    </div>
  );
}
