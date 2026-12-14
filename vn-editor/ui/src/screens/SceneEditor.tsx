import { useEffect, useMemo, useRef, useState } from "react";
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
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { BranchCase } from "../gen/BranchCase";
import type { ChoiceOption } from "../gen/ChoiceOption";
import type { CompareOp } from "../gen/CompareOp";
import type { Comparison } from "../gen/Comparison";
import type { Condition } from "../gen/Condition";
import type { Effect } from "../gen/Effect";
import type { Exit } from "../gen/Exit";
import type { Scene } from "../gen/Scene";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import type { StepChoiceOption } from "../gen/StepChoiceOption";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import type { AssetEntry, Theme } from "../api/types";
import { DEFAULT_THEME } from "../theme/defaults";
import { getLocale, t, tp } from "../i18n";
import { useEditor } from "../store";
import { AssetPicker, AssetThumb } from "../components/AssetPicker";
import { RichTextEditor } from "../components/RichTextEditor";
import { TransitionPatchEditor } from "../components/TransitionPatchEditor";
import { useTransitionInherited } from "../scene/useTransitionInherited";
import { parseRichText } from "../rich/rich-text";
import { StepPreview } from "./StepPreview";
import {
  COMPARE_OPS,
  EXIT_TYPES,
  STEP_TYPES,
  coerceValue,
  createBranchCase,
  createChoiceOption,
  createStepChoiceOption,
  createExit,
  defaultComparison,
  defaultEffect,
  defaultFor,
  emptyCondition,
  customPosition,
  paginationEstimate,
  positionMode,
  positionX,
  reorderItems,
  sceneIssueCount,
  sceneReferences,
  stepKindKey,
  stepSummary,
  type Value,
} from "../scene/model";

export function SceneEditor() {
  const snapshot = useEditor((state) => state.snapshot);
  const sceneId = useEditor((state) => state.sceneId);
  const selectScene = useEditor((state) => state.selectScene);
  const showSceneOnGraph = useEditor((state) => state.showSceneOnGraph);
  const addScene = useEditor((state) => state.addScene);
  const deleteScene = useEditor((state) => state.deleteScene);
  const renameScene = useEditor((state) => state.renameScene);
  const setStartScene = useEditor((state) => state.setStartScene);
  const addStep = useEditor((state) => state.addStep);
  const reorderStep = useEditor((state) => state.reorderStep);
  const duplicateAt = useEditor((state) => state.duplicateAt);
  const removeStep = useEditor((state) => state.removeStep);
  const updateStep = useEditor((state) => state.updateStep);
  const mutateProject = useEditor((state) => state.mutateProject);
  const setExit = useEditor((state) => state.setExit);
  const requestedStep = useEditor((state) => state.requestedStep);
  const requestedField = useEditor((state) => state.requestedField);
  const clearRequestedStep = useEditor((state) => state.clearRequestedStep);
  const clearRequestedField = useEditor((state) => state.clearRequestedField);
  const [stepIndex, setStepIndex] = useState(0);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const scenes = useMemo(
    () =>
      snapshot
        ? Object.values(snapshot.project.scenes).sort((a, b) =>
            a.id.localeCompare(b.id),
          )
        : [],
    [snapshot],
  );
  const scene = snapshot && sceneId ? snapshot.project.scenes[sceneId] : undefined;
  const step = scene?.steps[stepIndex];

  const lastScene = useRef<string | null>(null);

  // Reset the selected step on a real scene change, but never override a
  // pending "jump to this step" request for the scene being opened.
  useEffect(() => {
    if (lastScene.current === sceneId) return;
    lastScene.current = sceneId;
    if (requestedStep?.sceneId !== sceneId) setStepIndex(0);
  }, [sceneId, requestedStep]);

  const targetStep =
    requestedStep && requestedStep.sceneId === sceneId && scene
      ? Math.min(requestedStep.step, Math.max(0, scene.steps.length - 1))
      : null;

  useEffect(() => {
    if (targetStep == null || targetStep === stepIndex) return;
    setStepIndex(targetStep);
  }, [targetStep, stepIndex]);

  // Focus only once the requested step is actually selected, so the inspector
  // has re-rendered; the request is cleared after the field (or fallback) is
  // handled.
  useEffect(() => {
    if (!requestedField || !scene) return;
    if (targetStep != null && stepIndex !== targetStep) return;
    const frame = requestAnimationFrame(() => {
      const root = document.querySelector(".inspector");
      // Core reports some step fields (scene_effect) as `steps[N].field`;
      // step forms bind the inner field name.
      const innerField = requestedField.replace(/^steps\[\d+\]\./, "");
      const exact = innerField.replace(/"/g, '\\"');
      const target =
        root?.querySelector<HTMLElement>(`[data-issue-field="${exact}"]`) ??
        root?.querySelector<HTMLElement>(`[data-issue-field="${requestedField.replace(/"/g, '\\"')}"]`) ??
        root?.querySelector<HTMLElement>("input, select, textarea");
      if (target) {
        target.scrollIntoView({ block: "center" });
        target.focus();
        target.classList.add("issue-focus");
        window.setTimeout(() => target.classList.remove("issue-focus"), 1600);
      }
      clearRequestedStep();
      clearRequestedField();
    });
    return () => cancelAnimationFrame(frame);
  }, [requestedField, targetStep, stepIndex, scene, clearRequestedStep, clearRequestedField]);

  function moveStep(from: number, to: number) {
    if (!scene || from === to) return;
    const selectedId = scene.steps[stepIndex]?.id;
    reorderStep(scene.id, from, to);
    if (selectedId) {
      const next = arrayMove(scene.steps, from, to).findIndex((item) => item.id === selectedId);
      setStepIndex(next >= 0 ? next : 0);
    }
  }

  if (!snapshot) return null;

  return (
    <div className="scenes">
      <section className="list scene-list">
        <div className="row spread">
          <h2>{t("scene.title")}</h2>
          <button className="small" onClick={() => addScene()}>
            {t("scene.add")}
          </button>
        </div>
        <ul>
          {scenes.map((item) => {
            const warnings = sceneIssueCount(snapshot.issues, item.id);
            return (
              <li key={item.id}>
                <button
                  className={item.id === sceneId ? "scene active" : "scene"}
                  onClick={() => selectScene(item.id)}
                >
                  <span>{item.title}</span>
                  <span className="muted">{item.id}</span>
                  <span className="scene-meta">
                    {item.id === snapshot.project.meta.start_scene && (
                      <span className="badge">{t("shell.start")}</span>
                    )}
                    {warnings > 0 && <span className="badge warn">{warnings}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {scene && <StepPreview scene={scene} step={step} stepIndex={stepIndex} />}
      </section>

      <section className="panel grow scene-panel">
        {scene ? (
          <>
            <div className="row spread">
              <input
                className="scene-title"
                aria-label={t("scene.titleAria")}
                value={scene.title}
                onChange={(event) => renameScene(scene.id, event.target.value)}
              />
              <span className="muted">{t("scene.id", { id: scene.id })}</span>
            </div>
            <div className="row scene-actions">
              <button
                className="small"
                disabled={scene.id === snapshot.project.meta.start_scene}
                onClick={() => setStartScene(scene.id)}
              >
                {scene.id === snapshot.project.meta.start_scene
                  ? t("scene.start")
                  : t("scene.setStart")}
              </button>
              <button
                className="small"
                title={t("scene.showOnGraphTitle")}
                onClick={() => showSceneOnGraph(scene.id)}
              >
                {t("scene.showOnGraph")}
              </button>
              <button
                className="small danger"
                disabled={
                  Object.keys(snapshot.project.scenes).length <= 1 ||
                  scene.id === snapshot.project.meta.start_scene
                }
                title={
                  scene.id === snapshot.project.meta.start_scene
                    ? t("scene.deleteStartFirst")
                    : t("scene.deleteTitle")
                }
                onClick={() => {
                  const references = sceneReferences(snapshot.project, scene.id);
                  if (
                    references.length > 0 &&
                    !window.confirm(
                      t("scene.deleteConfirm", { references: references.join("\n") }),
                    )
                  ) {
                    return;
                  }
                  deleteScene(scene.id);
                }}
              >
                {t("scene.delete")}
              </button>
            </div>
            <SceneTransitions
              scene={scene}
              theme={snapshot.theme}
              onChange={(patch) =>
                mutateProject((project) => ({
                  ...project,
                  scenes: {
                    ...project.scenes,
                    [scene.id]: { ...project.scenes[scene.id], ...patch } as Scene,
                  },
                }))
              }
            />
            {scene.id === snapshot.project.meta.start_scene &&
              Object.keys(snapshot.project.scenes).length > 1 && (
                <p className="muted">
                  {t("scene.deleteStartHint")}
                </p>
              )}

            <div className="step-columns">
              <div className="steps">
                <h3>{t("scene.steps")}</h3>
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={(event) => {
                    const from = scene.steps.findIndex((item) => item.id === event.active.id);
                    const to = scene.steps.findIndex((item) => item.id === event.over?.id);
                    if (from < 0 || to < 0 || from === to) return;
                    moveStep(from, to);
                  }}
                >
                  <SortableContext
                    items={scene.steps.map((item) => item.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <ol>
                      {scene.steps.map((item, index) => (
                        <SortableStep
                          key={item.id}
                          step={item}
                          variables={snapshot.project.meta.variables}
                          index={index}
                          active={index === stepIndex}
                          onSelect={() => setStepIndex(index)}
                          onMove={moveStep}
                          onDuplicate={() => duplicateAt(scene.id, index)}
                          onRemove={() => {
                            removeStep(scene.id, index);
                            setStepIndex(Math.max(0, index - 1));
                          }}
                        />
                      ))}
                    </ol>
                  </SortableContext>
                </DndContext>
                <AddStep onAdd={(type) => { addStep(scene.id, type); setStepIndex(scene.steps.length); }} />
              </div>

              <div className="inspector">
                <h3>{t("scene.step")}</h3>
                {step ? (
                  <StepForm
                    key={`${scene.id}-${step.id}`}
                    project={snapshot.project}
                    scene={scene}
                    step={step}
                    assets={snapshot.assets}
                    theme={snapshot.theme}
                    onChange={(next) => updateStep(scene.id, stepIndex, next)}
                  />
                ) : (
                  <p className="muted">{t("scene.noStep")}</p>
                )}

                <h3>{t("scene.afterLast")}</h3>
                <ExitForm
                  project={snapshot.project}
                  scene={scene}
                  exit={scene.exit}
                  theme={snapshot.theme}
                  onChange={(next) => setExit(scene.id, next)}
                />
              </div>
            </div>
          </>
        ) : (
          <p className="muted">{t("scene.select")}</p>
        )}
      </section>
    </div>
  );
}

function variableKindLabel(kind: VariableKind): string {
  return t(kind === "bool" ? "project.kind.bool" : kind === "int" ? "project.kind.int" : "project.kind.text");
}

function SortableStep({
  step,
  variables,
  index,
  active,
  onSelect,
  onMove,
  onDuplicate,
  onRemove,
}: {
  step: Step;
  variables: Variable[];
  index: number;
  active: boolean;
  onSelect: () => void;
  onMove: (from: number, to: number) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: step.id,
  });
  const style = {
    transform: transform
      ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
      : undefined,
    transition,
    opacity: isDragging ? 0.55 : undefined,
  };
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`${isDragging ? "sortable-dragging " : ""}${isOver ? "drop-target" : ""}`.trim() || undefined}
    >
      <button
        type="button"
        className="drag-handle"
        title={t("scene.dragReorder")}
        aria-label={t("scene.reorderStep", { type: getLocale() === "en" ? step.type : t(stepKindKey(step.type)) })}
        {...attributes}
        {...listeners}
        onKeyDown={(event) => {
          if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
          event.preventDefault();
          onMove(index, index + (event.key === "ArrowUp" ? -1 : 1));
        }}
      >
        ⋮⋮
      </button>
      <button className={active ? "step active" : "step"} onClick={onSelect}>
        <span className="step-kind">{t(stepKindKey(step.type))}</span>
        <span>{stepSummary(step, variables)}</span>
      </button>
      <div className="step-buttons">
        <button className="icon" title={t("scene.duplicate")} onClick={onDuplicate}>
          ⧉
        </button>
        <button className="icon danger" title={t("scene.deleteStep")} onClick={onRemove}>
          ×
        </button>
      </div>
    </li>
  );
}

function AddStep({ onAdd }: { onAdd: (type: Step["type"]) => void }) {
  const [type, setType] = useState<Step["type"]>("line");
  return (
    <div className="row add-step">
      <select value={type} onChange={(event) => setType(event.target.value as Step["type"])}>
        {STEP_TYPES.map((item) => (
          <option key={item.type} value={item.type}>
            {t(stepKindKey(item.type))}
          </option>
        ))}
      </select>
      <button onClick={() => onAdd(type)}>{t("scene.addStep")}</button>
    </div>
  );
}


function PlainRichText({ text, fallback }: { text: string; fallback: string }) {
  const [plain, setPlain] = useState("");
  useEffect(() => {
    let cancelled = false;
    void parseRichText(text)
      .then((parsed) => {
        if (!cancelled) setPlain(parsed.plain_text);
      })
      .catch(() => {
        if (!cancelled) setPlain(text);
      });
    return () => {
      cancelled = true;
    };
  }, [text]);
  return <>{plain || fallback}</>;
}

function LineFields({
  project,
  step,
  theme,
  onChange,
}: {
  project: Project;
  step: Extract<Step, { type: "line" }>;
  theme: Theme | null;
  onChange: (step: Step) => void;
}) {
  const characters = Object.values(project.characters);
  const [rememberedSpeaker, setRememberedSpeaker] = useState<string | null>(step.speaker ?? null);
  const line = step as typeof step & { presentation?: string; caption_style?: string };
  const presentation = line.presentation === "caption" ? "caption" : "box";
  const captionStyles = Object.keys(
    ((theme as { captions?: { styles?: Record<string, unknown> } } | null)?.captions?.styles ?? {}) as Record<string, unknown>,
  );
  if (!captionStyles.includes("default")) captionStyles.unshift("default");
  const captionStyle = line.caption_style && captionStyles.includes(line.caption_style)
    ? line.caption_style
    : "default";
  const estimate = paginationEstimate(step.text, theme);
  const update = (patch: Partial<Extract<Step, { type: "line" }>>) => onChange({ ...step, ...patch } as Step);
  const setPresentation = (next: "box" | "caption") => {
    const updated = { ...(step as Record<string, unknown>) };
    if (next === "caption") {
      if (typeof step.speaker === "string" && step.speaker) setRememberedSpeaker(step.speaker);
      updated.presentation = "caption";
      updated.caption_style = captionStyle;
      delete updated.speaker;
    } else {
      delete updated.presentation;
      delete updated.caption_style;
      if (rememberedSpeaker) updated.speaker = rememberedSpeaker;
      else delete updated.speaker;
    }
    onChange(updated as Step);
  };
  return (
    <div className="form">
      <div className="line-presentation">
        <span>{t("scene.presentation")}</span>
        <div className="row">
          <button
            type="button"
            className={`small${presentation === "box" ? " active" : ""}`}
            data-testid="line-box"
            aria-pressed={presentation === "box"}
            onClick={() => setPresentation("box")}
          >
            {t("scene.box")}
          </button>
          <button
            type="button"
            className={`small${presentation === "caption" ? " active" : ""}`}
            data-testid="line-caption"
            aria-pressed={presentation === "caption"}
            onClick={() => setPresentation("caption")}
          >
            {t("scene.caption")}
          </button>
        </div>
      </div>
      {presentation === "caption" ? (
        <label>
          {t("scene.captionStyle")}
          <select
            data-issue-field="caption_style"
            value={captionStyle}
            onChange={(event) =>
              onChange({ ...step, caption_style: event.target.value } as Step)
            }
          >
            {captionStyles.map((style) => (
              <option key={style} value={style}>
                {style}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label>
          {t("scene.speaker")}
          <select
            data-issue-field="speaker"
            value={step.speaker ?? ""}
            onChange={(event) => {
              const speaker = event.target.value === "" ? null : event.target.value;
              setRememberedSpeaker(speaker);
              update({ speaker });
            }}
          >
            <option value="">{t("scene.narration")}</option>
            {characters.map((character) => (
              <option key={character.id} value={character.id}>
                {character.display_name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="rich-label">
        <label htmlFor="line-text-editor">{t("scene.text")}</label>
        <RichTextEditor
          id="line-text-editor"
          field="text"
          value={step.text}
          onChange={(text) => update({ text })}
          theme={theme}
          rows={5}
        />
      </div>
      <div className="line-preview" style={{ width: `min(100%, ${estimate.columns}ch)` }}>
        <PlainRichText text={step.text} fallback={t("scene.dialoguePreview")} />
      </div>
      <p className="muted">
        {t("scene.pages", { pages: tp("scene.pageCount", estimate.pages), lines: tp("scene.lineCount", estimate.lines), columns: estimate.columns })}
      </p>
    </div>
  );
}

function SceneTransitions({
  scene,
  theme,
  onChange,
}: {
  scene: Scene;
  theme: Theme | null;
  onChange: (patch: { enter_transition?: unknown; exit_transition?: unknown }) => void;
}) {
  const inherited = useTransitionInherited(theme, "scene");
  return (
    <details className="scene-transitions" data-testid="scene-transitions">
      <summary>{t("scene.sceneTransitions")}</summary>
      <div className="form">
        <span className="muted">{t("scene.enterTransition")}</span>
        <TransitionPatchEditor
          value={(scene.enter_transition as import("../scene/transitions").TransitionPatch | null) ?? null}
          inherited={inherited}
          context="background"
          onChange={(enter_transition) => onChange({ enter_transition })}
          mode="compact"
        />
        <span className="muted">{t("scene.exitTransition")}</span>
        <TransitionPatchEditor
          value={(scene.exit_transition as import("../scene/transitions").TransitionPatch | null) ?? null}
          inherited={inherited}
          context="background"
          onChange={(exit_transition) => onChange({ exit_transition })}
          mode="compact"
        />
      </div>
    </details>
  );
}

interface StepFormProps {
  project: Project;
  scene: Scene;
  step: Step;
  assets: AssetEntry[];
  theme: Theme | null;
  onChange: (step: Step) => void;
}

function StepForm({ project, scene, step, assets, theme, onChange }: StepFormProps) {
  const inheritedBackground = useTransitionInherited(theme, "background");
  const inheritedShow = useTransitionInherited(theme, "show");
  const inheritedHide = useTransitionInherited(theme, "hide");
  const inheritedMove = useTransitionInherited(theme, "move");
  const inheritedExpression = useTransitionInherited(theme, "expression");
  const inheritedScene = useTransitionInherited(theme, "scene");
  const characters = Object.values(project.characters);
  const variables = project.meta.variables;
  const update = (patch: Partial<Step>) => onChange({ ...step, ...patch } as Step);

  switch (step.type) {
    case "choice":
      return (
        <div className="form">
          <StepChoiceEditor project={project} scene={scene} step={step} theme={theme} onChange={onChange} />
        </div>
      );
    case "camera": {
      const background = scene.steps
        .slice(0, Math.max(0, scene.steps.findIndex((item) => item.id === step.id)) + 1)
        .reverse()
        .find((item) => item.type === "background")?.asset;
      return (
        <div className="form">
          <CameraFields step={step} background={background} onChange={onChange} />
        </div>
      );
    }
    case "camera_shake":
      return (
        <div className="form">
          <CameraShakeFields step={step} onChange={onChange} />
        </div>
      );
    case "scene_effect":
      return (
        <div className="form">
          <SceneEffectFields step={step} onChange={onChange} />
        </div>
      );
    case "insert_show":
      return (
        <div className="form">
          <InsertShowFields project={project} step={step} assets={assets} theme={theme} onChange={onChange} />
        </div>
      );
    case "insert_hide":
      return (
        <div className="form">
          <InsertHideFields step={step} theme={theme} onChange={onChange} />
        </div>
      );
    case "background":
      return (
        <div className="form">
          <AssetField
            field="asset"
            label={t("scene.background")}
            kind="image"
            assets={assets}
            value={step.asset}
            onChange={(asset) => update({ asset })}
          />
          <TransitionPatchEditor
            value={(step as { transition?: import("../scene/transitions").TransitionPatch | null }).transition ?? null}
            inherited={inheritedBackground}
            context="background"
            onChange={(transition) => update({ transition } as Partial<Step>)}
            mode="compact"
          />
        </div>
      );
    case "show": {
      const character = project.characters[step.character];
      return (
        <div className="form">
          <CharacterField
            field="character"
            value={step.character}
            characters={characters}
            onChange={(value) => {
              const expressions = Object.keys(project.characters[value]?.expressions ?? {});
              update({ character: value, expression: expressions[0] ?? "neutral" });
            }}
          />
          <ExpressionField
            field="expression"
            character={character}
            value={step.expression}
            onChange={(expression) => update({ expression })}
          />
          <label>
            {t("scene.position")}
            <select
              data-issue-field="position"
              value={positionMode(step.position)}
              onChange={(event) => {
                const value = event.target.value;
                update({
                  position:
                    value === "left" || value === "center" || value === "right"
                      ? value
                      : customPosition(positionX(step.position)),
                });
              }}
            >
              <option value="left">{t("scene.left")}</option>
              <option value="center">{t("scene.center")}</option>
              <option value="right">{t("scene.right")}</option>
              <option value="custom">{t("scene.custom")}</option>
            </select>
          </label>
          {positionMode(step.position) === "custom" && (
            <div className="condition-row">
              <input
                aria-label={t("scene.customPosition")}
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={positionX(step.position)}
                onChange={(event) =>
                  update({ position: customPosition(Number(event.target.value)) })
                }
              />
              <input
                aria-label={t("scene.customPositionValue")}
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={positionX(step.position)}
                onChange={(event) =>
                  update({ position: customPosition(Number(event.target.value)) })
                }
              />
            </div>
          )}
          <TransitionPatchEditor
            value={(step as { transition?: import("../scene/transitions").TransitionPatch | null }).transition ?? null}
            inherited={inheritedShow}
            context="show"
            onChange={(transition) => update({ transition } as Partial<Step>)}
            mode="compact"
          />
          <TransitionPatchEditor
            value={(step as { move_transition?: import("../scene/transitions").TransitionPatch | null }).move_transition ?? null}
            inherited={inheritedMove}
            context="move"
            onChange={(move_transition) => update({ move_transition } as Partial<Step>)}
            mode="compact"
          />
          <TransitionPatchEditor
            value={(step as { expression_transition?: import("../scene/transitions").TransitionPatch | null }).expression_transition ?? null}
            inherited={inheritedExpression}
            context="expression"
            onChange={(expression_transition) => update({ expression_transition } as Partial<Step>)}
            mode="compact"
          />
        </div>
      );
    }
    case "hide":
      return (
        <div className="form">
          <CharacterField
            field="character"
            value={step.character}
            characters={characters}
            onChange={(value) => update({ character: value })}
          />
          <TransitionPatchEditor
            value={(step as { transition?: import("../scene/transitions").TransitionPatch | null }).transition ?? null}
            inherited={inheritedHide}
            context="hide"
            onChange={(transition) => update({ transition } as Partial<Step>)}
            mode="compact"
          />
        </div>
      );
    case "line":
      return <LineFields project={project} step={step} theme={theme} onChange={onChange} />;
    case "music":
      return (
        <div className="form">
          <AssetField
            field="asset"
            label={t("scene.music")}
            kind="audio"
            assets={assets}
            value={step.asset ?? ""}
            allowEmpty
            emptyLabel={t("scene.stopMusic")}
            onChange={(asset) => update({ asset: asset || null })}
          />
          <label className="checkbox">
            <input
              type="checkbox"
              checked={step.loop}
              onChange={(event) => update({ loop: event.target.checked })}
            />
            {t("scene.loop")}
          </label>
        </div>
      );
    case "sound":
      return (
        <div className="form">
          <AssetField
            field="asset"
            label={t("scene.sound")}
            kind="audio"
            assets={assets}
            value={step.asset}
            onChange={(asset) => update({ asset })}
          />
        </div>
      );
    case "jump":
      return (
        <div className="form">
          <label>
            {t("scene.targetScene")}
            <SceneSelect
              field="to"
              scenes={Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id))}
              value={step.to}
              onChange={(to) => update({ to })}
            />
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={Boolean(step.when)}
              onChange={(event) =>
                update({ when: event.target.checked ? emptyCondition() : null })
              }
            />
            {t("scene.onlyWhen")}
          </label>
          {step.when && (
            <ConditionsEditor
              variables={variables}
              condition={step.when}
              onChange={(when) => update({ when })}
            />
          )}
          <TransitionPatchEditor
            value={(step as { transition?: import("../scene/transitions").TransitionPatch | null }).transition ?? null}
            inherited={inheritedScene}
            context="background"
            onChange={(transition) => update({ transition } as Partial<Step>)}
            mode="compact"
          />
        </div>
      );
    case "set":
      return (
        <div className="form">
          <label>
            {t("scene.variable")}
            <VariableSelect
              field="variable"
              variables={variables}
              value={step.variable}
              onChange={(variable) =>
                update({ variable, value: defaultFor(findVariable(variables, variable)) })
              }
            />
          </label>
          <ValueField
            field="value"
            variables={variables}
            variable={step.variable}
            value={step.value}
            onChange={(value) => update({ value })}
          />
        </div>
      );
  }
  return null;
}

const EASING_OPTIONS = ["linear", "ease_in", "ease_out", "ease_in_out"] as const;

function CameraFields({
  step,
  background,
  onChange,
}: {
  step: Extract<Step, { type: "camera" }>;
  background?: string;
  onChange: (step: Step) => void;
}) {
  const api = useEditor((state) => state.api);
  const [bgUrl, setBgUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setBgUrl(null);
    if (!background) return;
    void api.assetPreview(background).then((url) => { if (alive) setBgUrl(url); });
    return () => { alive = false; };
  }, [api, background]);
  const zoom = Number(step.zoom ?? 1);
  const x = Number(step.x ?? 0.5);
  const y = Number(step.y ?? 0.5);
  const duration = Number(step.duration_ms ?? 0);
  const update = (patch: Partial<Extract<Step, { type: "camera" }>>) => onChange({ ...step, ...patch });
  function pick(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    update({ x: Math.round(nx * 100) / 100, y: Math.round(ny * 100) / 100 });
  }
  return (
    <>
      <label>
        {t("scene.cameraZoom")}: {zoom.toFixed(2)}×
        <div className="row">
          <input type="range" min={1} max={8} step={0.1} value={zoom} onChange={(event) => update({ zoom: Number(event.target.value) })} />
          <input type="number" min={1} max={8} step={0.1} value={zoom} onChange={(event) => update({ zoom: Number(event.target.value) })} aria-label={t("scene.cameraZoom")} />
        </div>
      </label>
      <div className="camera-focus">
        <span>{t("scene.cameraFocus")}: ({x.toFixed(2)}, {y.toFixed(2)})</span>
        {bgUrl && (
          <div
            className="camera-focus-image"
            style={{ backgroundImage: `url(${bgUrl})` }}
            onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); pick(event); }}
            onPointerMove={(event) => { if (event.buttons === 1) pick(event); }}
            data-testid="camera-focus-picker"
            title={t("scene.cameraFocusHint")}
          >
            <span className="camera-focus-dot" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
          </div>
        )}
        {!bgUrl && <span className="muted">{t("scene.cameraFocusHint")}</span>}
        <div className="row">
          <label>
            X
            <input type="range" min={0} max={1} step={0.01} value={x} onChange={(event) => update({ x: Number(event.target.value) })} />
          </label>
          <input type="number" min={0} max={1} step={0.01} value={x} onChange={(event) => update({ x: Number(event.target.value) })} aria-label="X" />
          <label>
            Y
            <input type="range" min={0} max={1} step={0.01} value={y} onChange={(event) => update({ y: Number(event.target.value) })} />
          </label>
          <input type="number" min={0} max={1} step={0.01} value={y} onChange={(event) => update({ y: Number(event.target.value) })} aria-label="Y" />
        </div>
      </div>
      <label>
        {t("scene.cameraDuration")}
        <div className="row">
          <input type="range" min={0} max={5000} step={50} value={duration} onChange={(event) => update({ duration_ms: Number(event.target.value) })} />
          <input type="number" min={0} max={5000} step={50} value={duration} onChange={(event) => update({ duration_ms: Number(event.target.value) })} aria-label={t("scene.cameraDuration")} />
        </div>
      </label>
      <label>
        {t("scene.cameraEasing")}
        <select value={step.easing ?? "linear"} onChange={(event) => update({ easing: event.target.value as Extract<Step, { type: "camera" }> extends { easing?: infer E } ? E : never })}>
          {EASING_OPTIONS.map((value) => (
            <option key={value} value={value}>{t(value === "linear" ? "easing.linear" : value === "ease_in" ? "easing.ease_in" : value === "ease_out" ? "easing.ease_out" : "easing.ease_in_out")}</option>
          ))}
        </select>
      </label>
      <label className="checkbox">
        <input type="checkbox" checked={Boolean(step.wait)} onChange={(event) => update({ wait: event.target.checked })} />
        {t("scene.cameraWait")}
      </label>
    </>
  );
}

function CameraShakeFields({
  step,
  onChange,
}: {
  step: Extract<Step, { type: "camera_shake" }>;
  onChange: (step: Step) => void;
}) {
  const update = (patch: Partial<Extract<Step, { type: "camera_shake" }>>) => onChange({ ...step, ...patch });
  return (
    <>
      <label>
        {t("scene.cameraShakeStrength")}: {step.strength.toFixed(2)}
        <div className="row">
          <input type="range" min={0} max={1} step={0.01} value={step.strength} onChange={(event) => update({ strength: Number(event.target.value) })} />
          <input type="number" min={0} max={1} step={0.01} value={step.strength} onChange={(event) => update({ strength: Number(event.target.value) })} aria-label={t("scene.cameraShakeStrength")} />
        </div>
      </label>
      <label>
        {t("scene.cameraShakeDuration")}
        <div className="row">
          <input type="range" min={0} max={5000} step={50} value={step.duration_ms} onChange={(event) => update({ duration_ms: Number(event.target.value) })} />
          <input type="number" min={0} max={5000} step={50} value={step.duration_ms} onChange={(event) => update({ duration_ms: Number(event.target.value) })} aria-label={t("scene.cameraShakeDuration")} />
        </div>
      </label>
    </>
  );
}

function SceneEffectFields({
  step,
  onChange,
}: {
  step: Extract<Step, { type: "scene_effect" }>;
  onChange: (step: Step) => void;
}) {
  const update = (patch: Partial<Extract<Step, { type: "scene_effect" }>>) => onChange({ ...step, ...patch });
  function setOptional(key: "blur" | "dim" | "tint" | "tint_strength" | "desaturate", value: number | string | null) {
    const next = { ...step } as Record<string, unknown>;
    if (value === null) delete next[key];
    else next[key] = value;
    onChange(next as Step);
  }
  const easing = step.easing ?? "linear";
  const duration = step.duration_ms ?? 0;
  return (
    <>
      <div className="effect-row">
        <label className="checkbox">
          <input
            type="checkbox"
            aria-label={t("scene.effectApply", { field: t("scene.effectBlur") })}
            checked={step.blur != null}
            onChange={(event) => setOptional("blur", event.target.checked ? 8 : null)}
          />
          {t("scene.effectBlur")}
        </label>
        {step.blur != null && (
          <div className="row">
            <input type="range" min={0} max={24} step={0.5} value={step.blur} aria-label={t("scene.effectBlur")} onChange={(event) => update({ blur: Number(event.target.value) })} />
            <input type="number" min={0} max={24} step={0.5} data-issue-field="blur" value={step.blur} onChange={(event) => update({ blur: Math.max(0, Math.min(24, Number(event.target.value) || 0)) })} />
          </div>
        )}
      </div>
      <div className="effect-row">
        <label className="checkbox">
          <input
            type="checkbox"
            aria-label={t("scene.effectApply", { field: t("scene.effectDim") })}
            checked={step.dim != null}
            onChange={(event) => setOptional("dim", event.target.checked ? 0.25 : null)}
          />
          {t("scene.effectDim")}
        </label>
        {step.dim != null && (
          <div className="row">
            <input type="range" min={0} max={1} step={0.01} value={step.dim} aria-label={t("scene.effectDim")} onChange={(event) => update({ dim: Number(event.target.value) })} />
            <input type="number" min={0} max={1} step={0.01} data-issue-field="dim" value={step.dim} onChange={(event) => update({ dim: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })} />
          </div>
        )}
      </div>
      <div className="effect-row">
        <label className="checkbox">
          <input
            type="checkbox"
            aria-label={t("scene.effectApply", { field: t("scene.effectTint") })}
            checked={step.tint != null}
            onChange={(event) => {
              if (event.target.checked) {
                onChange({ ...step, tint: "#204060", tint_strength: step.tint_strength ?? 0.15 });
              } else {
                const next = { ...step } as Record<string, unknown>;
                delete next.tint;
                delete next.tint_strength;
                onChange(next as Step);
              }
            }}
          />
          {t("scene.effectTint")}
        </label>
        {step.tint != null && (
          <div className="row">
            <input type="color" aria-label={t("scene.effectTint")} value={step.tint} onChange={(event) => update({ tint: event.target.value })} />
            <input type="text" className="color-text" data-issue-field="tint" value={step.tint} onChange={(event) => update({ tint: event.target.value })} aria-label={`${t("scene.effectTint")} #rrggbb`} />
          </div>
        )}
      </div>
      {step.tint != null && (
        <label>
          {t("scene.effectTintStrength")}: {Number(step.tint_strength ?? 0).toFixed(2)}
          <div className="row">
            <input type="range" min={0} max={1} step={0.01} value={step.tint_strength ?? 0} onChange={(event) => update({ tint_strength: Number(event.target.value) })} />
            <input type="number" min={0} max={1} step={0.01} data-issue-field="tint_strength" value={step.tint_strength ?? 0} onChange={(event) => update({ tint_strength: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })} />
          </div>
        </label>
      )}
      <div className="effect-row">
        <label className="checkbox">
          <input
            type="checkbox"
            aria-label={t("scene.effectApply", { field: t("scene.effectDesaturate") })}
            checked={step.desaturate != null}
            onChange={(event) => setOptional("desaturate", event.target.checked ? 0.5 : null)}
          />
          {t("scene.effectDesaturate")}
        </label>
        {step.desaturate != null && (
          <div className="row">
            <input type="range" min={0} max={1} step={0.01} value={step.desaturate} aria-label={t("scene.effectDesaturate")} onChange={(event) => update({ desaturate: Number(event.target.value) })} />
            <input type="number" min={0} max={1} step={0.01} data-issue-field="desaturate" value={step.desaturate} onChange={(event) => update({ desaturate: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })} />
          </div>
        )}
      </div>
      <label>
        {t("scene.effectDuration")}
        <div className="row">
          <input type="range" min={0} max={5000} step={50} value={duration} onChange={(event) => update({ duration_ms: Number(event.target.value) })} />
          <input type="number" min={0} max={5000} step={50} data-issue-field="duration_ms" value={step.duration_ms ?? 0} onChange={(event) => update({ duration_ms: Math.max(0, Math.min(5000, Number(event.target.value) || 0)) })} />
        </div>
      </label>
      <label>
        {t("scene.effectEasing")}
        <select
          data-issue-field="easing"
          value={step.easing ?? "linear"}
          onChange={(event) => update({ easing: event.target.value as NonNullable<Extract<Step, { type: "scene_effect" }>["easing"]> })}
        >
          {EASING_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {t(value === "linear" ? "easing.linear" : value === "ease_in" ? "easing.ease_in" : value === "ease_out" ? "easing.ease_out" : "easing.ease_in_out")}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function InsertShowFields({
  project,
  step,
  assets,
  theme,
  onChange,
}: {
  project: Project;
  step: Extract<Step, { type: "insert_show" }>;
  assets: AssetEntry[];
  theme: Theme | null;
  onChange: (step: Step) => void;
}) {
  const update = (patch: Partial<Extract<Step, { type: "insert_show" }>>) => onChange({ ...step, ...patch });
  const inherited = useTransitionInherited(theme, "insert");
  const characters = Object.values(project.characters);
  const bound = step.character != null || step.expression != null;
  const styles = Object.keys({
    ...(((DEFAULT_THEME as { inserts?: { styles?: Record<string, unknown> } }).inserts?.styles) ?? {}),
    ...(((theme as { inserts?: { styles?: Record<string, unknown> } } | null)?.inserts?.styles ?? {}) as Record<string, unknown>),
  });
  if (!styles.includes("default")) styles.unshift("default");
  if (step.style && !styles.includes(step.style)) styles.push(step.style);
  const x = Number(step.position?.x ?? 0.5);
  const y = Number(step.position?.y ?? 0.43);
  const width = Number(step.width ?? 0.24);
  const height = step.height == null ? "" : String(step.height);
  return (
    <>
      <label>
        {t("scene.insertId")}
        <input data-issue-field="insert" value={step.insert} onChange={(event) => update({ insert: event.target.value })} />
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          data-testid="insert-bind-character"
          checked={bound}
          onChange={(event) => {
            if (event.target.checked) {
              const first = characters[0];
              const expression = first ? Object.keys(first.expressions)[0] ?? "" : "";
              update({ character: first?.id ?? "", expression, asset: null });
            } else {
              update({ character: null, expression: null });
            }
          }}
        />
        {t("scene.bindToCharacter")}
      </label>
      {bound ? (
        <>
          <p className="muted">{t("scene.insertLinkedHint")}</p>
          <CharacterField
            field="character"
            value={step.character ?? ""}
            characters={characters}
            onChange={(character) => {
              const expression = Object.keys(project.characters[character]?.expressions ?? {})[0] ?? "";
              update({ character, expression });
            }}
          />
          <ExpressionField
            field="expression"
            character={project.characters[step.character ?? ""]}
            value={step.expression ?? ""}
            onChange={(expression) => update({ expression })}
          />
        </>
      ) : (
        <AssetPicker
          label={t("scene.insertImage")}
          kind="image"
          assets={assets}
          value={step.asset ?? null}
          field="asset"
          allowEmpty
          onChange={(asset) => update({ asset: asset ?? null })}
        />
      )}
      <label>
        {t("scene.insertStyle")}
        <select data-issue-field="style" value={step.style || "default"} onChange={(event) => update({ style: event.target.value })}>
          {styles.map((style) => (
            <option key={style} value={style}>
              {style}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <label>
          {t("scene.insertX")}
          <input type="number" min={0} max={1} step={0.01} data-issue-field="position" value={x} onChange={(event) => update({ position: { x: Math.max(0, Math.min(1, Number(event.target.value) || 0)), y } })} />
        </label>
        <label>
          {t("scene.insertY")}
          <input type="number" min={0} max={1} step={0.01} value={y} onChange={(event) => update({ position: { x, y: Math.max(0, Math.min(1, Number(event.target.value) || 0)) } })} />
        </label>
      </div>
      <label>
        {t("scene.insertWidth")}
        <div className="row">
          <input type="range" min={0.01} max={1} step={0.01} value={width} onChange={(event) => update({ width: Number(event.target.value) })} />
          <input type="number" min={0.01} max={1} step={0.01} data-issue-field="width" value={width} onChange={(event) => update({ width: Math.max(0.01, Math.min(1, Number(event.target.value) || 0.01)) })} />
        </div>
      </label>
      <label>
        {t("scene.insertHeight")}
        <input
          type="number"
          min={0.01}
          max={1}
          step={0.01}
          data-issue-field="height"
          value={height}
          onChange={(event) => {
            const raw = event.target.value;
            update({ height: raw === "" ? null : Math.max(0.01, Math.min(1, Number(raw) || 0.01)) });
          }}
        />
      </label>
      <label>
        {t("scene.insertZ")}
        <input type="number" step={1} value={step.z} onChange={(event) => update({ z: Math.trunc(Number(event.target.value) || 0) })} />
      </label>
      <TransitionPatchEditor
        value={step.transition ?? null}
        inherited={inherited}
        context="insert"
        onChange={(transition) => update({ transition: transition as Extract<Step, { type: "insert_show" }>["transition"] })}
      />
    </>
  );
}

function InsertHideFields({
  step,
  theme,
  onChange,
}: {
  step: Extract<Step, { type: "insert_hide" }>;
  theme: Theme | null;
  onChange: (step: Step) => void;
}) {
  const update = (patch: Partial<Extract<Step, { type: "insert_hide" }>>) => onChange({ ...step, ...patch });
  const inherited = useTransitionInherited(theme, "insert");
  return (
    <>
      <label>
        {t("scene.insertId")}
        <input data-issue-field="insert" value={step.insert} onChange={(event) => update({ insert: event.target.value })} />
      </label>
      <TransitionPatchEditor
        value={step.transition ?? null}
        inherited={inherited}
        context="insert"
        onChange={(transition) => update({ transition: transition as Extract<Step, { type: "insert_show" }>["transition"] })}
      />
    </>
  );
}

function findVariable(variables: Variable[], id: string): Variable | undefined {
  return variables.find((variable) => variable.id === id);
}

function VariableSelect({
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
            {variable.id} ({variableKindLabel(variable.kind)})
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

function ValueField({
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

function CharacterField({
  value,
  characters,
  field,
  onChange,
}: {
  value: string;
  characters: { id: string; display_name: string }[];
  field?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label>
      {t("scene.character")}
      <select
        data-issue-field={field}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {characters.length === 0 && <option value="">{t("scene.noCharacters")}</option>}
        {characters.map((character) => (
          <option key={character.id} value={character.id}>
            {character.display_name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ExpressionField({
  field,
  character,
  value,
  onChange,
}: {
  field?: string;
  character: import("../gen/Character").Character | undefined;
  value: string;
  onChange: (value: string) => void;
}) {
  const expressions = Object.entries(character?.expressions ?? {});
  const current = expressions.find(([name]) => name === value);
  return (
    <div className="expression-picker" data-issue-field={field} tabIndex={0}>
      <span>{t("scene.expression")}</span>
      <div className="expression-picker-current">
        {current ? (
          <AssetThumb asset={{ path: current[1], kind: "image", bytes: 0 }} />
        ) : (
          <span className="asset-thumb kind" aria-hidden="true">
            ?
          </span>
        )}
        <strong>{value || t("scene.noneExpression")}</strong>
      </div>
      <div className="expression-picker-options">
        {expressions.map(([name, path]) => (
          <button
            key={name}
            type="button"
            className={name === value ? "active" : undefined}
            aria-pressed={name === value}
            aria-label={t("scene.expression") + ` ${name}`}
            onClick={() => onChange(name)}
          >
            <AssetThumb asset={{ path, kind: "image", bytes: 0 }} />
            <span>{name}</span>
          </button>
        ))}
        {expressions.length === 0 && <span className="muted">{t("scene.noExpressions")}</span>}
      </div>
    </div>
  );
}

function AssetField({
  label,
  kind,
  assets,
  value,
  field,
  onChange,
  allowEmpty = false,
}: {
  label: string;
  kind: AssetEntry["kind"];
  assets: AssetEntry[];
  value: string;
  field?: string;
  onChange: (value: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
}) {
  return (
    <AssetPicker
      label={label}
      kind={kind as "image" | "audio"}
      assets={assets}
      value={value || null}
      field={field}
      allowEmpty={allowEmpty}
      onChange={(path) => onChange(path ?? "")}
    />
  );
}

function ExitForm({
  project,
  scene,
  exit,
  theme,
  onChange,
}: {
  project: Project;
  scene: Scene;
  exit: Exit;
  theme: Theme | null;
  onChange: (exit: Exit) => void;
}) {
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  return (
    <div className="form">
      <label>
        {t("scene.exitType")}
        <select
          data-issue-field="exit"
          value={exit.type}
          onChange={(event) =>
            onChange(createExit(event.target.value as Exit["type"], project, scene.id))
          }
        >
          {EXIT_TYPES.map((item) => (
            <option key={item.type} value={item.type}>
              {t(item.type === "goto" ? "exit.goto" : item.type === "choice" ? "exit.choice" : item.type === "branch" ? "exit.branch" : "exit.end")}
            </option>
          ))}
        </select>
      </label>
      {exit.type === "goto" && (
        <label>
          {t("scene.targetScene")}
          <SceneSelect
            field="target"
            scenes={scenes}
            value={exit.scene}
            onChange={(target) => onChange({ ...exit, scene: target })}
          />
        </label>
      )}
      {exit.type === "choice" && (
        <ChoiceEditor project={project} scene={scene} exit={exit} theme={theme} onChange={onChange} />
      )}
      {exit.type === "branch" && (
        <BranchEditor project={project} scene={scene} exit={exit} onChange={onChange} />
      )}
    </div>
  );
}

function StepChoiceEditor({
  project,
  scene,
  step,
  theme,
  onChange,
}: {
  project: Project;
  scene: Scene;
  step: Extract<Step, { type: "choice" }>;
  theme: Theme | null;
  onChange: (step: Step) => void;
}) {
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const update = (index: number, option: StepChoiceOption) => {
    onChange({
      ...step,
      options: step.options.map((current, currentIndex) =>
        currentIndex === index ? option : current,
      ),
    });
  };
  const move = (from: number, to: number) => {
    onChange({ ...step, options: reorderItems(step.options, from, to) });
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>(
          `[data-reorder-step-option="${to + 1}"]`,
        )
        ?.focus();
    });
  };
  return (
    <div className="nested">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={(event) => {
          const from = Number(String(event.active.id).replace("step-choice-", ""));
          const to = Number(String(event.over?.id ?? "").replace("step-choice-", ""));
          if (Number.isNaN(from) || Number.isNaN(to) || from === to) return;
          move(from, to);
        }}
      >
        <SortableContext
          items={step.options.map((_, index) => `step-choice-${index}`)}
          strategy={verticalListSortingStrategy}
        >
          {step.options.map((option, index) => (
            <SortableStepChoice
              key={`step-choice-${index}`}
              option={option}
              index={index}
              project={project}
              scene={scene}
              scenes={scenes}
              theme={theme}
              onUpdate={(next) => update(index, next)}
              onRemove={() =>
                onChange({ ...step, options: step.options.filter((_, i) => i !== index) })
              }
              onMove={move}
            />
          ))}
        </SortableContext>
      </DndContext>
      <button
        className="small"
        onClick={() =>
          onChange({
            ...step,
            options: [...step.options, createStepChoiceOption(project, scene.id)],
          })
        }
      >
        {t("scene.addOption")}
      </button>
    </div>
  );
}

function SortableStepChoice({
  option,
  index,
  project,
  scene,
  scenes,
  theme,
  onUpdate,
  onRemove,
  onMove,
}: {
  option: StepChoiceOption;
  index: number;
  project: Project;
  scene: Scene;
  scenes: Scene[];
  theme: Theme | null;
  onUpdate: (option: StepChoiceOption) => void;
  onRemove: () => void;
  onMove: (from: number, to: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: `step-choice-${index}`,
  });
  const inheritedScene = useTransitionInherited(theme, "scene");
  const goto = typeof option.then === "object" ? option.then.goto : null;
  return (
    <div
      ref={setNodeRef}
      className={`nested-item sortable-option${isOver ? " drop-target" : ""}`}
      style={{
        transform: transform
          ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
          : undefined,
        transition,
        opacity: isDragging ? 0.55 : undefined,
      }}
    >
      <button
        type="button"
        className="drag-handle"
        title={t("scene.dragReorder")}
        aria-label={t("scene.reorderStepOption", { number: index + 1 })} data-reorder-step-option={index + 1}
        {...attributes}
        {...listeners}
        onKeyDown={(event) => {
          if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
          event.preventDefault();
          onMove(index, index + (event.key === "ArrowUp" ? -1 : 1));
        }}
      >
        ⋮⋮
      </button>
      <div className="row spread">
        <strong>{t("scene.option", { number: index + 1 })}</strong>
        <button className="icon danger" onClick={onRemove}>
          ×
        </button>
      </div>
      <div className="rich-label">
        <label htmlFor={`step-option-label-${index}`}>{t("scene.label")}</label>
        <RichTextEditor
          id={`step-option-label-${index}`}
          field={`options[${index}].label`}
          value={option.label}
          onChange={(label) => onUpdate({ ...option, label })}
          theme={theme}
          choice
          rows={2}
        />
      </div>
      <label>
        {t("scene.then")}
        <select
          value={goto === null ? "continue" : "goto"}
          onChange={(event) =>
            onUpdate({
              ...option,
              then:
                event.target.value === "continue"
                  ? "continue"
                  : { goto: Object.keys(project.scenes).find((id) => id !== scene.id) ?? scene.id },
            })
          }
        >
          <option value="continue">{t("scene.continueDialogue")}</option>
          <option value="goto">{t("scene.goToScene")}</option>
        </select>
      </label>
      {goto !== null && (
        <>
          <label>
            {t("scene.targetScene")}
            <SceneSelect
              field={`options[${index}].then.goto`}
              scenes={scenes}
              value={goto}
              onChange={(target) => onUpdate({ ...option, then: { goto: target } })}
            />
          </label>
          <TransitionPatchEditor
            value={(option.transition as import("../scene/transitions").TransitionPatch | null) ?? null}
            inherited={inheritedScene}
            context="background"
            field={`options[${index}].transition`}
            onChange={(next) => onUpdate({ ...option, transition: next as StepChoiceOption["transition"] })}
            mode="compact"
          />
        </>
      )}
      {goto === null && <p className="muted">{t("scene.continueIgnoresTransition")}</p>}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={Boolean(option.condition)}
          onChange={(event) =>
            onUpdate({
              ...option,
              condition: event.target.checked ? emptyCondition() : null,
            })
          }
        />
        {t("scene.onlyShowWhen")}
      </label>
      {option.condition && (
        <ConditionsEditor
          variables={project.meta.variables}
          condition={option.condition}
          onChange={(condition) => onUpdate({ ...option, condition })}
        />
      )}
      <EffectsEditor
        variables={project.meta.variables}
        effects={option.effects ?? []}
        onChange={(effects) => onUpdate({ ...option, effects })}
      />
    </div>
  );
}

function SceneSelect({
  scenes,
  value,
  field,
  onChange,
}: {
  scenes: Scene[];
  value: string;
  field?: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      data-issue-field={field}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {scenes.map((scene) => (
        <option key={scene.id} value={scene.id}>
          {scene.title} ({scene.id})
        </option>
      ))}
    </select>
  );
}

function ChoiceEditor({
  project,
  scene,
  exit,
  theme,
  onChange,
}: {
  project: Project;
  scene: Scene;
  exit: Extract<Exit, { type: "choice" }>;
  theme: Theme | null;
  onChange: (exit: Exit) => void;
}) {
  const scenes = Object.values(project.scenes).sort((a: Scene, b: Scene) => a.id.localeCompare(b.id));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const update = (index: number, option: ChoiceOption) => {
    onChange({
      ...exit,
      options: exit.options.map((current, currentIndex) =>
        currentIndex === index ? option : current,
      ),
    });
  };
  const move = (from: number, to: number) => {
    onChange({ ...exit, options: reorderItems(exit.options, from, to) });
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>(
          `[data-reorder-option="${to + 1}"]`,
        )
        ?.focus();
    });
  };
  return (
    <div className="nested">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={(event) => {
          const from = Number(String(event.active.id).replace("choice-", ""));
          const to = Number(String(event.over?.id ?? "").replace("choice-", ""));
          if (Number.isNaN(from) || Number.isNaN(to) || from === to) return;
          move(from, to);
        }}
      >
        <SortableContext
          items={exit.options.map((_, index) => `choice-${index}`)}
          strategy={verticalListSortingStrategy}
        >
          {exit.options.map((option, index) => (
            <SortableChoice
              key={`choice-${index}`}
              option={option}
              index={index}
              project={project}
              scene={scene}
              scenes={scenes}
              theme={theme}
              onUpdate={(next) => update(index, next)}
              onRemove={() =>
                onChange({ ...exit, options: exit.options.filter((_, i) => i !== index) })
              }
              onMove={move}
            />
          ))}
        </SortableContext>
      </DndContext>
      <button
        className="small"
        onClick={() =>
          onChange({ ...exit, options: [...exit.options, createChoiceOption(project, scene.id)] })
        }
      >
        {t("scene.addOption")}
      </button>
    </div>
  );
}

function SortableChoice({
  option,
  index,
  project,
  scene,
  scenes,
  theme,
  onUpdate,
  onRemove,
  onMove,
}: {
  option: ChoiceOption;
  index: number;
  project: Project;
  scene: Scene;
  scenes: Scene[];
  theme: Theme | null;
  onUpdate: (option: ChoiceOption) => void;
  onRemove: () => void;
  onMove: (from: number, to: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: `choice-${index}`,
  });
  const inheritedScene = useTransitionInherited(theme, "scene");
  return (
    <div
      ref={setNodeRef}
      className={`nested-item sortable-option${isOver ? " drop-target" : ""}`}
      style={{
        transform: transform
          ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
          : undefined,
        transition,
        opacity: isDragging ? 0.55 : undefined,
      }}
    >
      <button
        type="button"
        className="drag-handle"
        title={t("scene.dragReorder")}
        aria-label={t("scene.reorderOption", { number: index + 1 })} data-reorder-option={index + 1}
        {...attributes}
        {...listeners}
        onKeyDown={(event) => {
          if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
          event.preventDefault();
          onMove(index, index + (event.key === "ArrowUp" ? -1 : 1));
        }}
      >
        ⋮⋮
      </button>
      <div className="row spread">
        <strong>{t("scene.option", { number: index + 1 })}</strong>
        <button className="icon danger" onClick={onRemove}>
          ×
        </button>
      </div>
      <div className="rich-label">
        <label htmlFor={`exit-option-label-${index}`}>{t("scene.label")}</label>
        <RichTextEditor
          id={`exit-option-label-${index}`}
          field={`options[${index}].text`}
          value={option.text}
          onChange={(text) => onUpdate({ ...option, text })}
          theme={theme}
          choice
          rows={2}
        />
      </div>
      <label>
        {t("scene.targetScene")}
        <SceneSelect
          field={`options[${index}].target`}
          scenes={scenes}
          value={option.target}
          onChange={(target) => onUpdate({ ...option, target })}
        />
      </label>
      <TransitionPatchEditor
        value={(option.transition as import("../scene/transitions").TransitionPatch | null) ?? null}
        inherited={inheritedScene}
        context="background"
        field={`options[${index}].transition`}
        onChange={(next) => onUpdate({ ...option, transition: next as ChoiceOption["transition"] })}
        mode="compact"
      />
      <label className="checkbox">
        <input
          type="checkbox"
          checked={Boolean(option.condition)}
          onChange={(event) =>
            onUpdate({
              ...option,
              condition: event.target.checked ? emptyCondition() : null,
            })
          }
        />
        {t("scene.onlyShowWhen")}
      </label>
      {option.condition && (
        <ConditionsEditor
          variables={project.meta.variables}
          condition={option.condition}
          onChange={(condition) => onUpdate({ ...option, condition })}
        />
      )}
      <EffectsEditor
        variables={project.meta.variables}
        effects={option.effects ?? []}
        onChange={(effects) => onUpdate({ ...option, effects })}
      />
    </div>
  );
}

function BranchEditor({
  project,
  scene,
  exit,
  onChange,
}: {
  project: Project;
  scene: Scene;
  exit: Extract<Exit, { type: "branch" }>;
  onChange: (exit: Exit) => void;
}) {
  const scenes = Object.values(project.scenes).sort((a: Scene, b: Scene) => a.id.localeCompare(b.id));
  const update = (index: number, branchCase: BranchCase) => {
    onChange({
      ...exit,
      cases: exit.cases.map((current, currentIndex) =>
        currentIndex === index ? branchCase : current,
      ),
    });
  };
  return (
    <div className="nested">
      {exit.cases.map((branchCase, index) => (
        <div className="nested-item" key={index}>
          <div className="row spread">
            <strong>{t("scene.case", { number: index + 1 })}</strong>
            <button
              className="icon danger"
              onClick={() =>
                onChange({ ...exit, cases: exit.cases.filter((_, i) => i !== index) })
              }
            >
              ×
            </button>
          </div>
          <ConditionsEditor
            variables={project.meta.variables}
            condition={branchCase.condition}
            onChange={(condition) => update(index, { ...branchCase, condition })}
          />
          <label>
            {t("scene.targetScene")}
            <SceneSelect
              field={`cases[${index}].target`}
              scenes={scenes}
              value={branchCase.target}
              onChange={(target) => update(index, { ...branchCase, target })}
            />
          </label>
        </div>
      ))}
      <button
        className="small"
        onClick={() =>
          onChange({ ...exit, cases: [...exit.cases, createBranchCase(project, scene.id)] })
        }
      >
        {t("scene.addCase")}
      </button>
      <label>
        {t("scene.defaultTarget")}
        <SceneSelect
          field="default"
          scenes={scenes}
          value={exit.default}
          onChange={(target) => onChange({ ...exit, default: target })}
        />
      </label>
    </div>
  );
}

function ConditionsEditor({
  variables,
  condition,
  onChange,
}: {
  variables: Variable[];
  condition: Condition;
  onChange: (condition: Condition) => void;
}) {
  const update = (index: number, comparison: Comparison) => {
    onChange({
      all: condition.all.map((current, currentIndex) =>
        currentIndex === index ? comparison : current,
      ),
    });
  };
  return (
    <div className="nested">
      <span className="muted">{t("scene.allTrue")}</span>
      {condition.all.map((comparison, index) => (
        <div className="condition-row" key={index}>
          <VariableSelect
            variables={variables}
            value={comparison.variable}
            onChange={(variable) =>
              update(index, {
                ...comparison,
                variable,
                value: defaultFor(findVariable(variables, variable)),
              })
            }
          />
          <select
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
            onChange={(value) => update(index, { ...comparison, value })}
          />
          <button
            className="icon danger"
            title={t("scene.removeCondition")}
            onClick={() =>
              onChange({ all: condition.all.filter((_, i) => i !== index) })
            }
          >
            ×
          </button>
        </div>
      ))}
      <button
        className="small"
        onClick={() => onChange({ all: [...condition.all, defaultComparison(variables)] })}
      >
        {t("scene.addCondition")}
      </button>
    </div>
  );
}

function EffectsEditor({
  variables,
  effects,
  onChange,
}: {
  variables: Variable[];
  effects: Effect[];
  onChange: (effects: Effect[]) => void;
}) {
  const update = (index: number, effect: Effect) => {
    onChange(effects.map((current, currentIndex) => (currentIndex === index ? effect : current)));
  };
  return (
    <div className="nested">
      <span className="muted">{t("scene.whenChosen")}</span>
      {effects.map((effect, index) => (
        <div className="condition-row" key={index}>
          <VariableSelect
            variables={variables}
            value={effect.variable}
            onChange={(variable) =>
              update(index, {
                type: "set",
                variable,
                value: defaultFor(findVariable(variables, variable)),
              })
            }
          />
          <span>=</span>
          <ValueField
            variables={variables}
            variable={effect.variable}
            value={effect.value}
            onChange={(value) => update(index, { type: "set", variable: effect.variable, value })}
          />
          <button
            className="icon danger"
            title={t("scene.removeEffect")}
            onClick={() => onChange(effects.filter((_, i) => i !== index))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        className="small"
        onClick={() => onChange([...effects, defaultEffect(variables)])}
      >
        {t("scene.addEffect")}
      </button>
    </div>
  );
}
