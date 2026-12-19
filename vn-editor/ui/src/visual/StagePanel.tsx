import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AssetPicker, AssetThumb } from "../components/AssetPicker";
import { errorMessage } from "../errors";
import type { AssetEntry } from "../api/types";
import { previewFor } from "../assets/preview";
import { t, type MessageKey } from "../i18n";
import { EffectPanel, PacePicker } from "./EffectPanel";
import { HotspotsFields } from "../screens/SceneEditor";
import { hotspotList, useHotspotEdit } from "../scene/hotspot-edit";
import { CAMERA_ZOOM_MAX, CAMERA_ZOOM_MIN, cameraOfStep, clampCamera, USUAL_CAMERA, type CameraValues } from "./cameraFrame";
import { useCameraBefore, writeCamera } from "./CameraStage";
import { EFFECT_MS_MAX, msOfSeconds, secondsOf } from "./scrub";
import type { Easing } from "../gen/Easing";
import { cleanPatch, themeCategory, useForEvery, withPatch, withThemeDefault, type EffectChip, type EffectPatch, type ThemeTransition } from "./effectChoice";
import { effectField } from "./effectTarget";
import { useI18n } from "../I18nProvider";
import { assetReferences } from "../project/references";
import { characterName, cleanAssetName, groupSceneMoments, momentForStep, stepForMoment } from "../scene/moments";
import { StillImage } from "./StillImage";
import { stillCard } from "./stillRules";
import {
  SPRITE_SCALE_MIN,
  SPRITE_X_MAX,
  SPRITE_X_MIN,
  SPRITE_Y_MAX,
  SPRITE_Y_MIN,
} from "../scene/spriteLimits";
import { useEditor } from "../store";
import { InspectorPanel } from "../v2/SettingsPanels";
import { setScenePanel, setThemeGameState, setThemeScreen, useSceneExitSelected, useScenePanel } from "../v2/stage";
import { panelKind } from "../scene/stepActions";
import { createExit, stepKindKey } from "../scene/model";
import { ConditionsEditor } from "../components/ConditionsEditor";
import { presentIssue } from "../problems/present";
import { variableLabel } from "../variables/variables";
import { OP_SYMBOLS, formatValue } from "../graph/condition";
import { deleteStepCard, duplicateStepCard } from "./stepCommands";
import type { Step } from "../gen/Step";
import type { Exit } from "../gen/Exit";
import { inspectorRows } from "../theme/inspector";
import { themeForEditing } from "../theme/defaults";
import { ControlRow, FreePlacePad, HintLine, NumberField, ScopeNote, Segments, SliderNumber, Switch, TimeSlider } from "../v2/controls";
import { swallowNextClick } from "./clickGuard";
import { openInScene, openEffect, addFromShelf, characterFromPicture, currentCharacter, importCharacters, renameCharacter, moveCharacter, moveInsert, pictureUseOf, undoNote, useStage, type ShelfTab } from "./stageSession";
import { guessPictureUse } from "./pictureUse";
import { shapeOfPicture } from "./pictureShape";
import { homeOnStage } from "./StageAnswers";
import { choiceKey } from "./answerFit";
import { addAnswer, answerCondition, answers, answerToNewScene, moveAnswer, removeAnswer, setAnswerCondition, setAnswerText, setDestination } from "./stageChoices";
import { FormatControls, type FormatEdit } from "./StageFormat";
import { lineAt, lineTextRows, removeStep, setLineText, setSpeaker } from "./stageLines";
import { parseLine, retype, styleIn, writeLine } from "./stageRich";
import { sceneStoryOrder } from "../scene/storyOrder";
import { sceneChangeLines } from "./sceneScrub";
import type { Project } from "../gen/Project";
import { inspectorOwnerLabel } from "../theme/inspector";
import { getLocale } from "../i18n";
import { charactersAt, positionFor, storyTarget, type ShelfItem } from "./storyElements";
import { clampPlacement, scaleKeepingFeet, STAGE_SCALE_MAX, USUAL_PLACE, USUAL_X, type Placement } from "./storyPlacement";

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
  if (shownType === "hotspots" && !effect) return <HotspotPanel sceneId={sceneId} stepIndex={stepIndex} />;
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
        <button type="button" className="small" onClick={() => openEffect(null)} data-testid="stage-back">{t("stage.back")}</button>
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
  const lines = useMemo(() => (project ? sceneChangeLines(project as never, sceneId, chip) : null), [project, sceneId, chip]);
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
            onClick={() => openInScene(override.scene, override.kind === "exit" ? "sceneOut" : "ending")}>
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
        <button type="button" className="small" onClick={() => openEffect(null)} data-testid="stage-back">{t("stage.back")}</button>
      </div>
      <ScopeNote scope="here">{t("camera.scope")}</ScopeNote>
      <PlayerWillSee sceneId={sceneId} momentStepId={cameraMomentStep(scene, index)} />
      <ControlRow label={t("camera.zoom")}>
        <span data-testid="camera-zoom">
          <SliderNumber label={t("camera.zoom")} value={camera.zoom} min={CAMERA_ZOOM_MIN} max={CAMERA_ZOOM_MAX} step={0.05} unit="×" mark={1}
            onChange={(zoom) => setCamera({ ...camera, zoom })} />
        </span>
      </ControlRow>
      <ControlRow label={t("camera.aim")}>
        <span className="camera-aim-fields" data-testid="camera-aim">
          <label>↔<NumberField label={t("camera.across")} value={Math.round(camera.x * 1000) / 10} min={0} max={100} step={0.1} onChange={(x) => setCamera({ ...camera, x: x / 100 })} /><em>%</em></label>
          <label>↕<NumberField label={t("camera.down")} value={Math.round(camera.y * 1000) / 10} min={0} max={100} step={0.1} onChange={(y) => setCamera({ ...camera, y: y / 100 })} /><em>%</em></label>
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
          useEditor.getState().setTab("theme");
          // ThemeScreen listens once it is on screen.
          window.setTimeout(() => window.dispatchEvent(new CustomEvent("vn-open-all-settings", { detail: { owner, path: null } })), 0);
        }}
      />
    </section>
  );
}

function Head({ title, reach = "here" }: { title: string; reach?: "here" | "all" }) {
  const select = useEditor((state) => state.setVisualSelectedId);
  return (
    <div className={`stage-panel-head reach-${reach}`}>
      <h2>{title}</h2>
      <button type="button" className="small" onClick={() => { select(null); setScenePanel(null); }} data-testid="stage-back">{t("stage.back")}</button>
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
  const current = currentCharacter(character);
  if (!project || !current) return <Shelf sceneId={sceneId} stepIndex={stepIndex} />;
  const placement = dragged?.character === character ? dragged.place : current.box.placement;
  const name = characterName(project, character);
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
          value={project.characters[character]?.display_name ?? ""}
          onChange={(event) => renameCharacter(character, event.target.value)}
        />
      </label>
      <h3>{t("stage.expression")}</h3>
      <div className="stage-faces">
        {expressions.map(([expression, asset]) => (
          <button
            key={expression}
            type="button"
            aria-pressed={expression === current.expression}
            onClick={() => addFromShelf({ kind: "character", character, expression, asset }, placement)}
          >
            <AssetThumb asset={{ path: asset, kind: asset.endsWith(".anim.json") ? "animation" : "image", bytes: 0 }} lazy />
            <span>{expression}</span>
          </button>
        ))}
      </div>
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
      <Head title={cleanAssetName(step.asset) || t("stage.insert")} />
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
  const field = useStage((state) => state.textField);
  const step = project ? lineAt(project, sceneId, stepIndex) : null;
  const asText = useStage((state) => step !== null && state.lineText === step.id);
  // Another line, or none: its words close as text.
  useEffect(() => {
    const id = step?.id;
    return () => {
      if (id && useStage.getState().lineText === id) useStage.setState({ lineText: null });
    };
  }, [step?.id]);
  if (!project || !step) return <Shelf sceneId={sceneId} stepIndex={stepIndex} />;
  const doc = parseLine(step.text);
  const write = (text: string) => useEditor.getState().mutateProject((current) => setLineText(current, sceneId, step.id, text));
  const edit: FormatEdit = field
    ? (change, options) => field.api.edit(change, options)
    : (change) => {
        if (doc) write(writeLine(change(doc, 0, doc.text.length)));
      };
  const askText = () => useStage.setState({ lineText: step.id, lineTextReason: null, lineTextCaret: null });
  return (
    <section className="stage-panel" data-testid="stage-inspector" data-line={step.id}>
      <Head title={t("stage.line")} />
      {(step as LineStepData).presentation !== "caption" && <ControlRow label={t("stage.speaker")} scope="here">
        <select
          className="v2-field"
          aria-label={t("stage.speaker")}
          value={step.speaker ?? ""}
          data-testid="stage-panel-speaker"
          onChange={(event) => useEditor.getState().mutateProject((current) => setSpeaker(current, sceneId, step.id, event.target.value || null))}
        >
          {Object.keys(project.characters ?? {}).map((id) => <option key={id} value={id}>{characterName(project, id)}</option>)}
          <option value="">{t("stage.noName")}</option>
        </select>
      </ControlRow>}
      <LineShowAs key={step.id} sceneId={sceneId} step={step} />
      {asText && <LineAsText key={step.id} text={step.text} onText={write} />}
      {doc && asText ? (
        // Formatting works on the stage; the box takes the words as text.
        <fieldset className="stage-format-off" disabled>
          <FormatControls state={styleIn(doc, 0, doc.text.length)} edit={edit} wait={0} words={false} variant="panel" />
          <p className="stage-format-hint" data-testid="stage-format-as-text">{t("stage.format.asText")}</p>
        </fieldset>
      ) : doc ? (
        <FormatControls state={field?.state ?? styleIn(doc, 0, doc.text.length)} edit={edit} wait={field ? field.wait : null} words={field ? field.words : true} variant="panel" />
      ) : (
        <p className="stage-format-hint">{t("stage.fallback.tags")}</p>
      )}
      <div className="stage-panel-actions">
        <button type="button" className="small" onClick={askText} data-testid="stage-edit-as-text">{t("stage.editAsText")}</button>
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
      <p className="stage-format-hint">{t("stage.lineKeys")}</p>
    </section>
  );
}

type LineStepData = Extract<Step, { type: "line" }> & { presentation?: string; caption_style?: string };

/** Dialogue box or caption: how the player sees this line. A caption picks one
 * of the theme's caption styles. */
function LineShowAs({ sceneId, step }: { sceneId: string; step: Extract<Step, { type: "line" }> }) {
  const theme = useEditor((state) => state.snapshot?.theme);
  const line = step as LineStepData;
  const presentation = line.presentation === "caption" ? "caption" : "box";
  const styles = Object.keys(((theme as { captions?: { styles?: Record<string, unknown> } } | null | undefined)?.captions?.styles ?? {}));
  if (!styles.includes("default")) styles.unshift("default");
  const style = line.caption_style && styles.includes(line.caption_style) ? line.caption_style : "default";
  // A caption has no speaker; switching back brings this line's last one back.
  // Keyed by the step (see LinePanel), so one line's speaker never reaches another.
  const remembered = useRef<string | null>(step.speaker ?? null);
  const change = (edit: (current: LineStepData) => LineStepData) =>
    useEditor.getState().mutateProject((project) => {
      const scene = project.scenes[sceneId];
      if (!scene) return project;
      return {
        ...project,
        scenes: { ...project.scenes, [sceneId]: { ...scene, steps: scene.steps.map((item) => (item.id === step.id ? (edit(item as LineStepData) as Step) : item)) } },
      };
    });
  return (
    <>
      <ControlRow label={t("stage.showAs")} scope="here">
        <Segments
          label={t("stage.showAs")}
          value={presentation}
          options={[
            { value: "box", label: t("stage.showAs.box") },
            { value: "caption", label: t("scene.caption") },
          ]}
          onChange={(next) =>
            change((current) => {
              const updated = { ...current };
              if (next === "caption") {
                if (current.speaker) remembered.current = current.speaker;
                updated.presentation = "caption";
                updated.caption_style = style;
                delete (updated as { speaker?: string | null }).speaker;
              } else {
                delete updated.presentation;
                delete updated.caption_style;
                if (remembered.current) updated.speaker = remembered.current;
              }
              return updated;
            })
          }
        />
      </ControlRow>
      {presentation === "caption" && (
        <ControlRow label={t("scene.captionStyle")} scope="here">
          <select
            className="v2-field"
            aria-label={t("scene.captionStyle")}
            data-testid="stage-caption-style"
            data-issue-field="caption_style"
            value={style}
            onChange={(event) => change((current) => ({ ...current, caption_style: event.target.value }))}
          >
            {styles.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </ControlRow>
      )}
    </>
  );
}

/** The words of the line as written, tags and all: where a line the stage
 * can't type is edited. It opens in full view with its first words showing
 * (QA F5). */
function LineAsText({ text, onText }: { text: string; onText: (text: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const reason = useStage((state) => state.lineTextReason);
  useEffect(() => {
    const node = area.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    // Moved here while typed on the stage: typing goes on at the same place.
    const caret = useStage.getState().lineTextCaret;
    if (caret !== null) {
      const at = Math.min(caret, node.value.length);
      node.setSelectionRange(at, at);
      useStage.setState({ lineTextCaret: null });
    } else {
      node.setSelectionRange(0, 0);
      node.scrollTop = 0;
    }
    node.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <label className="stage-line-text">
      <span data-testid="stage-line-text-why">{reason ? t(`stage.asText.${reason}`) : t("stage.lineAsText")}</span>
      <textarea
        ref={area}
        className="v2-field"
        aria-label={t("stage.lineAsText")}
        value={text}
        rows={lineTextRows(text)}
        spellCheck={false}
        data-issue-field="text"
        data-testid="stage-line-text"
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          const key = event.key.toLowerCase();
          if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
            // One history with the stage and the panel, not the box's own.
            event.preventDefault();
            const store = useEditor.getState();
            if (key === "y" || event.shiftKey) store.redo();
            else store.undo();
            return;
          }
          if (event.key !== "Escape") return;
          event.preventDefault();
          useStage.setState({ lineText: null });
        }}
      />
    </label>
  );
}

/** The answers of the choice on the stage, without typing on the buttons. */
/** All settings on the size of the answer buttons, with that row highlighted
 * and the game preview showing a choice. */
function openAnswerButtons() {
  setThemeScreen("game");
  // The preview shows the answers whose size is being changed.
  setThemeGameState("choice");
  useEditor.getState().setVisualSelectedId("game.choices");
  useEditor.getState().setTab("theme");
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
  const [exitSelected] = useSceneExitSelected();
  const home = project ? (ending ? { kind: "exit" as const, sceneId } : homeOnStage(project, sceneId, stepIndex, undefined, exitSelected)) : null;
  // The scene's ending, however it was opened (its panel, or its own card's
  // answers on the stage): one heading and the ending's kinds above it.
  const isEnding = ending || home?.kind === "exit";
  const unfit = useStage((state) => (home && state.unfit?.choice === choiceKey(home) ? state.unfit.answers : null));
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
  const order = sceneStoryOrder(project);
  const field = (index: number, name: string) => `options[${index}].${name}`;
  const setOpen = (index: number, open: boolean) =>
    setOpenConditions((current) => ({ ...current, [index]: open }));
  const summary = (condition: { all: { variable: string; op: keyof typeof OP_SYMBOLS; value: boolean | number | string }[] }) => {
    if (condition.all.length === 0) return t("stage.conditionAlways");
    return condition.all
      .map((comparison) => {
        const variable = project.meta.variables.find((item) => item.id === comparison.variable);
        const label = variableLabel(project, comparison.variable);
        if (variable?.kind === "bool") {
          const yes = comparison.op === "ne" ? !Boolean(comparison.value) : Boolean(comparison.value);
          return `${label} — ${t(yes ? "condition.yes" : "condition.no")}`;
        }
        return `${label} ${OP_SYMBOLS[comparison.op]} ${formatValue(comparison.value)}`;
      })
      .join(` ${t("graph.and")} `);
  };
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
      <ol className="stage-answers">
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
              <input
                className="v2-field"
                data-testid={`stage-answer-input-${index}`}
                aria-label={t("stage.answer", { n: index + 1 })}
                data-issue-field={home.kind === "exit" ? `options[${index}].text` : `options[${index}].label`}
                value={doc ? doc.text : answer.text}
                readOnly={!doc}
                onChange={(event) => doc && change((current) => setAnswerText(current, home, index, writeLine(retype(doc, event.target.value, event.target.selectionStart ?? undefined))))}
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
                    undoNote(t("stage.answerRemoved"));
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
                  {t("stage.conditionIf")} {summary(condition)}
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
      {list.length <= 1 && <p className="stage-format-hint">{t("stage.lastAnswer")}</p>}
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
  const tab = useStage((state) => state.shelfTab);
  const setTab = (shelfTab: ShelfTab) => useStage.setState({ shelfTab });
  const [query, setQuery] = useState("");
  const [filesOver, setFilesOver] = useState(false);
  const [shelfError, setShelfError] = useState<string | null>(null);
  // The desktop app hands over dropped files itself, with a window point.
  const scrollRef = useRef<HTMLDivElement>(null);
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
  const groups = useMemo<{ title: string | null; tiles: Tile[] }[]>(() => {
    if (!snapshot) return [];
    const { assets, project, theme, screens } = snapshot;
    if (tab === "characters") {
      const tiles = Object.values(project.characters).flatMap((character) =>
        Object.entries(character.expressions).map(([expression, asset]): Tile => ({
          item: { kind: "character", character: character.id, expression, asset },
          name: `${character.display_name || character.id}, ${expression}`,
          thumb: { path: asset, kind: asset.endsWith(".anim.json") ? "animation" : "image", bytes: 0 },
        })),
      );
      return [{ title: null, tiles }];
    }
    if (tab === "sound") {
      const audio = assets.filter((asset) => asset.kind === "audio");
      const isMusic = (path: string) =>
        /(^|\/|_)(music|bgm)/i.test(path) ||
        Object.values(project.scenes).some((scene) => scene?.steps.some((step) => step.type === "music" && step.asset === path));
      const tiles = (kind: "music" | "sound") =>
        audio
          .filter((asset) => isMusic(asset.path) === (kind === "music"))
          .map((asset): Tile => ({ item: { kind, asset: asset.path }, name: cleanAssetName(asset.path), thumb: null }));
      return [
        { title: t("shelf.music"), tiles: tiles("music") },
        { title: t("shelf.sounds"), tiles: tiles("sound") },
      ];
    }
    const faces = new Set(
      Object.values(project.characters).flatMap((character) => [
        ...Object.values(character.expressions),
        ...Object.values(character.talk ?? {}),
      ]),
    );
    // Pictures of characters are on their own tab, and parts of the game's
    // look (buttons, frames) are not backgrounds.
    const tiles = assets
      .filter((asset) => (asset.kind === "image" || asset.kind === "animation") && !faces.has(asset.path))
      .filter((asset) => {
        const used = assetReferences(project, theme, screens, asset.path);
        return used.length === 0 || used.some((reference) => reference.kind === "scene") || /(^|\/)bg|background/i.test(asset.path);
      })
      .map((asset): Tile => ({ item: { kind: "picture", asset: asset.path }, name: cleanAssetName(asset.path), thumb: asset }));
    return [{ title: null, tiles }];
  }, [snapshot, tab]);
  if (!snapshot) return null;
  const wanted = query.trim().toLowerCase();
  const shown = groups.map((group) => ({ ...group, tiles: group.tiles.filter((tile) => tile.name.toLowerCase().includes(wanted)) }));
  const onStage = charactersAt(snapshot.project, sceneId, stepIndex);
  return (
    <section className="stage-panel stage-shelf" data-testid="stage-shelf">
      <div className="stage-panel-head">
        <h2>{t("shelf.title")}</h2>
        <button type="button" className="small" onClick={() => useEditor.getState().setTab("library")}>{t("assets.import")}</button>
      </div>
      {onStage.length > 0 && (
        <div className="stage-now">
          <span>{t("shelf.onStage")}</span>
          {onStage.map((character) => (
            <button key={character} type="button" className="small" onClick={() => select(`game.sprite.${character}`)} data-testid={`stage-now-${character}`}>
              {characterName(snapshot.project, character)}
            </button>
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
              {group.tiles.map((tile) => <ShelfTile key={`${tile.item.kind}:${tile.item.asset}:${tile.name}`} tile={tile} />)}

            </div>
          </div>
        ))}
        {shown.every((group) => group.tiles.length === 0) && <p className="muted">{t("shelf.empty")}</p>}
        {shelfError && <p className="error" role="alert">{shelfError}</p>}
      </div>
      <p className="muted shelf-hint">{t("shelf.hint")}</p>
    </section>
  );
}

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
  function put(place: Placement, shift: boolean, guess: import("./pictureUse").PictureUse | null) {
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
      onClick={(event) => put(USUAL_PLACE, event.shiftKey, null)}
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
