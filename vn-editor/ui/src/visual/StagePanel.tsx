import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AssetPicker, AssetThumb } from "../components/AssetPicker";
import { errorMessage } from "../errors";
import type { AssetEntry } from "../api/types";
import { previewFor } from "../assets/preview";
import { t, type MessageKey } from "../i18n";
import { audioUse, type AudioUse } from "./audioUse";
import { EffectPanel, PacePicker } from "./EffectPanel";
import { HotspotsFields } from "./HotspotFields";
import { hotspotList, hotspotsStepShown, useHotspotEdit } from "../scene/hotspot-edit";
import { CAMERA_ZOOM_MAX, CAMERA_ZOOM_MIN, cameraOfStep, clampCamera, USUAL_CAMERA, type CameraValues } from "./cameraFrame";
import { useCameraBefore, writeCamera } from "./CameraStage";
import { EFFECT_MS_MAX, msOfSeconds, secondsOf } from "./scrub";
import type { Easing } from "../gen/Easing";
import { cleanPatch, themeCategory, useForEvery, withPatch, withThemeDefault, type EffectChip, type EffectPatch, type ThemeTransition } from "./effectChoice";
import { effectField } from "./effectTarget";
import { useI18n } from "../I18nProvider";
import { shelfPictures } from "../project/themeImages";
import { assetDisplayName } from "../project/assetNames";
import { useThemeImageSlices } from "../project/useThemeImages";
import { characterName, groupSceneMoments, momentForStep, showsExitChoice, stepForMoment } from "../scene/moments";
import { StillImage } from "./StillImage";
import { stillCard } from "./stillRules";
import {
  SPRITE_SCALE_MIN,
  SPRITE_X_MAX,
  SPRITE_X_MIN,
  SPRITE_Y_MAX,
  SPRITE_Y_MIN,
} from "../scene/spriteLimits";
import { projectHistoryKeys } from "../fieldTyping";
import { useEditor } from "../store";
import { InspectorPanel } from "../v2/SettingsPanels";
import { setScenePanel, setThemeGameState, setThemeScreen, useSceneExitSelected, useScenePanel } from "../v2/stage";
import { panelKind } from "../scene/stepActions";
import { createExit, stepKindKey } from "../scene/model";
import { ConditionsEditor } from "../components/ConditionsEditor";
import { presentIssue } from "../problems/present";
import { formatCondition } from "../graph/condition";
import { deleteStepCard, duplicateStepCard } from "./stepCommands";
import type { Step } from "../gen/Step";
import type { Exit } from "../gen/Exit";
import { inspectorRows } from "../theme/inspector";
import { themeForEditing } from "../theme/defaults";
import { ControlRow, FreePlacePad, HintLine, NumberField, ScopeNote, Segments, SliderNumber, Switch, TimeSlider } from "../v2/controls";
import { LineForm, type LineStepData } from "./LineForm";
import { RichTextField } from "./RichTextField";
import { inFrontAt } from "./inFront";
import { swallowNextClick } from "./clickGuard";
import { answerRemovedNote, openInScene, removeCarriedCharacter, openEffect, addFromShelf, characterFromPicture, currentCharacter, importCharacters, importToShelf, renameCharacter, moveCharacter, moveInsert, pictureUseOf, putInFront, undoNote, useStage, type ShelfTab } from "./stageSession";
import { guessPictureUse } from "./pictureUse";
import { shapeOfPicture } from "./pictureShape";
import { AddExpression, MorePictures, useOfferLife } from "./ExpressionTools";
import { homeOnStage } from "./StageAnswers";
import { choiceKey } from "./answerFit";
import { addAnswer, answerCondition, answers, answerToNewScene, moveAnswer, removeAnswer, setAnswerCondition, setAnswerText, setDestination } from "./stageChoices";
import { expressionLabel } from "../scene/expressionLabel";
import { lineAt, removeStep } from "./stageLines";
import { parseLine, retype, writeLine } from "./stageRich";
import { sceneListOrder } from "../scene/sceneListOrder";
import { playerLeadIn } from "../scene/leadIn";
import { sceneChangeLines } from "./sceneScrub";
import type { Project } from "../gen/Project";
import { inspectorOwnerLabel } from "../theme/inspector";
import { getLocale } from "../i18n";
import { carriedCharacters, charactersAt, positionFor, storyTarget, type ShelfItem } from "./storyElements";
import { clampPlacement, scaleKeepingFeet, STAGE_SCALE_MAX, USUAL_PLACE, USUAL_X, type Placement } from "./storyPlacement";
import { scrollAtEdges } from "./pageScroll";

const round1 = (value: number) => Math.round(value * 1000) / 10;

/** Above the scene forms: settings of the selected story thing, or the shelf
 * of things to put on the stage. */
/** The scene editor's own forms for what the stage has no controls for yet. */
export interface SceneForms {
  step: (step: Step, onChange: (next: Step) => void) => ReactNode;
  ending: (exit: Exit, onChange: (next: Exit) => void) => ReactNode;
}

export function StagePanel({ sceneId, stepIndex, forms }: { sceneId: string; stepIndex: number; forms?: SceneForms }) {
  useI18n();
  const selectedId = useEditor((state) => state.visualSelectedId);
  const step = useEditor((state) => state.snapshot?.project.scenes[sceneId]?.steps[stepIndex]) as Step | undefined;
  const [scenePanel] = useScenePanel();
  const exitType = useEditor((state) => state.snapshot?.project.scenes[sceneId]?.exit.type);
  const target = selectedId ? storyTarget({ id: selectedId, source: "scene" }) : null;
  const effect = useStage((state) => state.effect);
  const shownType = useEditor((state) => state.snapshot?.project.scenes[sceneId]?.steps[stepIndex]?.type);
  // The end choice shares the last step's index; it is not that zones moment (F3).
  const [exitSelected] = useSceneExitSelected();
  const shownScene = useEditor((state) => state.snapshot?.project.scenes[sceneId]);
  const exitShown = shownScene ? showsExitChoice(groupSceneMoments(shownScene.steps, shownScene.exit), stepIndex, exitSelected) : false;
  useOfferLife(target?.kind === "sprite" ? target.character : null, sceneId, stepIndex);
  if (target?.kind === "sprite") return <CharacterPanel character={target.character} sceneId={sceneId} stepIndex={stepIndex} />;
  if (target?.kind === "insert") return <InsertPanel insert={target.insert} sceneId={sceneId} stepIndex={stepIndex} />;
  if (target?.kind === "text") return <LinePanel sceneId={sceneId} stepIndex={stepIndex} />;
  if (target?.kind === "answer") return <ChoicePanel sceneId={sceneId} stepIndex={stepIndex} />;
  if (selectedId?.startsWith("game.") && !target && inspectorRows(selectedId).length > 0) return <EverySceneSettings owner={selectedId} />;
  if (effect?.kind === "camera" && !selectedId) return <CameraSettings sceneId={sceneId} stepId={effect.stepId} />;
  if (effect && !selectedId && effect.kind !== "camera" && effect.kind !== "shake" && effect.kind !== "sceneEffect") return <EffectSettings sceneId={sceneId} chip={effect.kind} stepId={effect.stepId} />;
  const kind = panelKind(scenePanel, step);
  if (kind === "exit" && forms) {
    return exitType === "choice"
      ? <ChoicePanel sceneId={sceneId} stepIndex={stepIndex} ending />
      : <EndingPanel sceneId={sceneId} form={forms.ending} />;
  }
  if (shownType === "hotspots" && !effect && hotspotsStepShown({ sceneId, stepId: step?.id ?? null, stepType: shownType, exitShown })) return <HotspotPanel sceneId={sceneId} stepIndex={stepIndex} />;
  if (kind === "form" && step?.type === "camera") return <CameraSettings sceneId={sceneId} stepId={step.id} stepIndex={stepIndex} />;
  if (kind === "line") return <LinePanel sceneId={sceneId} stepIndex={stepIndex} />;
  if (kind === "choice") return <ChoicePanel sceneId={sceneId} stepIndex={stepIndex} />;
  if (kind === "form" && step && forms) return <StepFormPanel sceneId={sceneId} stepIndex={stepIndex} step={step} form={forms.step} />;
  return <Shelf sceneId={sceneId} stepIndex={stepIndex} />;
}

/** The effect of a moment chip (frame 08). One change is one undo step;
 * "Use for every …" changes the theme and drops this moment's own setting in
 * the same step. */
function EffectSettings({ sceneId, chip, stepId }: { sceneId: string; chip: EffectChip; stepId: string }) {
  const snapshot = useEditor((state) => state.snapshot);
  const mutateProject = useEditor((state) => state.mutateProject);
  const [note, setNote] = useState<{ kind: "same" | "wrote"; for: string } | null>(null);
  const field = effectField(chip);
  const scene = snapshot?.project.scenes[sceneId];
  if (!snapshot || !scene || !field) return null;
  const owner: Record<string, unknown> | undefined = chip === "sceneIn" || chip === "sceneOut"
    ? (scene as unknown as Record<string, unknown>)
    : (scene.steps.find((item) => item.id === stepId) as unknown as Record<string, unknown> | undefined);
  if (!owner) return null;
  const category = themeCategory(chip);
  const theme = (themeForEditing(snapshot.theme) as unknown as { transitions: Record<string, ThemeTransition> }).transitions[category];
  const patch = cleanPatch(owner[field] as EffectPatch | null | undefined);
  const key = `${sceneId}:${stepId}:${chip}`;
  const write = (next: EffectPatch | null) =>
    mutateProject((project) => {
      const target = project.scenes[sceneId];
      if (!target) return project;
      if (chip === "sceneIn" || chip === "sceneOut") return { ...project, scenes: { ...project.scenes, [sceneId]: withPatch(target, field, next) } };
      const steps = target.steps.map((item) => (item.id === stepId ? withPatch(item, field, next) : item));
      return { ...project, scenes: { ...project.scenes, [sceneId]: { ...target, steps } } };
    });
  const useEvery = () => {
    const plan = useForEvery(patch, theme);
    if (plan.kind === "nothing") return;
    const editor = useEditor.getState();
    editor.endHistoryGroup();
    editor.beginHistoryGroup();
    write(null);
    if (plan.kind === "write") {
      const now = useEditor.getState().snapshot?.theme ?? null;
      useEditor.getState().updateTheme(withThemeDefault(themeForEditing(now), category, plan.theme));
    }
    useEditor.getState().endHistoryGroup();
    setNote({ kind: plan.kind === "write" ? "wrote" : "same", for: key });
  };
  return (
    <section className="stage-panel stage-effect" data-testid="stage-inspector" data-effect={chip}>
      <div className="stage-panel-head reach-here">
        <h2>{t(`effect.chip.${chip}` as MessageKey)}</h2>
        <BackButton onClick={() => openEffect(null)} />
      </div>
      <EffectPanel chip={chip} patch={patch} theme={theme} onChange={write} onUseForEvery={useEvery}
        note={note?.for === key ? { kind: note.kind, onUndo: () => { useEditor.getState().undo(); setNote(null); } } : null} />
      {(chip === "sceneIn" || chip === "sceneOut") && <SceneChangeLinesView sceneId={sceneId} chip={chip} />}
    </section>
  );
}

/** Under a scene chip's settings, on a player that scrubs scene changes:
 * which scenes the bar blends, and when a setting that comes first plays
 * instead of this one, which and where (#yyv7m7pe). */
function SceneChangeLinesView({ sceneId, chip }: { sceneId: string; chip: "sceneIn" | "sceneOut" }) {
  const project = useEditor((state) => state.snapshot?.project);
  const scrubs = useStage((state) => state.mode === "live" && state.effectScrub && state.sceneScrub);
  const leadInVersion = useStage((state) => state.stillLeadIn);
  const lines = useMemo(() => (project ? sceneChangeLines(project as never, sceneId, chip, leadInVersion) : null), [project, sceneId, chip, leadInVersion]);
  if (!project || !scrubs || !lines) return null;
  const title = (id: string) => project.scenes[id]?.title || id;
  const shown = lines.shown;
  const shownText = "scene" in shown
    ? t(`sceneScrub.shown.${shown.key}` as MessageKey, { scene: title(shown.scene), count: "count" in shown ? shown.count : 0 })
    : t(`sceneScrub.shown.${shown.key}` as MessageKey);
  const override = lines.override;
  return (
    <div className="scene-change-lines" data-testid="scene-change-lines">
      <small className="scene-change-shown" data-testid="scene-change-shown" data-key={shown.key}>{shownText}</small>
      {override && (
        <div className="scene-change-override" data-testid="scene-change-override" data-kind={override.kind}>
          <small>{t(`sceneScrub.override.${override.kind}` as MessageKey, { scene: title(override.scene) })}</small>
          <button type="button" className="v2-button" data-testid="scene-change-open"
            onClick={() => openInScene(override.scene, override.kind === "exit" ? "sceneOut" : override.step ? { step: override.step } : "ending")}>
            {t("sceneScrub.open")}
          </button>
        </div>
      )}
    </div>
  );
}

/** The plain name of a step's kind, as the "+" menu says it. */
function kindTitle(type: Step["type"]): string {
  const key = `strip.add.${type}`;
  const named = t(key as any);
  return named === key ? t(stepKindKey(type)) : named;
}

/** Duplicate and delete for the selected step. Delete has Undo, so it is the
 * quiet danger button. */
function StepActions({ sceneId, stepIndex }: { sceneId: string; stepIndex: number }) {
  return (
    <div className="stage-panel-actions stage-step-actions">
      <button type="button" className="small" data-testid="stage-duplicate-step" onClick={() => duplicateStepCard(sceneId, stepIndex)}>
        {t("stage.duplicateStep")}
      </button>
      <button type="button" className="small danger" data-testid="stage-delete-step" onClick={() => deleteStepCard(sceneId, stepIndex)}>
        {t("stage.deleteStep")}
      </button>
    </div>
  );
}

/** A step the stage has no controls for: its scene-editor form, under a plain title. */
function StepFormPanel({ sceneId, stepIndex, step, form }: { sceneId: string; stepIndex: number; step: Step; form: SceneForms["step"] }) {
  return (
    <section className="stage-panel stage-step-panel" data-testid="stage-inspector" data-step={step.id} data-step-type={step.type}>
      <Head title={kindTitle(step.type)} />
      <div className="stage-step-form">
        {form(step, (next) => useEditor.getState().updateStep(sceneId, stepIndex, next))}
      </div>
      <StepActions sceneId={sceneId} stepIndex={stepIndex} />
    </section>
  );
}

/** The camera step of a camera chip (frame 09): what dragging the frame
 * does, as numbers, plus its time, pace and wait. */
function CameraSettings({ sceneId, stepId, stepIndex }: { sceneId: string; stepId: string; stepIndex?: number }) {
  const snapshot = useEditor((state) => state.snapshot);
  const mutateProject = useEditor((state) => state.mutateProject);
  const draft = useStage((state) => state.cameraDraft);
  const before = useCameraBefore(sceneId, stepId);
  const scene = snapshot?.project.scenes[sceneId];
  const index = scene ? scene.steps.findIndex((item) => item.id === stepId) : -1;
  const step = index >= 0 ? scene!.steps[index] : undefined;
  if (!scene || !step || step.type !== "camera") return null;
  const camera = draft ?? cameraOfStep(step, before);
  const aim = () => useStage.setState({ cameraView: "aim" });
  const setCamera = (next: CameraValues) => { aim(); writeCamera(sceneId, stepId, clampCamera(next)); };
  const setField = (patch: Partial<{ duration_ms: number; easing: Easing; wait: boolean }>) => {
    aim();
    mutateProject((project) => {
      const target = project.scenes[sceneId];
      if (!target) return project;
      const steps = target.steps.map((item) => (item.id === stepId ? ({ ...item, ...patch } as typeof item) : item));
      return { ...project, scenes: { ...project.scenes, [sceneId]: { ...target, steps } } };
    });
  };
  const duration = Number(step.duration_ms ?? 0);
  const pinned = duration > EFFECT_MS_MAX;
  return (
    <section className="stage-panel stage-camera" data-testid="stage-inspector" data-effect="camera">
      <div className="stage-panel-head reach-here">
        <h2>{t("effect.chip.camera")}</h2>
        <BackButton onClick={() => openEffect(null)} />
      </div>
      <ScopeNote scope="here">{t("camera.scope")}</ScopeNote>
      <PlayerWillSee sceneId={sceneId} momentStepId={cameraMomentStep(scene, index)} />
      <ControlRow label={t("camera.zoom")}>
        <span data-testid="camera-zoom">
          <SliderNumber label={t("camera.zoom")} value={camera.zoom} min={CAMERA_ZOOM_MIN} max={CAMERA_ZOOM_MAX} step={0.05} unit="×" mark={1} decimal
            onChange={(zoom) => setCamera({ ...camera, zoom })} />
        </span>
      </ControlRow>
      <ControlRow label={t("camera.aim")}>
        <span className="camera-aim-fields" data-testid="camera-aim">
          <label><span className="camera-aim-dir">↔</span><NumberField label={t("camera.across")} value={Math.round(camera.x * 1000) / 10} min={0} max={100} step={0.1} decimal onChange={(x) => setCamera({ ...camera, x: x / 100 })} /><em>%</em></label>
          <label><span className="camera-aim-dir">↕</span><NumberField label={t("camera.down")} value={Math.round(camera.y * 1000) / 10} min={0} max={100} step={0.1} decimal onChange={(y) => setCamera({ ...camera, y: y / 100 })} /><em>%</em></label>
        </span>
      </ControlRow>
      <small className="camera-aim-keys">{t("camera.aimKeys")}</small>
      <ControlRow label={t("camera.takes")}>
        <span className="effect-time" data-testid="camera-time" data-pinned={pinned ? "true" : undefined}>
          <TimeSlider label={t("camera.takes")} value={secondsOf(duration)} max={pinned ? secondsOf(duration) : EFFECT_MS_MAX / 1000}
            onChange={(seconds) => setField({ duration_ms: msOfSeconds(seconds) })} />
        </span>
      </ControlRow>
      <ControlRow label={t("effect.pace")}>
        <PacePicker value={(step.easing ?? "ease_in_out") as Easing} onChange={(easing) => setField({ easing })} />
      </ControlRow>
      <ControlRow label={t("camera.wait")}>
        <Switch label={t("camera.wait")} checked={Boolean(step.wait)} onChange={(wait) => setField({ wait })} />
      </ControlRow>
      <div className="camera-actions">
        <button type="button" className="v2-button" data-testid="camera-shake" onClick={() => { useEditor.getState().insertStep(sceneId, index + 1, "camera_shake"); openEffect(null); }}>{t("camera.shake")}</button>
        <button type="button" className="v2-button" data-testid="camera-full" disabled={camera.zoom === 1 && camera.x === 0.5 && camera.y === 0.5} onClick={() => setCamera({ ...USUAL_CAMERA })}>{t("camera.full")}</button>
      </div>
      {stepIndex != null && <StepActions sceneId={sceneId} stepIndex={stepIndex} />}
    </section>
  );
}

const ENDINGS: Exit["type"][] = ["end", "goto", "choice", "branch"];

/** The kind of the scene's ending as segments (shared by the ending form and
 * the ending choice's own panel). */
function EndingKinds({ sceneId }: { sceneId: string }) {
  const exit = useEditor((state) => state.snapshot?.project.scenes[sceneId]?.exit) as Exit | undefined;
  if (!exit) return null;
  const setExit = (next: Exit) => useEditor.getState().setExit(sceneId, next);
  return (
    <Segments
      label={t("scene.exitType")}
      value={exit.type}
      options={ENDINGS.map((type) => ({ value: type, label: t(`exit.${type}` as any) }))}
      onChange={(type) => {
        if (type === exit.type) return;
        const project = useEditor.getState().snapshot?.project;
        if (project) setExit(createExit(type, project, sceneId));
      }}
    />
  );
}

/** How the scene ends: its kind as segments, then that kind's own form. */
function EndingPanel({ sceneId, form }: { sceneId: string; form: SceneForms["ending"] }) {
  const exit = useEditor((state) => state.snapshot?.project.scenes[sceneId]?.exit) as Exit | undefined;
  if (!exit) return null;
  const setExit = (next: Exit) => useEditor.getState().setExit(sceneId, next);
  return (
    <section className="stage-panel stage-step-panel stage-ending-panel" data-testid="stage-inspector" data-ending={exit.type}>
      <Head title={t("stage.ending")} />
      <EndingKinds sceneId={sceneId} />
      <div className="stage-step-form" data-testid="stage-ending-form">
        {form(exit, setExit)}
      </div>
    </section>
  );
}

/** The step whose still shows the camera's moment once it has stopped. */
function cameraMomentStep(scene: { steps: { id: string }[]; exit: Parameters<typeof groupSceneMoments>[1] }, index: number): string | null {
  const moments = groupSceneMoments(scene.steps as Parameters<typeof groupSceneMoments>[0], scene.exit);
  const moment = momentForStep(moments, index);
  if (moment < 0) return null;
  return scene.steps[stepForMoment(moments, moment)]?.id ?? null;
}

/** "Player will see" (frame 09): the player's own still of the moment, with
 * the camera where it stops. */
function PlayerWillSee({ sceneId, momentStepId }: { sceneId: string; momentStepId: string | null }) {
  const request = useMemo(() => (momentStepId ? { scene: sceneId, step: momentStepId } : null), [sceneId, momentStepId]);
  if (!request) return null;
  return (
    <figure className="camera-player-sees" data-testid="camera-player-sees">
      <figcaption>{t("camera.playerSees")}</figcaption>
      <StillImage card={stillCard.moment(sceneId, momentStepId!)} request={request} className="camera-player-still" />
    </figure>
  );
}

/** The hotspots of the moment (frame 10): how the step ends, its views and
 * every zone's settings; the zone chosen on the stage is open and in view. */
function HotspotPanel({ sceneId, stepIndex }: { sceneId: string; stepIndex: number }) {
  const snapshot = useEditor((state) => state.snapshot);
  const updateStep = useEditor((state) => state.updateStep);
  const edit = useHotspotEdit();
  const panel = useRef<HTMLElement>(null);
  const scene = snapshot?.project.scenes[sceneId];
  const step = scene?.steps[stepIndex];
  const chosen = step && edit.stepId === step.id ? edit.index : null;
  const path = step && edit.stepId === step.id ? edit.path : "hotspots";
  useEffect(() => {
    if (chosen == null) return;
    panel.current?.querySelector<HTMLElement>(`[data-testid="hotspot-${path}[${chosen}]"]`)?.scrollIntoView({ block: "nearest" });
  }, [chosen, path]);
  if (!snapshot || !scene || step?.type !== "hotspots") return null;
  const empty = hotspotList(step, path).length === 0;
  return (
    <section ref={panel} className="stage-panel stage-hotspots" data-testid="stage-inspector" data-hotspots={step.id}>
      <div className="stage-panel-head reach-here"><h2>{t("step.hotspots")}</h2></div>
      <ScopeNote scope="here">{t("hotspots.scope")}</ScopeNote>
      {empty && <p className="stage-format-hint" data-testid="hotspots-draw-hint">{t("hotspots.drawHint")}</p>}
      <HotspotsFields project={snapshot.project} scene={scene} step={step} assets={snapshot.assets} theme={snapshot.theme} onChange={(next) => updateStep(sceneId, stepIndex, next)} />
      <StepActions sceneId={sceneId} stepIndex={stepIndex} />
    </section>
  );
}

/** The same settings as on Screens: the dialogue box is one for all scenes. */
function EverySceneSettings({ owner }: { owner: string }) {
  const snapshot = useEditor((state) => state.snapshot);
  const updateTheme = useEditor((state) => state.updateTheme);
  const setScreens = useEditor((state) => state.setScreens);
  const theme = useMemo(() => themeForEditing(snapshot?.theme ?? null), [snapshot?.theme]);
  if (!snapshot) return null;
  return (
    <section className="stage-theme">
      <Head title={inspectorOwnerLabel(owner, getLocale() === "ru")} reach="all" />
      <InspectorPanel
        head={false}
        theme={theme}
        screens={snapshot.screens}
        assets={snapshot.assets}
        project={snapshot.project}
        owner={owner}
        onTheme={updateTheme}
        onScreens={setScreens}
        onOpenAllSettings={() => {
          setThemeScreen("game");
          // Entering Screens drops the stage's selection; this element is the one to open.
          useEditor.getState().setTab("theme");
          useEditor.getState().setVisualSelectedId(owner);
          // ThemeScreen listens once it is on screen.
          window.setTimeout(() => window.dispatchEvent(new CustomEvent("vn-open-all-settings", { detail: { owner, path: null } })), 0);
        }}
      />
    </section>
  );
}

/** Short in the panel's narrow head; the hint says it in full. */
function BackButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="small" title={t("stage.backHint")} onClick={onClick} data-testid="stage-back">{t("stage.back")}</button>;
}

function Head({ title, reach = "here" }: { title: string; reach?: "here" | "all" }) {
  const select = useEditor((state) => state.setVisualSelectedId);
  return (
    <div className={`stage-panel-head reach-${reach}`}>
      <h2>{title}</h2>
      <BackButton onClick={() => { select(null); setScenePanel(null); }} />
    </div>
  );
}

function CharacterPanel({ character, sceneId, stepIndex }: { character: string; sceneId: string; stepIndex: number }) {
  const project = useEditor((state) => state.snapshot?.project);
  // Re-read when the player reports new places.
  useStage((state) => state.characters);
  const dragged = useStage((state) => state.dragged);
  const made = useStage((state) => state.madeCharacter);
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (made !== character || !nameField.current) return;
    nameField.current.focus();
    nameField.current.select();
    useStage.setState({ madeCharacter: null });
  }, [made, character]);
  // A name typed in one go is one step for Undo, however long the pauses. A new
  // step starts after leaving the field, Undo, Redo and Save.
  const nameBefore = useRef<string | null>(null);
  const historyRevision = useEditor((state) => state.historyRevision);
  const saveCount = useEditor((state) => state.saveCount);
  useEffect(() => { nameBefore.current = null; }, [character, historyRevision, saveCount]);
  const typeName = (next: string) => {
    const now = useEditor.getState().snapshot?.project.characters[character]?.display_name ?? "";
    // Back at the name it started from, the step is gone: the next letter must
    // not join whatever step came before it.
    if (nameBefore.current === null || nameBefore.current === now) nameBefore.current = now;
    else useEditor.getState().joinNextEdit();
    renameCharacter(character, next);
  };
  const current = currentCharacter(character);
  if (!project || !current) return <Shelf sceneId={sceneId} stepIndex={stepIndex} />;
  const placement = dragged?.character === character ? dragged.place : current.box.placement;
  const name = characterName(project, character);
  const inFront = inFrontAt(project, sceneId, stepIndex, character);
  const expressions = Object.entries(project.characters[character]?.expressions ?? {});
  const position = positionFor(placement);
  const column = typeof position === "string" ? position : "free";
  const set = (patch: Partial<Placement>) =>
    moveCharacter(character, clampPlacement({ ...placement, ...patch }, Math.max(STAGE_SCALE_MAX, placement.scale)));
  return (
    <section className="stage-panel" data-testid="stage-inspector" data-character={character}>
      <Head title={name} />
      <ScopeNote scope="here">{t("stage.reach.character", { name })}</ScopeNote>
      <label className="stage-name">
        <span>{t("characters.displayName")}</span>
        <input
          ref={nameField}
          className="v2-field"
          data-testid="stage-character-name"
          data-history="project"
          value={project.characters[character]?.display_name ?? ""}
          onChange={(event) => typeName(event.target.value)}
          onBlur={() => { nameBefore.current = null; }}
          onKeyDown={(event) => { projectHistoryKeys(event.nativeEvent); }}
        />
      </label>
      <h3>{t("stage.expression")}</h3>
      <div className="stage-faces">
        {expressions.map(([expression, asset]) => (
          <button
            key={expression}
            type="button"
            aria-pressed={expression === current.expression}
            title={expressionLabel(expression)}
            onClick={() => addFromShelf({ kind: "character", character, expression, asset }, placement)}
          >
            <AssetThumb asset={{ path: asset, kind: asset.endsWith(".anim.json") ? "animation" : "image", bytes: 0 }} lazy />
            <span>{expressionLabel(expression)}</span>
          </button>
        ))}
      </div>
      <AddExpression key={character} character={character} />
      <MorePictures key={`more-${character}`} character={character} name={name} />
      <h3>
        {t("stage.placeAndSize")}
        <button
          type="button"
          className="small"
          disabled={column === "center" && placement.scale === 1}
          onClick={() => moveCharacter(character, USUAL_PLACE)}
          data-testid="stage-usual-place"
        >
          {t("stage.usualPlace")}
        </button>
      </h3>
      <Segments
        label={t("stage.place")}
        value={column}
        options={[
          { value: "left", label: t("stage.column.left") },
          { value: "center", label: t("stage.column.centre") },
          { value: "right", label: t("stage.column.right") },
          { value: "free", label: t("stage.column.free") },
        ]}
        onChange={(next) => {
          const index = ["left", "center", "right"].indexOf(next);
          if (index >= 0) set({ x: USUAL_X[index], y: USUAL_PLACE.y });
        }}
      />
      <ControlRow label={t("stage.place")} scope="here" hint={{ title: t("stage.place"), text: t("stage.hint.place") }}>
        <FreePlacePad
          label={t("stage.place")}
          value={{ x: round1(placement.x), y: round1(placement.y) }}
          rangeX={[SPRITE_X_MIN * 100, SPRITE_X_MAX * 100]}
          rangeY={[SPRITE_Y_MIN * 100, SPRITE_Y_MAX * 100]}
          onChange={(next) => set({ x: next.x / 100, y: next.y / 100 })}
        />
      </ControlRow>
      <ControlRow
        label={t("stage.size")}
        scope="here"
        changed={placement.scale !== 1}
        onReset={() => moveCharacter(character, scaleKeepingFeet(current.box, 1))}
        hint={{ title: t("stage.size"), text: t("stage.hint.size"), range: `${SPRITE_SCALE_MIN * 100}–${STAGE_SCALE_MAX * 100}%` }}
      >
        <SliderNumber
          label={t("stage.size")}
          value={round1(placement.scale)}
          min={SPRITE_SCALE_MIN * 100}
          max={Math.max(STAGE_SCALE_MAX, placement.scale) * 100}
          unit="%"
          mark={100}
          onChange={(size) => moveCharacter(character, scaleKeepingFeet(current.box, size / 100))}
        />
      </ControlRow>
      {inFront !== null && (
        <ControlRow label={t("stage.inFront")} scope="here" hint={{ title: t("stage.inFront"), text: t("stage.hint.inFront") }}>
          <input
            type="checkbox"
            aria-label={t("stage.inFront")}
            data-testid="stage-in-front"
            checked={inFront}
            onChange={(event) => putInFront(character, event.target.checked)}
          />
        </ControlRow>
      )}
      <HintLine />
    </section>
  );
}

function InsertPanel({ insert, sceneId, stepIndex }: { insert: string; sceneId: string; stepIndex: number }) {
  const steps = useEditor((state) => state.snapshot?.project.scenes[sceneId]?.steps);
  const step = steps?.slice(0, stepIndex + 1).filter((item) => item.type === "insert_show" && item.insert === insert).pop();
  if (step?.type !== "insert_show") return <Shelf sceneId={sceneId} stepIndex={stepIndex} />;
  return (
    <section className="stage-panel" data-testid="stage-inspector" data-insert={insert}>
      <Head title={(step.asset && assetDisplayName(step.asset)) || t("stage.insert")} />
      <ScopeNote scope="here">{t("stage.reach.insert")}</ScopeNote>
      <ControlRow label={t("stage.place")} scope="here" hint={{ title: t("stage.place"), text: t("stage.hint.insertPlace") }}>
        <FreePlacePad
          label={t("stage.place")}
          value={{ x: round1(step.position.x), y: round1(step.position.y) }}
          onChange={(next) => moveInsert(insert, { x: next.x / 100, y: next.y / 100 })}
        />
      </ControlRow>
      <HintLine />
    </section>
  );
}

interface Tile {
  item: ShelfItem;
  name: string;
  thumb: AssetEntry | null;
}

/** The selected line: who says it and how its words look. Everything the stage
 * does with the line also works from here (WCAG 2.5.7). */
function LinePanel({ sceneId, stepIndex }: { sceneId: string; stepIndex: number }) {
  const project = useEditor((state) => state.snapshot?.project);
  const step = project ? lineAt(project, sceneId, stepIndex) : null;
  // Another line, or none: its words close as text.
  useEffect(() => {
    const id = step?.id;
    return () => {
      if (id && useStage.getState().lineText === id) useStage.setState({ lineText: null });
    };
  }, [step?.id]);
  // The keys are named only while words are being typed.
  const typed = useStage((state) => state.textField !== null || (step !== null && state.lineText === step.id));
  if (!project || !step) return <Shelf sceneId={sceneId} stepIndex={stepIndex} />;
  const change = (next: Step) =>
    useEditor.getState().mutateProject((current) => {
      const scene = current.scenes[sceneId];
      if (!scene) return current;
      return {
        ...current,
        scenes: {
          ...current.scenes,
          [sceneId]: { ...scene, steps: scene.steps.map((item) => (item.id === step.id ? next : item)) },
        },
      };
    });
  return (
    <section className="stage-panel" data-testid="stage-inspector" data-line={step.id}>
      <Head title={t("stage.line")} />
      <LineForm key={step.id} project={project} sceneId={sceneId} step={step as LineStepData} onChange={change} />
      <div className="stage-panel-actions">
        <button
          type="button"
          className="small"
          onClick={() => useStage.setState({ lineText: step.id, lineTextReason: null, lineTextCaret: null })}
          data-testid="stage-edit-as-text"
        >
          {t("stage.editAsText")}
        </button>
        <button
          type="button"
          className="small"
          onClick={() => {
            useEditor.getState().mutateProject((current) => removeStep(current, sceneId, step.id));
            undoNote(t("stage.lineRemoved"));
            useEditor.getState().setVisualSelectedId(null);
          }}
        >
          {t("stage.removeLine")}
        </button>
        <button
          type="button"
          className="small"
          data-testid="stage-duplicate-step"
          onClick={() => {
            const index = useEditor.getState().snapshot?.project.scenes[sceneId]?.steps.findIndex((item) => item.id === step.id) ?? -1;
            if (index >= 0) duplicateStepCard(sceneId, index);
          }}
        >
          {t("stage.duplicateStep")}
        </button>
      </div>
      <HintLine />
      {typed && <p className="stage-format-hint" data-testid="line-keys">{t("stage.lineKeys")}</p>}
    </section>
  );
}

/** The answers of the choice on the stage, without typing on the buttons. */
/** All settings on the size of the answer buttons, with that row highlighted
 * and the game preview showing a choice. */
function openAnswerButtons() {
  setThemeScreen("game");
  // The preview shows the answers whose size is being changed.
  setThemeGameState("choice");
  // After the tab: entering Screens drops the stage's selection.
  useEditor.getState().setTab("theme");
  useEditor.getState().setVisualSelectedId("game.choices");
  // ThemeScreen listens once it is on screen.
  window.setTimeout(
    () => window.dispatchEvent(new CustomEvent("vn-open-all-settings", { detail: { owner: "game.choices", path: "choices.height", focus: true } })),
    0,
  );
}

function ChoicePanel({ sceneId, stepIndex, ending = false }: { sceneId: string; stepIndex: number; ending?: boolean }) {
  const project = useEditor((state) => state.snapshot?.project);
  const issues = useEditor((state) => state.snapshot?.issues ?? []);
  const requestedField = useEditor((state) => state.requestedField);
  const dragged = useRef<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [openConditions, setOpenConditions] = useState<Record<number, boolean>>({});
  const [formatting, setFormatting] = useState<number | null>(null);
  useEffect(() => setFormatting(null), [sceneId, stepIndex, ending]);
  // The answer the keys went on to: its field takes the caret once it is there.
  const listRef = useRef<HTMLOListElement>(null);
  const [typeNext, setTypeNext] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (typeNext === null) return;
    listRef.current?.querySelector<HTMLInputElement>(`[data-testid="stage-answer-input-${typeNext}"]`)?.focus();
    setTypeNext(null);
  }, [typeNext]);
  const [exitSelected] = useSceneExitSelected();
  const home = project ? (ending ? { kind: "exit" as const, sceneId } : homeOnStage(project, sceneId, stepIndex, undefined, exitSelected)) : null;
  // The scene's ending, however it was opened (its panel, or its own card's
  // answers on the stage): one heading and the ending's kinds above it.
  const isEnding = ending || home?.kind === "exit";
  const unfit = useStage((state) => (home && state.unfit?.choice === choiceKey(home) ? state.unfit.answers : null));
  const crowded = useStage((state) => home !== null && state.unfit?.choice === choiceKey(home) && state.unfit.crowded);
  // Problems -> Fix on an answer condition opens that answer's fold before
  // the editor's focus frame runs.
  useLayoutEffect(() => {
    const fieldPath = requestedField;
    const match = fieldPath ? /^options\[(\d+)\]\.condition/.exec(fieldPath) : null;
    if (!fieldPath || !match) return;
    const index = Number(match[1]);
    setOpenConditions((current) => (current[index] ? current : { ...current, [index]: true }));
  }, [requestedField]);
  // Once the fold is rendered, focus the field the issue points at.
  useLayoutEffect(() => {
    const fieldPath = requestedField;
    const match = fieldPath ? /^options\[(\d+)\]\.condition/.exec(fieldPath) : null;
    if (!fieldPath || !match || !openConditions[Number(match[1])]) return;
    const field = fieldPath.replace(/^steps\[\d+\]\./, "").replace(/"/g, '\\"');
    const target = document.querySelector<HTMLElement>(`[data-testid="stage-inspector"] [data-issue-field="${field}"]`);
    if (!target) return;
    target.scrollIntoView({ block: "center" });
    target.focus();
  }, [requestedField, openConditions]);
  if (!project || !home) return <Shelf sceneId={sceneId} stepIndex={stepIndex} />;
  const list = answers(project, home);
  const change = (edit: (current: Project) => Project) => useEditor.getState().mutateProject(edit);
  const order = sceneListOrder(project);
  const field = (index: number, name: string) => `options[${index}].${name}`;
  const setOpen = (index: number, open: boolean) =>
    setOpenConditions((current) => ({ ...current, [index]: open }));
  const answerIssues = (index: number) =>
    issues.filter((issue) =>
      issue.scene === sceneId &&
      issue.field.startsWith(`options[${index}].condition`) &&
      (home.kind === "exit" ? issue.step == null : issue.step === stepIndex),
    );
  return (
    <section className={`stage-panel${isEnding ? " stage-step-panel stage-ending-panel" : ""}`} data-testid="stage-inspector" data-choice={home.kind} data-ending={isEnding ? "choice" : undefined} data-fit-checked={unfit ? "" : undefined}>
      {isEnding ? <Head title={t("stage.ending")} /> : <Head title={t("stage.choice")} />}
      {isEnding && <EndingKinds sceneId={sceneId} />}
      {crowded && (
        <div className="stage-fit-note" role="status" data-testid="stage-answers-crowded">
          <span>
            <span aria-hidden="true">⚠ </span>
            {t("stage.answersCrowded")}
          </span>
        </div>
      )}
      <ol className="stage-answers" ref={listRef}>
        {list.map((answer, index) => {
          const doc = parseLine(answer.text);
          const unset = answer.to !== "continue" && !project.scenes[answer.to.scene];
          const to = answer.to === "continue" ? "continue" : unset ? "" : answer.to.scene;
          const condition = answerCondition(project, home, index);
          const open = Boolean(openConditions[index]);
          const problems = answerIssues(index);
          return (
            <li
              key={index}
              data-testid={`stage-panel-answer-${index}`}
              className={dragOver === index ? "drop" : undefined}
              onDragOver={(event) => {
                if (dragged.current === null) return;
                event.preventDefault();
                setDragOver(index);
              }}
              onDragLeave={(event) => setDragOver((at) => (at === index ? null : at))}
              onDrop={(event) => {
                event.preventDefault();
                const from = dragged.current;
                dragged.current = null;
                setDragOver(null);
                if (from !== null && from !== index) change((current) => moveAnswer(current, home, from, index));
              }}
            >
              <span
                className="stage-answer-grip"
                draggable
                role="img"
                aria-label={t("stage.dragAnswer")}
                title={t("stage.dragAnswer")}
                data-testid={`stage-answer-grip-${index}`}
                onDragStart={(event) => {
                  dragged.current = index;
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(index));
                }}
                onDragEnd={() => {
                  dragged.current = null;
                  setDragOver(null);
                }}
              >
                ⠿
              </span>
              <RichTextField
                source={answer.text}
                onChange={(next) => change((current) => setAnswerText(current, home, index, next))}
                ariaLabel={t("stage.answer", { n: index + 1 })}
                dataIssueField={home.kind === "exit" ? `options[${index}].text` : `options[${index}].label`}
                testId={`stage-answer-input-${index}`}
                showFormat={formatting === index}
                context="answer"
                formatHint={null}
                onActive={() => setFormatting(index)}
                onEnter={() => {
                  useEditor.getState().endHistoryGroup();
                  change((current) => addAnswer(current, home, index));
                  setTypeNext(index + 1);
                }}
                onMove={(by) => {
                  const next = index + by;
                  if (next < 0 || next >= list.length) return;
                  change((current) => moveAnswer(current, home, index, next));
                  setTypeNext(next);
                }}
                onClose={() => (document.activeElement as HTMLElement | null)?.blur()}
              />
              {unfit?.includes(index) && (
                <p className="stage-fit-note" role="status" data-testid={`stage-answer-fit-${index}`}>
                  <b>
                    <span aria-hidden="true">⚠ </span>
                    {t("stage.answerSpills")}
                  </b>
                  <span>{t("stage.answerSpillsHint")}</span>
                  <button type="button" className="link" onClick={openAnswerButtons}>
                    {t("stage.answerButtons")}
                  </button>
                </p>
              )}
              <select
                className="v2-field"
                aria-label={t("stage.leadsTo")}
                data-issue-field={home.kind === "exit" ? `options[${index}].target` : `options[${index}].then.goto`}
                value={to}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "+new") {
                    const made = answerToNewScene(project, home, index, t("stage.newScene"));
                    change(() => made.project);
                    useStage.setState({ note: { text: t("stage.sceneMade", { name: made.project.scenes[made.sceneId].title }), action: { label: t("stage.openScene"), run: () => useEditor.getState().openSceneInEditor(made.sceneId) } } });
                  } else change((current) => setDestination(current, home, index, value === "continue" ? "continue" : { scene: value }));
                }}
              >
                {unset && <option value="" disabled>{t("stage.whereTo")}</option>}
                {home.kind === "step" && <option value="continue">{t("stage.goesOn")}</option>}
                {order.map((id) => <option key={id} value={id}>{project.scenes[id].title || id}</option>)}
                <option value="+new">+ {t("stage.newScene")}</option>
              </select>
              <span className="stage-answer-tools">
                <button type="button" className="small" aria-label={t("stage.moveUp")} disabled={index === 0} onClick={() => change((current) => moveAnswer(current, home, index, index - 1))}>↑</button>
                <button type="button" className="small" aria-label={t("stage.moveDown")} disabled={index === list.length - 1} onClick={() => change((current) => moveAnswer(current, home, index, index + 1))}>↓</button>
                <button
                  type="button"
                  className="small"
                  aria-expanded={open}
                  data-testid={`stage-answer-condition-${index}`}
                  title={t("stage.conditionalHint")}
                  onClick={() => setOpen(index, !open)}
                >
                  {t("stage.condition")}
                </button>
                <button
                  type="button"
                  className="small"
                  aria-label={t("stage.removeAnswer")}
                  title={list.length <= 1 ? t("stage.lastAnswer") : t("stage.removeAnswer")}
                  disabled={list.length <= 1}
                  onClick={() => {
                    change((current) => removeAnswer(current, home, index));
                    answerRemovedNote(list[index]?.text ?? "", index);
                  }}
                >
                  ✕
                </button>
              </span>
              {condition && !open && (
                <button
                  type="button"
                  className="stage-answer-condition-summary"
                  data-testid={`stage-answer-condition-summary-${index}`}
                  onClick={() => setOpen(index, true)}
                >
                  {t("stage.conditionIf")} {formatCondition(condition, project) || t("stage.conditionAlways")}
                </button>
              )}
              {open && (
                <div className={`stage-answer-condition${problems.some((issue) => issue.severity === "error") ? " has-error" : problems.length ? " has-warning" : ""}`} data-testid={`stage-answer-condition-editor-${index}`}>
                  <span className="stage-answer-condition-title">{t("stage.conditionTitle")}</span>
                  <ConditionsEditor
                    variables={project.meta.variables}
                    condition={condition ?? { all: [{ variable: "", op: "eq", value: false }] }}
                    showAllLabel={false}
                    canAdd={Boolean(condition)}
                    addLabel={t("scene.addAnotherCondition")}
                    issues={problems.map((issue) => ({ field: issue.field, severity: issue.severity, message: presentIssue(issue, getLocale()).message }))}
                    onChange={(next) => {
                      if (condition) change((current) => setAnswerCondition(current, home, index, next));
                      else if (next.all[0]?.variable) change((current) => setAnswerCondition(current, home, index, next));
                    }}
                    fieldPrefix={field(index, "condition")}
                  />
                  {condition && (
                    <button
                      type="button"
                      className="small stage-answer-condition-remove"
                      data-testid={`stage-answer-remove-condition-${index}`}
                      onClick={() => {
                        change((current) => setAnswerCondition(current, home, index, null));
                        setOpen(index, false);
                        undoNote(t("stage.conditionRemoved"));
                      }}
                    >
                      {t("scene.removeCondition")}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button type="button" className="small" data-issue-field="options" onClick={() => change((current) => addAnswer(current, home, list.length - 1))} data-testid="stage-add-answer">
        + {t("stage.addAnswer")}
      </button>
      {list.length <= 1 && <p className="stage-format-hint" data-testid="stage-one-answer">{t("stage.oneAnswer")}</p>}
      <p className="stage-format-hint">{t("stage.answerKeys")}</p>
      {home.kind === "step" && (() => {
        const index = project.scenes[sceneId]?.steps.findIndex((item) => item.id === home.stepId) ?? -1;
        return index >= 0 ? <StepActions sceneId={sceneId} stepIndex={index} /> : null;
      })()}
    </section>
  );
}

function Shelf({ sceneId, stepIndex }: { sceneId: string; stepIndex: number }) {
  const snapshot = useEditor((state) => state.snapshot);
  const select = useEditor((state) => state.setVisualSelectedId);
  const leadInVersion = useStage((state) => state.stillLeadIn);
  const tab = useStage((state) => state.shelfTab);
  const setTab = (shelfTab: ShelfTab) => useStage.setState({ shelfTab });
  const [query, setQuery] = useState("");
  const [filesOver, setFilesOver] = useState(false);
  const [shelfError, setShelfError] = useState<string | null>(null);
  // The desktop app hands over dropped files itself, with a window point.
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const api = useEditor((state) => state.api);
  useEffect(() => {
    if (tab !== "characters") return;
    return api.onFileDrag?.((event) => {
      const box = scrollRef.current?.getBoundingClientRect();
      const over = event.type !== "leave" && !!box
        && event.x >= box.left && event.x <= box.right && event.y >= box.top && event.y <= box.bottom;
      setFilesOver(event.type !== "drop" && over);
      if (event.type === "drop" && over) {
        setShelfError(null);
        void importCharacters(event.paths).catch((cause) => setShelfError(errorMessage(cause)));
      }
    });
  }, [api, tab]);
  const { earlier: earlierTheme } = useThemeImageSlices();
  const groups = useMemo<{ title: string | null; tiles: Tile[] }[]>(() => {
    if (!snapshot) return [];
    const { assets, project, theme, screens } = snapshot;
    if (tab === "characters") {
      const tiles = Object.values(project.characters).flatMap((character) =>
        Object.entries(character.expressions).map(([expression, asset]): Tile => ({
          item: { kind: "character", character: character.id, expression, asset },
          name: `${character.display_name || character.id}, ${expressionLabel(expression)}`,
          thumb: { path: asset, kind: asset.endsWith(".anim.json") ? "animation" : "image", bytes: 0 },
        })),
      );
      return [{ title: null, tiles }];
    }
    if (tab === "sound") {
      const audio = assets.filter((asset) => asset.kind === "audio");
      const tiles = (kind: "music" | "sound") =>
        audio
          .filter((asset) => audioUse(project, asset) === kind)
          .map((asset): Tile => ({ item: { kind, asset: asset.path }, name: assetDisplayName(asset.path), thumb: null }));
      return [
        { title: t("shelf.music"), tiles: tiles("music") },
        { title: t("shelf.sounds"), tiles: tiles("sound") },
      ];
    }
    // Pictures of characters are on their own tab, and the game's look
    // (buttons, frames) never goes into a moment (QA N2).
    const tiles = shelfPictures({ project, theme, screens, assets }, earlierTheme)
      .map((asset): Tile => ({ item: { kind: "picture", asset: asset.path }, name: assetDisplayName(asset.path), thumb: asset }));
    return [{ title: null, tiles }];
  }, [snapshot, tab, earlierTheme]);
  if (!snapshot) return null;
  const wanted = query.trim().toLowerCase();
  const shown = groups.map((group) => ({ ...group, tiles: group.tiles.filter((tile) => tile.name.toLowerCase().includes(wanted)) }));
  const onStage = charactersAt(snapshot.project, sceneId, stepIndex);
  const leadIn = playerLeadIn(snapshot.project, sceneId, leadInVersion);
  const carried = carriedCharacters(snapshot.project, sceneId, stepIndex, leadIn);
  const before = leadIn.at(-1)?.split(":")[0] ?? "";
  // Picked files land on this shelf; on Characters each picture is a character.
  const shelfEmpty = shown.every((group) => group.tiles.length === 0);
  async function importPicked(files: Array<File | string>) {
    setShelfError(null);
    try {
      if (tab === "characters") await importCharacters(files);
      else await importToShelf(files);
    } catch (cause) {
      setShelfError(errorMessage(cause));
    }
  }
  async function pickAndImport() {
    if (useEditor.getState().infoMock) {
      fileInput.current?.click();
      return;
    }
    const paths = await api.pickImportFiles(tab === "sound" ? "audio" : "image");
    if (paths.length) await importPicked(paths);
  }
  return (
    <section className="stage-panel stage-shelf" data-testid="stage-shelf">
      <div className="stage-panel-head">
        <h2>{t("shelf.title")}</h2>
        <button type="button" className="small" data-testid="shelf-import" onClick={() => void pickAndImport()}>{t("assets.import")}</button>
        {/* The browser has no file dialog of the app's own. */}
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          data-testid="shelf-import-input"
          accept={tab === "sound" ? "audio/*,.ogg,.mp3,.wav" : "image/*,.png,.webp,.jpg,.jpeg"}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) void importPicked(files);
          }}
        />
      </div>
      {onStage.length + carried.length > 0 && (
        <div className="stage-now">
          <span>{t("shelf.onStage")}</span>
          {onStage.map((character) => (
            <button key={character} type="button" className="small" onClick={() => select(`game.sprite.${character}`)} data-testid={`stage-now-${character}`}>
              {characterName(snapshot.project, character)}
            </button>
          ))}
          {carried.map((character) => (
            <CarriedCharacter
              key={character}
              id={character}
              name={characterName(snapshot.project, character)}
              scene={snapshot.project.scenes[before]?.title || before}
            />
          ))}
        </div>
      )}
      <Segments
        label={t("shelf.title")}
        value={tab}
        options={[
          { value: "pictures", label: t("shelf.pictures") },
          { value: "characters", label: t("shelf.characters") },
          { value: "sound", label: t("shelf.sound") },
        ]}
        onChange={setTab}
      />
      <input type="search" className="v2-field" value={query} placeholder={t("shelf.search")} aria-label={t("shelf.search")} onChange={(event) => setQuery(event.target.value)} />
      {tab === "characters" && (
        // Full width above the grid: in the same place whether the shelf is empty or full.
        <AssetPicker
          label={t("shelf.newCharacterTitle")}
          kind="image"
          assets={snapshot.assets}
          value={null}
          onChange={(asset) => { if (asset) characterFromPicture(asset); }}
          trigger={(open) => (
            <button type="button" className="small shelf-new-character" title={t("shelf.newCharacterTitle")} onClick={open} data-testid="shelf-new-character">
              {t("shelf.newCharacter")}
            </button>
          )}
        />
      )}
      <div
        ref={scrollRef}
        className={`shelf-scroll${filesOver ? " files-over" : ""}`}
        data-testid="shelf-scroll"
        onDragOver={(event) => {
          if (tab !== "characters" || !Array.from(event.dataTransfer.types).includes("Files")) return;
          event.preventDefault();
          setFilesOver(true);
        }}
        onDragLeave={() => setFilesOver(false)}
        onDrop={(event) => {
          if (tab !== "characters" || !Array.from(event.dataTransfer.types).includes("Files")) return;
          event.preventDefault();
          event.stopPropagation();
          setFilesOver(false);
          setShelfError(null);
          void importCharacters(Array.from(event.dataTransfer.files)).catch((cause) => setShelfError(errorMessage(cause)));
        }}
      >
        {shown.map((group, index) => (
          <div key={group.title ?? index}>
            {group.title && group.tiles.length > 0 && <h3>{group.title}</h3>}
            <div className={`shelf-tiles of-${tab}`}>
              {group.tiles.map((tile) => {
                const key = `${tile.item.kind}:${tile.item.asset}:${tile.name}`;
                return tile.item.kind === "music" || tile.item.kind === "sound"
                  ? <AudioShelfTile key={key} tile={tile} kind={tile.item.kind} />
                  : <ShelfTile key={key} tile={tile} />;
              })}
            </div>
          </div>
        ))}
        {shelfEmpty && <p className="muted" data-testid="shelf-empty">{t(wanted || tab === "characters" ? "shelf.empty" : `shelf.empty.${tab}`)}</p>}
        {shelfError && <p className="error" role="alert">{shelfError}</p>}
      </div>
      {/* Nothing to drag or click on an empty shelf. */}
      {!shelfEmpty && <p className="muted shelf-hint" data-testid="shelf-hint">{t(tab === "sound" ? "shelf.hint.sound" : "shelf.hint")}</p>}
    </section>
  );
}

/** A small menu under a button of the shelf: beside the button and inside the
 * window; a press elsewhere, Esc, Tab or scrolling closes it. */
function useShelfMenu(menu: { width: number; height: number }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!at) return;
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const close = (event: Event) => {
      if (event.type === "pointerdown" && root.current?.contains(event.target as Node)) return;
      setAt(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        more.current?.focus();
      }
      setAt(null);
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [at]);
  /** Beside the button, inside the window. */
  function open() {
    const button = more.current!.getBoundingClientRect();
    setAt({
      left: Math.max(4, Math.min(button.left, window.innerWidth - menu.width - 4)),
      top: button.bottom + menu.height > window.innerHeight ? button.top - menu.height : button.bottom + 2,
    });
  }
  return { at, setAt, root, more, open };
}

/** A character who stayed from the scene before. */
function CarriedCharacter({ id, name, scene }: { id: string; name: string; scene: string }) {
  const { at, setAt, root, more, open } = useShelfMenu(CARRIED_MENU);
  return (
    <div className="stage-carried" ref={root}>
      <button
        ref={more}
        type="button"
        className="small"
        aria-haspopup="menu"
        aria-expanded={at !== null}
        title={t("shelf.carriedHint", { scene })}
        data-testid={`stage-carried-${id}`}
        onClick={() => (at ? setAt(null) : open())}
      >
        {name} <small>{t("shelf.carried")}</small>
      </button>
      {at && (
        <ul className="stage-menu shelf-menu" role="menu" aria-label={name} style={{ ...at, width: CARRIED_MENU.width }} data-testid="carried-menu">
          <li role="none">
            <button type="button" role="menuitem" data-testid="carried-remove" onClick={() => { setAt(null); removeCarriedCharacter(id); }}>
              {t("shelf.removeCarried")}
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

const CARRIED_MENU = { width: 190, height: 36 };

/** A sound's tile, with a menu for the use the shelf did not guess. */
function AudioShelfTile({ tile, kind }: { tile: Tile; kind: AudioUse }) {
  const { at, setAt, root, more, open } = useShelfMenu(AUDIO_MENU);
  const other: AudioUse = kind === "music" ? "sound" : "music";
  return (
    <div className="shelf-audio" ref={root} onContextMenu={(event) => { event.preventDefault(); open(); }}>
      <ShelfTile tile={tile} />
      <button
        ref={more}
        type="button"
        className="shelf-more"
        aria-haspopup="menu"
        aria-expanded={at !== null}
        aria-label={t("shelf.more", { name: tile.name })}
        data-testid="shelf-more"
        onClick={() => (at ? setAt(null) : open())}
      >
        ⋯
      </button>
      {at && (
        <ul className="stage-menu shelf-menu" role="menu" aria-label={tile.name} style={{ ...at, width: AUDIO_MENU.width }} data-testid="shelf-menu">
          <li role="none">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAt(null);
                more.current?.focus();
                addFromShelf({ kind: other, asset: tile.item.asset }, null);
              }}
            >
              {t(other === "music" ? "shelf.addAsMusic" : "shelf.addAsSound")}
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

const AUDIO_MENU = { width: 170, height: 36 };

/** Dragged with pointer events: the browser's own drag and drop does not work
 * inside every desktop web view, and not with touch. */
function ShelfTile({ tile }: { tile: Tile }) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const root = useRef<HTMLButtonElement>(null);
  const stop = () => {
    start.current = null;
    setDragging(false);
    useStage.setState({ shelfDrag: null });
  };
  useEffect(() => {
    if (!dragging) return;
    // Shift switches a picture's use while it is carried, without moving.
    const onShift = (event: KeyboardEvent) => {
      if (event.key !== "Shift") return;
      const drag = useStage.getState().shelfDrag;
      if (drag && drag.shift !== event.shiftKey) useStage.setState({ shelfDrag: { ...drag, shift: event.shiftKey } });
    };
    window.addEventListener("keydown", onShift);
    window.addEventListener("keyup", onShift);
    return () => {
      window.removeEventListener("keydown", onShift);
      window.removeEventListener("keyup", onShift);
    };
  }, [dragging]);
  useEffect(() => {
    if (!dragging) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      swallowNextClick({ waitForPointerUp: true });
      stop();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [dragging]);
  useEffect(() => (dragging ? scrollAtEdges(() => useStage.getState().shelfDrag?.y ?? null) : undefined), [dragging]);
  useEffect(() => () => useStage.setState({ shelfDrag: null }), []);

  function onPointerMove(event: ReactPointerEvent) {
    const from = start.current;
    if (!from) return;
    if (!dragging) {
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < 4) return;
      setDragging(true);
      const picture = root.current?.querySelector("img");
      const aspect = picture && picture.naturalHeight > 0 ? picture.naturalWidth / picture.naturalHeight : 0.5;
      useStage.setState({ shelfDrag: { item: tile.item, image: picture?.currentSrc || null, aspect, x: event.clientX, y: event.clientY, alt: event.altKey, shift: event.shiftKey, guess: null } });
      if (tile.item.kind === "picture") {
        const item = tile.item;
        void shapeOfPicture(item.asset).then((shape) => {
          const drag = useStage.getState().shelfDrag;
          if (drag?.item !== item) return;
          const guess = guessPictureUse(shape, useStage.getState().stageAspect);
          const aspect = shape ? shape.width / shape.height : drag.aspect;
          useStage.setState({ shelfDrag: { ...drag, guess, aspect } });
        });
      }
      if ((tile.item.kind === "character" || tile.item.kind === "picture") && !tile.item.asset.endsWith(".anim.json")) {
        void previewFor(tile.item.asset).then((image) => {
          const drag = useStage.getState().shelfDrag;
          if (image && drag?.item === tile.item) useStage.setState({ shelfDrag: { ...drag, image } });
        });
      }
      return;
    }
    const drag = useStage.getState().shelfDrag;
    if (drag) useStage.setState({ shelfDrag: { ...drag, x: event.clientX, y: event.clientY, alt: event.altKey, shift: event.shiftKey } });
  }

  function onPointerUp() {
    if (!start.current) return;
    const { dropPlace: place, shelfDrag: carried } = useStage.getState();
    const dropped = dragging;
    stop();
    if (!dropped) return;
    swallowNextClick();
    if (!place) return;
    put(place, carried?.shift ?? false, carried?.guess ?? null);
  }

  /** On the stage: a picture as the label said, anything else as it is. */
  function put(place: Placement | null, shift: boolean, guess: import("./pictureUse").PictureUse | null) {
    const item = tile.item;
    if (item.kind !== "picture") {
      addFromShelf(item, place);
      return;
    }
    void pictureUseOf(item.asset, shift, guess).then((use) => addFromShelf({ ...item, use }, place));
  }

  const drag = useStage((state) => (dragging ? state.shelfDrag : null));
  return (
    <button
      ref={root}
      type="button"
      className="shelf-tile"
      aria-label={t("shelf.add", { name: tile.name })}
      title={tile.name}
      data-testid="shelf-tile"
      data-shelf-item={`${tile.item.kind}:${tile.item.asset}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        start.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={stop}
      onDragStart={(event) => event.preventDefault()}
      onClick={(event) => put(null, event.shiftKey, null)}
    >
      {tile.thumb ? <AssetThumb asset={tile.thumb} lazy /> : <span className="shelf-note" aria-hidden="true">♪</span>}
      <span>{tile.name}</span>
      {drag && (
        <span className="shelf-carried" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {drag.image && (tile.item.kind === "background" || tile.item.kind === "picture") ? <img src={drag.image} alt="" /> : tile.name}
        </span>
      )}
    </button>
  );
}
