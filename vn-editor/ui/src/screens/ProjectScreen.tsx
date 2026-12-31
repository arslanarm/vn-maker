import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { sceneOptionLabel } from "../project/references";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { askConfirm } from "../confirm";
import { getLocale, t, tp } from "../i18n";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import {
  countVariableReferences,
  isValidGameId,
  isValidVariableId,
} from "../variables/variables";
import { coerceValue } from "../scene/model";
import { useCommitOnSave } from "../commitOnSave";
import { useEditor } from "../store";
import { appendAssetCreditLines, creditAssetNames, creditsHaveText, unfilledCreditLines } from "../project/credits";

const KIND_LABEL: Record<VariableKind, Parameters<typeof t>[0]> = {
  bool: "project.kind.bool",
  int: "project.kind.int",
  text: "project.kind.text",
};

function nextVariableId(variables: Variable[]): string {
  let index = 1;
  while (variables.some((variable) => variable.id === `variable_${index}`)) index += 1;
  return `variable_${index}`;
}

export function ProjectScreen() {
  const {
    snapshot,
    mutateProject,
    addVariable,
    renameVariable,
    retypeVariable,
    deleteVariable,
    reorderVariables,
    setVariableDefault,
    setVariableName,
    setStartScene,
  } = useEditor();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // A new variable: a quiet note with Undo, and its Name field focused.
  const [added, setAdded] = useState<string | null>(null);
  // Focused once, right after the add (never again when Undo brings the id back).
  const [focusNew, setFocusNew] = useState<string | null>(null);
  const addedNote = useRef<HTMLParagraphElement>(null);
  // After the row scrolled itself into view: the note under it too.
  useEffect(() => {
    if (added) addedNote.current?.scrollIntoView({ block: "nearest" });
  }, [added]);
  const [gameId, setGameId] = useState(snapshot?.project.meta.game_id ?? "");
  const [gameIdError, setGameIdError] = useState<string | null>(null);
  const historyRevision = useEditor((state) => state.historyRevision);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  useEffect(() => {
    setGameId(snapshot?.project.meta.game_id ?? "");
    setGameIdError(null);
  }, [snapshot?.project.meta.game_id, historyRevision]);

  useCommitOnSave(() => { if (gameId.trim() !== (snapshot?.project.meta.game_id ?? "")) commitGameId(); });

  if (!snapshot) return null;
  const project = snapshot.project;
  const variables = project.meta.variables;
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));

  function onDragEnd(event: DragEndEvent) {
    const from = variables.findIndex((variable) => variable.id === event.active.id);
    const to = variables.findIndex((variable) => variable.id === event.over?.id);
    if (from < 0 || to < 0 || from === to) return;
    reorderVariables(from, to);
  }

  function rename(variable: Variable, next: string): boolean {
    setError(null);
    setNotice(null);
    if (!isValidVariableId(next)) {
      setError(t("project.invalidVariable"));
      return false;
    }
    if (!renameVariable(variable.id, next)) {
      setError(t("project.duplicateVariable", { name: next }));
      return false;
    }
    return true;
  }

  function commitGameId() {
    const next = gameId.trim();
    if (next && !isValidGameId(next)) {
      setGameIdError(t("project.invalidGameId"));
      return;
    }
    setGameIdError(null);
    mutateProject((project) => ({
      ...project,
      meta: { ...project.meta, game_id: next || null },
    }));
  }

  async function changeKind(variable: Variable, kind: VariableKind) {
    const references = countVariableReferences(project, variable.id);
    if (
      references > 0 &&
      !(await askConfirm({
        title: t("project.changeTypeTitle", { id: variable.id }),
        message: tp("project.changeTypeConfirm", references),
        action: t("project.changeTypeAction"),
      }))
    ) {
      return;
    }
    retypeVariable(variable.id, kind);
  }

  async function remove(variable: Variable) {
    const references = countVariableReferences(project, variable.id);
    if (
      references > 0 &&
      !(await askConfirm({
        title: t("project.deleteVariableTitle", { id: variable.id }),
        message: t("project.deleteConfirm", { references: tp("scene.referenceCount", references) }),
        action: t("project.deleteAction"),
        danger: true,
      }))
    ) {
      return;
    }
    deleteVariable(variable.id);
  }

  const requestedProjectField = useEditor((state) => state.requestedProjectField ?? null);
  useEffect(() => {
    if (!requestedProjectField) return;
    const el = document.querySelector<HTMLElement>(`[data-project-field="${requestedProjectField}"]`);
    if (el) {
      el.scrollIntoView({ block: "center" });
      el.focus();
      el.classList.add("issue-focus");
      window.setTimeout(() => el.classList.remove("issue-focus"), 1600);
    }
    useEditor.setState({ requestedProjectField: null });
  }, [requestedProjectField]);

  return (
    <section className="panel grow project-screen">
      <div className="row spread">
        <h2>{t("project.title")}</h2>
        <span className="muted">{t("project.subtitle")}</span>
      </div>
      {(error || notice) && (
        <div className={error ? "error" : "notice"} role="status">
          {error ?? notice}
          <button onClick={() => { setError(null); setNotice(null); }}>{t("common.dismiss")}</button>
        </div>
      )}

      <div className="project-grid">
        <section>
          <h3>{t("project.game")}</h3>
          <div className="form">
            <label>
              {t("project.gameTitle")}
              <input
                data-project-field="title"
                value={project.meta.title}
                onChange={(event) =>
                  mutateProject((project) => ({
                    ...project,
                    meta: { ...project.meta, title: event.target.value },
                  }))
                }
              />
            </label>
            <label>
              {t("project.saveId")}
              <input
                data-project-field="game_id"
                value={gameId}
                placeholder={t("project.saveIdPlaceholder")}
                onChange={(event) => {
                  setGameId(event.target.value);
                  setGameIdError(null);
                }}
                onBlur={commitGameId}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
              {gameIdError && <span className="error-text">{gameIdError}</span>}
              <span className="muted">
                {t("project.saveIdHint")}
              </span>
            </label>
            <label>
              {t("project.startScene")}
              <select
                data-project-field="start_scene"
                value={project.meta.start_scene}
                onChange={(event) => setStartScene(event.target.value)}
              >
                {scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    {sceneOptionLabel(scene, scenes)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section>
          <div className="row spread">
            <h3>{t("project.storyVariables")}</h3>
            <button
              className="small"
              onClick={() => {
                const id = nextVariableId(variables);
                addVariable({ id, kind: "bool", default: false });
                setNotice(null);
                setAdded(id);
                setFocusNew(id);
              }}
            >
              {t("project.newVariable")}
            </button>
          </div>
          <p className="muted">
            {t("project.variablesHint")}
          </p>
          {variables.length === 0 ? (
            <p className="placeholder">{t("project.noVariables")}</p>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext
                items={variables.map((variable) => variable.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul className="variable-list">
                  {variables.map((variable) => (
                    <SortableVariable
                      key={variable.id}
                      variable={variable}
                      onName={(next) => setVariableName(variable.id, next)}
                      onRename={(next) => rename(variable, next)}
                      onKind={(kind) => void changeKind(variable, kind)}
                      onDefault={(value) =>
                        setVariableDefault(
                          variable.id,
                          variable.kind === "int" ? coerceValue("int", String(value)) : value,
                        )
                      }
                      onRemove={() => void remove(variable)}
                      focusName={variable.id === focusNew}
                      onFocused={() => setFocusNew(null)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}
          {/* Right under the new (last) row, so both are in view together. */}
          {added && variables.some((variable) => variable.id === added) && (
            <p className="project-added-note" role="status" data-testid="variable-added-note" ref={addedNote}>
              {t("project.addedVariable", { id: added })}
              <button
                type="button"
                className="small"
                onClick={() => {
                  useEditor.getState().undo();
                  setAdded(null);
                }}
              >
                {t("shell.undo")}
              </button>
            </p>
          )}
        </section>
      </div>
      <CreditsSection />
    </section>
  );
}

/** Project → Credits and licences (M7): the credits file as plain text. */
function CreditsSection() {
  const credits = useEditor((state) => state.snapshot?.credits ?? null);
  const assets = useEditor((state) => state.snapshot?.assets ?? []);
  const setCreditsText = useEditor((state) => state.setCreditsText);
  const endHistoryGroup = useEditor((state) => state.endHistoryGroup);
  const hasAssetCredits = useEditor((state) => Object.keys(state.snapshot?.project.meta.assets ?? {}).length > 0);
  const field = useRef<HTMLTextAreaElement>(null);
  const text = credits?.text ?? "";
  const unfilled = unfilledCreditLines(text);
  // Grows with the text, from about 12 lines.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [text]);
  return (
    <section className="project-credits" data-testid="project-credits">
      <h3>{t("project.credits.title")}</h3>
      <p className="project-credits-hint">{t("project.credits.hint")}</p>
      {hasAssetCredits && <p className="project-credits-hint" data-testid="credits-other-notes">{t("credits.formHint")}</p>}
      <textarea
        ref={field}
        data-project-field="credits"
        aria-label={t("project.credits.label")}
        rows={12}
        spellCheck={false}
        value={text}
        onFocus={() => endHistoryGroup()}
        onBlur={() => endHistoryGroup()}
        onChange={(event) => setCreditsText(event.target.value)}
      />
      <div className="project-credits-foot">
        <button
          type="button"
          data-testid="credits-fill"
          onClick={() => {
            endHistoryGroup();
            const locale = getLocale() === "ru" ? "ru" : "en";
            setCreditsText(appendAssetCreditLines(text, creditAssetNames(assets), locale));
            endHistoryGroup();
          }}
        >
          {t("project.credits.fill")}
        </button>
        {!creditsHaveText(text) ? (
          <span className="muted" data-testid="credits-no-file">{t("project.credits.noFile")}</span>
        ) : unfilled > 0 ? (
          <span className="muted" data-testid="credits-unfilled">{t("project.credits.unfilled", { count: unfilled })}</span>
        ) : null}
      </div>
      <p className="muted project-credits-note">{t("project.credits.screensNote")}</p>
    </section>
  );
}

function SortableVariable({
  variable,
  onName,
  onRename,
  onKind,
  onDefault,
  onRemove,
  focusName = false,
  onFocused,
}: {
  focusName?: boolean;
  onFocused?: () => void;
  variable: Variable;
  onName: (next: string | null) => void;
  onRename: (next: string) => boolean;
  onKind: (kind: VariableKind) => void;
  onDefault: (value: boolean | number | string) => void;
  onRemove: () => void;
}) {
  const [displayName, setDisplayName] = useState(variable.name ?? "");
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusName) return;
    // The new row in view (the panel may be scrolled anywhere), Name focused.
    nameRef.current?.focus({ preventScroll: true });
    nameRef.current?.closest(".variable-row")?.scrollIntoView({ block: "nearest" });
    onFocused?.();
  }, [focusName, onFocused]);
  const [id, setId] = useState(variable.id);
  useEffect(() => setDisplayName(variable.name ?? ""), [variable.name, variable.id]);
  useEffect(() => setId(variable.id), [variable.id]);
  const commitName = () => {
    const trimmed = displayName.trim();
    if (trimmed !== (variable.name ?? "")) onName(trimmed || null);
  };
  useCommitOnSave(() => {
    commitName();
    // A name that is taken stays as typed, with the message next to it.
    if (id !== variable.id) onRename(id);
  });
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: variable.id,
  });
  return (
    <li
      ref={setNodeRef}
      className={`variable-row${isDragging ? " sortable-dragging" : ""}${isOver ? " drop-target" : ""}`}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition,
      }}
    >
      <button
        type="button"
        className="drag-handle"
        title={t("project.dragReorder")}
        aria-label={`${t("project.dragReorder")}: ${variable.id}`}
        {...attributes}
        {...listeners}
      >
        ⋮⋮
      </button>
      <label>
        {t("project.name")}
        <input
          ref={nameRef}
          aria-label={t("project.variableDisplayName", { id: variable.id })}
          maxLength={60}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          onBlur={() => {
            setDisplayName(displayName.trim());
            commitName();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </label>
      <label>
        {t("project.id")}
        <input
          aria-label={t("project.variableName", { id: variable.id })}
          value={id}
          onChange={(event) => setId(event.target.value)}
          onBlur={() => {
            if (id !== variable.id && !onRename(id)) setId(variable.id);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </label>
      <label>
        {t("project.type")}
        <select
          value={variable.kind}
          aria-label={t("project.variableType", { id: variable.id })}
          onChange={(event) => onKind(event.target.value as VariableKind)}
        >
          {(Object.keys(KIND_LABEL) as VariableKind[]).map((kind) => (
            <option key={kind} value={kind}>
              {t(KIND_LABEL[kind])}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("project.default")}
        {variable.kind === "bool" ? (
          <select
            value={String(variable.default)}
            aria-label={t("project.variableDefault", { id: variable.id })}
            onChange={(event) => onDefault(event.target.value === "true")}
          >
            <option value="true">{t("project.yes")}</option>
            <option value="false">{t("project.no")}</option>
          </select>
        ) : variable.kind === "int" ? (
          <input
            type="number"
            step={1}
            value={Number(variable.default)}
            aria-label={t("project.variableDefault", { id: variable.id })}
            onChange={(event) => onDefault(Number(event.target.value))}
          />
        ) : (
          <input
            value={String(variable.default)}
            aria-label={t("project.variableDefault", { id: variable.id })}
            onChange={(event) => onDefault(event.target.value)}
          />
        )}
      </label>
      <button className="icon danger" title={t("project.deleteVariable", { id: variable.id })} aria-label={t("project.deleteVariable", { id: variable.id })} onClick={onRemove}>
        ×
      </button>
    </li>
  );
}
