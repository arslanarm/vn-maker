import { useEffect, useState } from "react";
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
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import {
  countVariableReferences,
  isValidGameId,
  isValidVariableId,
} from "../project/variables";
import { coerceValue } from "../scene/model";
import { useEditor } from "../store";

const KIND_LABEL: Record<VariableKind, string> = {
  bool: "Yes / No",
  int: "Number",
  text: "Text",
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
    setStartScene,
  } = useEditor();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [gameId, setGameId] = useState(snapshot?.project.meta.game_id ?? "");
  const [gameIdError, setGameIdError] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  useEffect(() => {
    setGameId(snapshot?.project.meta.game_id ?? "");
  }, [snapshot?.project.meta.game_id]);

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
      setError("Use lowercase letters, digits and underscores for a variable name.");
      return false;
    }
    if (!renameVariable(variable.id, next)) {
      setError(`"${next}" is already used by another variable.`);
      return false;
    }
    return true;
  }

  function commitGameId() {
    const next = gameId.trim();
    if (next && !isValidGameId(next)) {
      setGameIdError(
        "Use lowercase letters, digits and underscores; Windows device names like CON are not allowed.",
      );
      return;
    }
    setGameIdError(null);
    mutateProject((project) => ({
      ...project,
      meta: { ...project.meta, game_id: next || null },
    }));
  }

  function changeKind(variable: Variable, kind: VariableKind) {
    const references = countVariableReferences(project, variable.id);
    if (
      references > 0 &&
      !window.confirm(
        `Changing the type of "${variable.id}" will affect ${references} reference(s). Continue?`,
      )
    ) {
      return;
    }
    retypeVariable(variable.id, kind);
  }

  function remove(variable: Variable) {
    const references = countVariableReferences(project, variable.id);
    if (
      references > 0 &&
      !window.confirm(
        `"${variable.id}" is used by ${references} reference(s). Delete it anyway? Problems will show the broken references.`,
      )
    ) {
      return;
    }
    deleteVariable(variable.id);
  }

  return (
    <section className="panel grow project-screen">
      <div className="row spread">
        <h2>Project</h2>
        <span className="muted">Story settings and variables</span>
      </div>
      {(error || notice) && (
        <div className={error ? "error" : "notice"} role="status">
          {error ?? notice}
          <button onClick={() => { setError(null); setNotice(null); }}>Dismiss</button>
        </div>
      )}

      <div className="project-grid">
        <section>
          <h3>Game</h3>
          <div className="form">
            <label>
              Title
              <input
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
              Save ID
              <input
                value={gameId}
                placeholder="my_visual_novel"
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
                Changing this makes existing player saves invisible. Use lowercase letters, digits
                and underscores.
              </span>
            </label>
            <label>
              Start scene
              <select
                value={project.meta.start_scene}
                onChange={(event) => setStartScene(event.target.value)}
              >
                {scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    {scene.title} ({scene.id})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section>
          <div className="row spread">
            <h3>Story variables</h3>
            <button
              className="small"
              onClick={() => {
                const id = nextVariableId(variables);
                addVariable({ id, kind: "bool", default: false });
                setNotice(`Added ${id}.`);
              }}
            >
              + New variable
            </button>
          </div>
          <p className="muted">
            Variables are flags, numbers or text the story can remember; use them in conditions,
            choices and set-variable steps.
          </p>
          {variables.length === 0 ? (
            <p className="placeholder">No variables yet.</p>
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
                      onRename={(next) => rename(variable, next)}
                      onKind={(kind) => changeKind(variable, kind)}
                      onDefault={(value) =>
                        setVariableDefault(
                          variable.id,
                          variable.kind === "int" ? coerceValue("int", String(value)) : value,
                        )
                      }
                      onRemove={() => remove(variable)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}
        </section>
      </div>
    </section>
  );
}

function SortableVariable({
  variable,
  onRename,
  onKind,
  onDefault,
  onRemove,
}: {
  variable: Variable;
  onRename: (next: string) => boolean;
  onKind: (kind: VariableKind) => void;
  onDefault: (value: boolean | number | string) => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(variable.id);
  useEffect(() => setName(variable.id), [variable.id]);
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
        title="Drag to reorder"
        aria-label={`Reorder variable ${variable.id}`}
        {...attributes}
        {...listeners}
      >
        ⋮⋮
      </button>
      <label>
        Name
        <input
          defaultValue={variable.id}
          aria-label={`Variable name ${variable.id}`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => {
            if (name !== variable.id && !onRename(name)) setName(variable.id);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </label>
      <label>
        Type
        <select
          value={variable.kind}
          aria-label={`Variable type ${variable.id}`}
          onChange={(event) => onKind(event.target.value as VariableKind)}
        >
          {(Object.keys(KIND_LABEL) as VariableKind[]).map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABEL[kind]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Default
        {variable.kind === "bool" ? (
          <select
            value={String(variable.default)}
            aria-label={`Variable default ${variable.id}`}
            onChange={(event) => onDefault(event.target.value === "true")}
          >
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        ) : variable.kind === "int" ? (
          <input
            type="number"
            step={1}
            value={Number(variable.default)}
            aria-label={`Variable default ${variable.id}`}
            onChange={(event) => onDefault(Number(event.target.value))}
          />
        ) : (
          <input
            value={String(variable.default)}
            aria-label={`Variable default ${variable.id}`}
            onChange={(event) => onDefault(event.target.value)}
          />
        )}
      </label>
      <button className="icon danger" title="Delete variable" aria-label={`Delete variable ${variable.id}`} onClick={onRemove}>
        ×
      </button>
    </li>
  );
}
