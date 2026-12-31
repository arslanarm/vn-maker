import { expressionLabel } from "../scene/expressionLabel";
import { useEffect, useMemo, useRef, useState } from "react";
import { sceneOptionLabel } from "../project/references";
import { askDeleteScene, deleteSceneRefusal } from "../scene/askDeleteScene";
import type { BranchCase } from "../gen/BranchCase";
import type { CompareOp } from "../gen/CompareOp";
import type { Comparison } from "../gen/Comparison";
import type { Condition } from "../gen/Condition";
import type { Effect } from "../gen/Effect";
import type { Exit } from "../gen/Exit";
import type { Scene } from "../gen/Scene";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import type { AssetEntry, Theme } from "../api/types";
import { DEFAULT_THEME } from "../theme/defaults";
import { getLocale, t, tp } from "../i18n";
import { useEditor } from "../store";
import { AssetPicker, AssetThumb } from "../components/AssetPicker";
import { TransitionPatchEditor } from "../components/TransitionPatchEditor";
import { ConditionsEditor, ValueField, VariableSelect, findVariable } from "../components/ConditionsEditor";
import { useTransitionInherited } from "../scene/useTransitionInherited";
import { StepPreview } from "./StepPreview";
import { StagePanel } from "../visual/StagePanel";
import { LineForm, type LineStepData } from "../visual/LineForm";
import { sceneListOrder } from "../scene/sceneListOrder";
import { StagePortal, useSceneStepIndex } from "../v2/stage";
import { firstMomentStep } from "../scene/moments";
import { NumberField } from "../v2/controls";
import {
  SPRITE_SCALE_MAX,
  SPRITE_SCALE_MIN,
  SPRITE_X_MAX,
  SPRITE_X_MIN,
  SPRITE_Y_MAX,
  SPRITE_Y_MIN,
  spritePercentToScale,
  spriteScaleToPercent,
} from "../scene/spriteLimits";
import {
  COMPARE_OPS,
  EXIT_TYPES,
  coerceValue,
  createBranchCase,
  createExit,
  defaultComparison,
  defaultEffect,
  defaultFor,
  emptyCondition,
  customPosition,
  positionMode,
  positionX,
  positionY,
  showPositionForPreset,
  withShowPositionY,
  showStepWith,
  sceneIssues,
  stepKindKey,
  type Value,
} from "../scene/model";

export function SceneEditor() {
  const snapshot = useEditor((state) => state.snapshot);
  const sceneId = useEditor((state) => state.sceneId);
  const selectScene = useEditor((state) => state.selectScene);
  const showSceneOnGraph = useEditor((state) => state.showSceneOnGraph);
  const addScene = useEditor((state) => state.addScene);
  const renameScene = useEditor((state) => state.renameScene);
  const setStartScene = useEditor((state) => state.setStartScene);
  const mutateProject = useEditor((state) => state.mutateProject);
  const requestedStep = useEditor((state) => state.requestedStep);
  const requestedField = useEditor((state) => state.requestedField);
  const clearRequestedStep = useEditor((state) => state.clearRequestedStep);
  const clearRequestedField = useEditor((state) => state.clearRequestedField);
  const [stepIndex, setStepIndex] = useSceneStepIndex();

  const scenes = useMemo(
    () =>
      snapshot
        ? sceneListOrder(snapshot.project)
            .map((id) => snapshot.project.scenes[id])
            .filter(Boolean)
        : [],
    [snapshot],
  );
  const scene = snapshot && sceneId ? snapshot.project.scenes[sceneId] : undefined;
  const step = scene?.steps[stepIndex];

  // A new scene asks for its name at once: the numbered one is selected, so
  // typing replaces it, and Escape leaves it.
  const namingScene = useEditor((state) => state.namingScene);
  const titleField = useRef<HTMLInputElement>(null);
  const titleBefore = useRef("");
  useEffect(() => {
    if (!namingScene || namingScene !== scene?.id || !titleField.current) return;
    titleField.current.focus();
    titleField.current.select();
    useEditor.getState().nameScene(null);
  }, [namingScene, scene?.id]);

  const lastScene = useRef<string | null>(null);

  // Reset the selected step on a real scene change, but never override a
  // pending "jump to this step" request for the scene being opened. A scene
  // opens on its first moment as its card shows it (QA F3): the moment's line,
  // not the background set before it.
  useEffect(() => {
    if (lastScene.current === sceneId) return;
    const previous = lastScene.current;
    lastScene.current = sceneId;
    if (requestedStep?.sceneId === sceneId) return;
    const first = scene ? firstMomentStep(scene) : 0;
    if (previous !== null || stepIndex === 0) setStepIndex(first);
    // Only a new scene (or the first one shown) chooses the step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneId, requestedStep]);

  const targetStep =
    requestedStep && requestedStep.sceneId === sceneId && scene
      ? Math.min(requestedStep.step, Math.max(0, scene.steps.length - 1))
      : null;

  useEffect(() => {
    if (targetStep == null || targetStep === stepIndex) return;
    setStepIndex(targetStep);
  }, [targetStep, stepIndex]);
  // A jump to a step with no field to focus ends once the step is selected;
  // otherwise it would keep the selection there (QA M1 "Show me").
  useEffect(() => {
    if (requestedField || targetStep == null || stepIndex !== targetStep) return;
    clearRequestedStep();
  }, [requestedField, targetStep, stepIndex, clearRequestedStep]);

  // Focus only once the requested step is actually selected, so the inspector
  // has re-rendered; the request is cleared after the field (or fallback) is
  // handled.
  useEffect(() => {
    if (!requestedField || !scene) return;
    if (targetStep != null && stepIndex !== targetStep) return;
    const frame = requestAnimationFrame(() => {
      const panelRoot = document.querySelector<HTMLElement>('[data-testid="v2-panel"] .content');
      // Core reports some step fields (scene_effect) as `steps[N].field`;
      // step forms bind the inner field name.
      const innerField = requestedField.replace(/^steps\[\d+\]\./, "");
      const exact = innerField.replace(/"/g, '\\"');
      const raw = requestedField.replace(/"/g, '\\"');
      const find = (root: HTMLElement | null) =>
        root?.querySelector<HTMLElement>(`[data-issue-field="${exact}"]`) ??
        root?.querySelector<HTMLElement>(`[data-issue-field="${raw}"]`) ??
        null;
      let target = find(panelRoot);
      if (!target) {
        target = panelRoot?.querySelector<HTMLElement>("input, select, textarea") ?? null;
      }
      if (target && !target.matches("input, select, textarea, button, [contenteditable='true']")) {
        target = target.querySelector<HTMLElement>("input, select, textarea, button") ?? target;
      }
      if (target) {
        target.scrollIntoView({ block: "center" });
        target.focus();
        const reveal = () => {
          target.scrollIntoView({ block: "center" });
          const scroller = target.closest<HTMLElement>(".scene-panel") ?? target.closest<HTMLElement>(".content");
          if (scroller) {
            const tr = target.getBoundingClientRect();
            const cr = scroller.getBoundingClientRect();
            const panel = document.querySelector<HTMLElement>('[data-testid="tutorial-panel"]')?.getBoundingClientRect();
            const limit = Math.min(cr.bottom, panel ? panel.top : cr.bottom);
            if (tr.bottom > limit) scroller.scrollTop += tr.bottom - limit + 8;
            else if (tr.top < cr.top) scroller.scrollTop -= cr.top - tr.top + 8;
          }
        };
        reveal();
        requestAnimationFrame(reveal);
        target.classList.add("issue-focus");
        window.setTimeout(() => target.classList.remove("issue-focus"), 1600);
      }
      clearRequestedStep();
      clearRequestedField();
    });
    return () => cancelAnimationFrame(frame);
  }, [requestedField, targetStep, stepIndex, scene, clearRequestedStep, clearRequestedField]);

  if (!snapshot) return null;

  return (
    <div className="scenes">
      {scene && (
        <StagePanel
          sceneId={scene.id}
          stepIndex={stepIndex}
          forms={{
            step: (item, onChange) => (
              <StepForm
                key={`${scene.id}-${item.id}`}
                project={snapshot.project}
                scene={scene}
                step={item}
                assets={snapshot.assets}
                theme={snapshot.theme}
                onChange={onChange}
              />
            ),
            ending: (exit, onChange) => (
              <ExitForm project={snapshot.project} scene={scene} exit={exit} theme={snapshot.theme} onChange={onChange} hideType />
            ),
          }}
        />
      )}
      <section className="list scene-list">
        <div className="row spread">
          <h2>{t("scene.title")}</h2>
          <button className="small" onClick={() => addScene()}>
            {t("scene.add")}
          </button>
        </div>
        <ul>
          {scenes.map((item) => {
            const problems = sceneIssues(snapshot.issues, item.id);
            return (
              <li key={item.id}>
                <button
                  className={item.id === sceneId ? "scene active" : "scene"}
                  onClick={() => selectScene(item.id)}
                >
                  <span>{item.title}</span>
                  <span className="scene-meta">
                    {item.id === snapshot.project.meta.start_scene && (
                      <span className="badge">{t("shell.start")}</span>
                    )}
                    {problems && (
                      <span className={`badge scene-problems ${problems.severity === "error" ? "of-error" : "of-warning"}`} title={tp("scene.problemCount", problems.count)}>
                        <span aria-hidden="true">⚠ </span>{problems.count}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <StagePortal>{scene && <StepPreview scene={scene} step={step} stepIndex={stepIndex} />}</StagePortal>
      </section>

      <section className="panel grow scene-panel">
        {scene ? (
          <>
            <div className="row spread">
              <input
                className="scene-title"
                aria-label={t("scene.titleAria")}
                value={scene.title}
                ref={titleField}
                onFocus={() => { titleBefore.current = scene.title; }}
                onChange={(event) => renameScene(scene.id, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== "Escape") return;
                  event.stopPropagation();
                  if (event.key === "Escape" && scene.title !== titleBefore.current) renameScene(scene.id, titleBefore.current);
                  event.currentTarget.blur();
                }}
              />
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
                title={t("scene.showOnMapTitle")}
                onClick={() => showSceneOnGraph(scene.id)}
              >
                {t("scene.showOnMap")}
              </button>
              <button
                className="small danger"
                disabled={
                  Object.keys(snapshot.project.scenes).length <= 1 ||
                  scene.id === snapshot.project.meta.start_scene
                }
                title={
                  deleteSceneRefusal(snapshot.project, scene.id) ?? t("scene.deleteTitle")
                }
                onClick={() => void askDeleteScene(scene.id)}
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

          </>
        ) : (
          <p className="muted">{t("scene.select")}</p>
        )}
      </section>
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
          context="scene"
          onChange={(enter_transition) => onChange({ enter_transition })}
          mode="compact"
        />
        <span className="muted">{t("scene.exitTransition")}</span>
        <TransitionPatchEditor
          value={(scene.exit_transition as import("../scene/transitions").TransitionPatch | null) ?? null}
          inherited={inherited}
          context="scene"
          onChange={(exit_transition) => onChange({ exit_transition })}
          mode="compact"
        />
      </div>
    </details>
  );
}

function ShowPlacementFields({
  step,
  onChange,
}: {
  step: Extract<Step, { type: "show" }>;
  onChange: (patch: Partial<Extract<Step, { type: "show" }>>) => void;
}) {
  const yLabel = t("scene.positionY", { min: SPRITE_Y_MIN, max: SPRITE_Y_MAX });
  const sizeLabel = t("scene.scale", {
    min: spriteScaleToPercent(SPRITE_SCALE_MIN),
    max: spriteScaleToPercent(SPRITE_SCALE_MAX),
  });
  const mode = positionMode(step.position);
  return (
    <>
      <label>
        {t("scene.position")}
        <select
          data-issue-field="position"
          value={mode}
          onChange={(event) => {
            const value = event.target.value;
            onChange({
              position:
                value === "left" || value === "center" || value === "right"
                  ? showPositionForPreset(value, positionY(step.position))
                  : customPosition(positionX(step.position), positionY(step.position)),
            });
          }}
        >
          <option value="left">{t("scene.left")}</option>
          <option value="center">{t("scene.center")}</option>
          <option value="right">{t("scene.right")}</option>
          <option value="custom">{t("scene.custom")}</option>
        </select>
      </label>
      {mode === "custom" && (
        <div className="step-custom-x">
          <input
            aria-label={t("scene.customPosition")}
            type="range"
            min={SPRITE_X_MIN}
            max={SPRITE_X_MAX}
            step={0.01}
            value={positionX(step.position)}
            onChange={(event) =>
              onChange({
                position: customPosition(Number(event.target.value), positionY(step.position)),
              })
            }
          />
          <NumberField
            label={t("scene.customPositionValue")}
            value={positionX(step.position)}
            min={SPRITE_X_MIN}
            max={SPRITE_X_MAX}
            step={0.01}
            onChange={(x) =>
              onChange({
                position: customPosition(x, positionY(step.position)),
              })
            }
          />
        </div>
      )}
      <div className="step-pair">
        <label className="theme-axis">
          <span>{yLabel}</span>
          <NumberField
            label={yLabel}
            value={positionY(step.position)}
            min={SPRITE_Y_MIN}
            max={SPRITE_Y_MAX}
            step={0.01}
            onChange={(y) => onChange({ position: withShowPositionY(step.position, y) })}
          />
        </label>
        <label className="theme-axis">
          <span>{sizeLabel}</span>
          <NumberField
            label={sizeLabel}
            value={spriteScaleToPercent(step.scale)}
            min={spriteScaleToPercent(SPRITE_SCALE_MIN)}
            max={spriteScaleToPercent(SPRITE_SCALE_MAX)}
            step={5}
            onChange={(percent) => onChange({ scale: spritePercentToScale(percent) })}
          />
        </label>
      </div>
    </>
  );
}

export interface StepFormProps {
  project: Project;
  scene: Scene;
  step: Step;
  assets: AssetEntry[];
  theme: Theme | null;
  onChange: (step: Step) => void;
  fieldPrefix?: string;
}

export function StepForm({ project, scene, step, assets, theme, onChange, fieldPrefix = "" }: StepFormProps) {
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
    case "line":
      return (
        <LineForm
          project={project}
          sceneId={scene.id}
          step={step as LineStepData}
          onChange={onChange}
          variant="substep"
          fieldPrefix={fieldPrefix}
        />
      );
    case "hotspots":
      // R8: the zones are drawn on the stage and set in the panel above.
      return <p className="muted" data-testid="hotspots-on-stage">{t("hotspots.onStage")}</p>;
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
      const updateShow = (patch: Partial<Extract<Step, { type: "show" }>>) =>
        update(showStepWith(step, patch) as Partial<Step>);
      return (
        <div className="form">
          <CharacterField
            field="character"
            value={step.character}
            characters={characters}
            onChange={(value) => {
              const expressions = Object.keys(project.characters[value]?.expressions ?? {});
              updateShow({ character: value, expression: expressions[0] ?? "neutral" });
            }}
          />
          <ExpressionField
            field="expression"
            character={character}
            value={step.expression}
            onChange={(expression) => updateShow({ expression })}
          />
          <ShowPlacementFields step={step} onChange={updateShow} />
          <TransitionPatchEditor
            value={(step as { transition?: import("../scene/transitions").TransitionPatch | null }).transition ?? null}
            inherited={inheritedShow}
            context="show"
            onChange={(transition) => updateShow({ transition } as Partial<Extract<Step, { type: "show" }>>)}
            mode="compact"
          />
          <TransitionPatchEditor
            value={(step as { move_transition?: import("../scene/transitions").TransitionPatch | null }).move_transition ?? null}
            inherited={inheritedMove}
            context="move"
            onChange={(move_transition) => updateShow({ move_transition } as Partial<Extract<Step, { type: "show" }>>)}
            mode="compact"
          />
          <TransitionPatchEditor
            value={(step as { expression_transition?: import("../scene/transitions").TransitionPatch | null }).expression_transition ?? null}
            inherited={inheritedExpression}
            context="expression"
            onChange={(expression_transition) => updateShow({ expression_transition } as Partial<Extract<Step, { type: "show" }>>)}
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
          {step.to === "" && <p className="stage-format-hint" data-testid="jump-scene-hint">{t("scene.sceneUnset")}</p>}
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
              fieldPrefix="when"
            />
          )}
          <TransitionPatchEditor
            value={(step as { transition?: import("../scene/transitions").TransitionPatch | null }).transition ?? null}
            inherited={inheritedScene}
            context="scene"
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
              onChange={(variable, chosen) =>
                update({ variable, value: defaultFor(chosen) })
              }
            />
          </label>
          {step.variable === "" && <p className="stage-format-hint" data-testid="set-variable-hint">{t("scene.variableUnset")}</p>}
          <ValueField
            caption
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

export function CharacterField({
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
        <strong>{value ? expressionLabel(value) : t("scene.noneExpression")}</strong>
      </div>
      <div className="expression-picker-options">
        {expressions.map(([name, path]) => (
          <button
            key={name}
            type="button"
            className={name === value ? "active" : undefined}
            aria-pressed={name === value}
            aria-label={t("scene.expression") + ` ${expressionLabel(name)}`}
            onClick={() => onChange(name)}
          >
            <AssetThumb asset={{ path, kind: "image", bytes: 0 }} />
            <span>{expressionLabel(name)}</span>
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
  emptyLabel,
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
      emptyLabel={emptyLabel}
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
  hideType = false,
}: {
  project: Project;
  scene: Scene;
  exit: Exit;
  theme: Theme | null;
  onChange: (exit: Exit) => void;
  /** The panel shows the kind as segments above this form. */
  hideType?: boolean;
}) {
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  return (
    <div className="form">
      {!hideType && <label>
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
      </label>}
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
      {exit.type === "branch" && (
        <BranchEditor project={project} scene={scene} exit={exit} onChange={onChange} />
      )}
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
      className={value === "" ? "unfilled" : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {value === "" && <option value="">{t("scene.pickScene")}</option>}
      {scenes.map((scene) => (
        <option key={scene.id} value={scene.id}>
          {sceneOptionLabel(scene, scenes)}
        </option>
      ))}
    </select>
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
            fieldPrefix={`cases[${index}].condition`}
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
            onChange={(variable, chosen) =>
              update(index, {
                type: "set",
                variable,
                value: defaultFor(chosen),
              })
            }
          />
          {findVariable(variables, effect.variable) && <span>=</span>}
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
