import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { assetDisplayName } from "../project/assetNames";
import { focusLater } from "./focusLater";
import { createPortal } from "react-dom";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import type { StepType } from "./model";
import { stepKindKey } from "./model";
import { cardWords, stepCardKind, stepCardLabel } from "./cardLabel";
import { formatCondition } from "../graph/condition";
import { characterName, groupSceneMoments, momentChips, momentForStep, momentMusicLane, momentSounds, momentThumbnail, newMomentPlacement, soundBadge, stepForMoment, stripEnding } from "./moments";
import { previewFor } from "../assets/preview";
import { LEAD_IN_MIDDLES, leadInChain } from "./leadIn";
import { StillImage } from "../visual/StillImage";
import { stillCard } from "../visual/stillRules";
import { t, tp, type MessageKey } from "../i18n";
import { openEffect, useStage } from "../visual/stageSession";
import { moveTarget, stepKeyIntent } from "./stepActions";
import { closeWhenPageMoves } from "../visual/pageScroll";

export type StripMode = "moments" | "steps";
type AddType = StepType | "caption";
const ICON: Record<string, string> = {
  line: "message-square", choice: "split", hotspots: "mouse-pointer-click", caption: "type",
  background: "image", show: "user-round", hide: "log-out", insert_show: "images",
  music: "music", sound: "volume-2", camera: "video", scene_effect: "sparkles",
  camera_shake: "vibrate", set: "flag", jump: "arrow-right", insert_hide: "log-out",
};
const CHIP_ICON: Record<string, string> = { background: "image", show: "log-in", move: "move", face: "user-round", hide: "log-out", music: "music", sound: "volume-2", choice: "split", scene: "clapperboard", camera: "video", insert: "images", effect: "sparkles" };
/** Ways out before the scene's end shown in the footer; the rest are counted. */
const EARLIER_SHOWN = 3;
const ADD_GROUPS: { title: string; types: AddType[] }[] = [
  { title: "strip.playerClicks", types: ["line", "choice", "hotspots", "caption"] },
  { title: "strip.onPicture", types: ["background", "show", "hide", "insert_show", "insert_hide"] },
  { title: "strip.feelingLogic", types: ["music", "sound", "camera", "scene_effect", "camera_shake", "set", "jump"] },
];

/** The moment as the player draws it; until then its background or its kind. */
function MomentStill({ scene, step, exit, leadIn, fallback }: { scene: string; step: string | undefined; exit: boolean; leadIn: string; fallback: ReactNode }) {
  // `leadIn`: the scenes leading in, joined by NUL so the request stays stable.
  const request = useMemo(() => {
    const lead_in = leadIn ? leadIn.split("\u0000") : undefined;
    return exit ? { scene, exit: true as const, lead_in } : step ? { scene, step, lead_in } : null;
  }, [scene, step, exit, leadIn]);
  return <StillImage card={exit ? stillCard.exitChoice(scene) : stillCard.moment(scene, step ?? "")} request={request} className="v2-moment-still" fallback={fallback} />;
}

/** One step in "Show every step": drag it, or Alt+↑/↓, Delete and the context
 * menu on the focused card. */
function StepCard({ step, index, active, variables, names, onSelect, onKey, onMenu }: {
  step: Step;
  index: number;
  active: boolean;
  variables: Project["meta"]["variables"];
  names: Pick<Project, "characters" | "scenes">;
  onSelect: () => void;
  onKey: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  onMenu: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: step.id });
  const label = stepCardLabel(step, variables, names);
  const style = {
    transform: transform ? `translate3d(${transform.x}px, 0, 0)` : undefined,
    transition,
    opacity: isDragging ? 0.55 : undefined,
  };
  return (
    <button
      ref={setNodeRef}
      style={style}
      type="button"
      {...attributes}
      {...listeners}
      // The card is a plain button to assistive tech; its keys are in its description.
      role={undefined}
      aria-roledescription={undefined}
      aria-describedby={undefined}
      aria-description={t("stage.stepKeys")}
      data-testid={`strip-step-${index}`}
      data-step-id={step.id}
      aria-label={`${t("scene.step")} ${index + 1}: ${label.kind} · ${label.detail}`}
      className={`v2-strip-card${active ? " active" : ""}${isDragging ? " dragging" : ""}${label.missing ? " gone" : ""}`}
      onClick={onSelect}
      onKeyDown={onKey}
      onContextMenu={onMenu}
    >
      <span>{index + 1}</span>
      <b>{label.kind}</b>
      <em>{label.detail}</em>
    </button>
  );
}

/** A scene the strip's footer leads to, with the answers that lead there. */
function NextButton({ id, title, via, label, onSelect, earlier = false }: { id: string; title: string; via: string; label: string; onSelect: (id: string) => void; earlier?: boolean }) {
  const described = via ? t("strip.viaAnswers", { answers: via, scene: title }) : undefined;
  return (
    <button
      type="button"
      className={via ? "via" : undefined}
      title={described}
      data-testid={earlier ? `moment-earlier-${id}` : `moment-next-${id}`}
      aria-label={label}
      aria-description={described}
      onClick={() => onSelect(id)}
    >
      {via && (
        // Which answers lead there; a compact strip keeps it in the tooltip.
        <span className="v2-next-via">{t("strip.viaAnswers", { answers: via, scene: "" }).trim()} </span>
      )}
      {title}
    </button>
  );
}

export function MomentStrip({ scene, project, selectedStep, selectedMoment: selectedMomentProp, marks = [], mode, onSelectStep, onSelectMoment, onSelectScene, onSelectEnding, onInsert, onMode, onMoveStep, onDuplicateStep, onDeleteStep }: {
  scene: Scene;
  project: Project;
  selectedStep: number;
  selectedMoment?: number;
  marks?: { moment: number; severity: "error" | "warning" }[];
  mode: StripMode;
  onSelectStep: (index: number) => void;
  onSelectMoment?: (index: number) => void;
  onSelectScene: (id: string) => void;
  onSelectEnding?: () => void;
  onInsert: (index: number, type: AddType) => void;
  /** Set the strip to this mode (explicit, safe to repeat or lose a click). */
  onMode: (mode: StripMode) => void;
  onMoveStep?: (from: number, to: number) => void;
  onDuplicateStep?: (index: number) => void;
  onDeleteStep?: (index: number) => void;
}) {
  const steps = scene.steps as Step[];
  const moments = groupSceneMoments(steps, scene.exit);
  // The scenes whose stage this scene opens on, as in play (#9xu2ziyg).
  // A player that takes no lead-in gets none (`stillForPlayer`).
  const leadInVersion = useStage((state) => state.stillLeadIn) || LEAD_IN_MIDDLES;
  const leadIn = leadInChain(project, scene.id, leadInVersion).join("\u0000");
  const selectedMoment = selectedMomentProp ?? momentForStep(moments, selectedStep);
  const [menu, setMenu] = useState<{ slot: number; x: number; y: number; trigger: HTMLElement | null } | null>(null);
  const [previews, setPreviews] = useState<Record<string, string | null>>({});
  const menuRef = useRef<HTMLDivElement>(null);
  const [stepMenu, setStepMenu] = useState<{ index: number; x: number; y: number; trigger: HTMLElement } | null>(null);
  const stepMenuRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const scrollRef = useRef<HTMLDivElement>(null);
  const lanes = momentMusicLane(steps, scene.id);
  const ending = stripEnding(scene);
  const endingTitle = ending.kind === "end" ? t("strip.end") : ending.kind === "answers" ? t("strip.answersDecide") : ending.kind === "conditions" ? t("strip.conditionsDecide") : t("strip.next");
  const quoted = (answers: string[]) => answers.map((answer) => t("strip.answerQuoted", { answer })).join(", ");
  const thumbs = moments.map((m) => momentThumbnail(m, steps));
  const openChip = useStage((state) => state.effect);
  const bgKey = thumbs.map((x) => x.background).filter(Boolean).join("|");
  useEffect(() => {
    let alive = true;
    const paths = [...new Set(thumbs.map((x) => x.background).filter(Boolean) as string[])];
    void Promise.all(paths.map(async (path) => [path, await previewFor(path).catch(() => null)] as const)).then((pairs) => {
      if (alive) setPreviews(Object.fromEntries(pairs));
    });
    return () => { alive = false; };
  }, [bgKey]);
  useEffect(() => {
    if (!menu) return;
    const first = menuRef.current?.querySelector<HTMLButtonElement>("button");
    first?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      menu.trigger?.focus();
      setMenu(null);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (menuRef.current?.contains(target) || menu.trigger?.contains(target))) return;
      setMenu(null);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer, true);
    const still = closeWhenPageMoves(menu.trigger, () => { menu.trigger?.focus({ preventScroll: true }); setMenu(null); });
    return () => { still(); window.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onPointer, true); };
  }, [menu]);
  useEffect(() => {
    if (!stepMenu) return;
    stepMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const close = (focusBack: boolean) => {
      if (focusBack) stepMenu.trigger.focus();
      setStepMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close(true);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && stepMenuRef.current?.contains(target)) return;
      close(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer, true);
    const still = closeWhenPageMoves(stepMenu.trigger, () => { stepMenu.trigger.focus({ preventScroll: true }); setStepMenu(null); });
    return () => { still(); window.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onPointer, true); };
  }, [stepMenu]);
  useEffect(() => {
    if (mode !== "steps") setStepMenu(null);
  }, [mode]);
  useEffect(() => {
    const el = mode === "steps"
      ? document.querySelector<HTMLElement>(`[data-testid="strip-step-${selectedStep}"]`)
      : scrollRef.current?.querySelector<HTMLElement>(`[data-testid="moment-${selectedMoment}"]`);
    const c = mode === "steps" ? el?.closest<HTMLElement>(".v2-strip-cards") : scrollRef.current;
    if (!c || !el) return;
    const cr = c.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.left < cr.left) c.scrollLeft -= cr.left - er.left + 12;
    else if (er.right > cr.right) c.scrollLeft += er.right - cr.right + 12;
  }, [selectedMoment, selectedStep, moments.length, mode]);
  function openMenu(event: MouseEvent<HTMLButtonElement>, slot: number) {
    event.stopPropagation();
    const r = event.currentTarget.getBoundingClientRect();
    setMenu({ slot, x: Math.max(8, Math.min(r.left, window.innerWidth - 580)), y: Math.max(8, r.top - 310), trigger: event.currentTarget });
  }
  function insert(slot: number, type: AddType) {
    onInsert(newMomentPlacement(steps, scene.exit, slot).index, type);
    setMenu(null);
  }
  function stepKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const intent = stepKeyIntent(event);
    if (!intent) return;
    event.preventDefault();
    event.stopPropagation();
    if (intent === "delete") {
      onDeleteStep?.(index);
      return;
    }
    const to = moveTarget(index, intent, steps.length);
    if (to === null) return;
    const card = event.currentTarget;
    const id = steps[index]?.id;
    onMoveStep?.(index, to);
    // The card keeps the focus where it went. Found by its step, not its place:
    // a frame that comes after a newer move must still find this card.
    focusLater(id ? `[data-step-id="${CSS.escape(id)}"]` : `[data-testid="strip-step-${to}"]`, card);
  }
  function openStepMenu(event: MouseEvent<HTMLButtonElement>, index: number) {
    event.preventDefault();
    onSelectStep(index);
    const r = event.currentTarget.getBoundingClientRect();
    // A keyboard context menu has no pointer position: open it at the card.
    const x = event.clientX || r.left + 8;
    const y = event.clientY || r.top + 8;
    setStepMenu({ index, x: Math.max(8, Math.min(x, window.innerWidth - 220)), y: Math.max(8, Math.min(y, window.innerHeight - 100)), trigger: event.currentTarget });
  }
  function stepMenuDo(run: () => void) {
    const trigger = stepMenu?.trigger;
    setStepMenu(null);
    // Back on the card first: the action's late focus then starts from it.
    trigger?.focus();
    run();
  }
  function switchMode() {
    setMenu(null);
    onMode(mode === "moments" ? "steps" : "moments");
  }
  function menuKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    event.preventDefault();
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[nextIndex].focus();
  }
  const menuPlacement = menu ? newMomentPlacement(steps, scene.exit, menu.slot) : null;
  const menuPlacementText = menuPlacement?.after
    ? t("strip.goesAfter", { number: menuPlacement.after })
    : menuPlacement?.beforeChoice
      ? t("strip.goesBeforeChoice", { number: menuPlacement.beforeChoice })
      : null;
  return (
    <div className="v2-moments-wrap" data-testid="moment-strip" data-strip-mode={mode}>
      <div className="v2-strip-tools">
        <button type="button" className="v2-mode-toggle" data-testid="strip-mode-toggle" onClick={switchMode}>
          {mode === "moments" ? t("strip.showEveryStep") : t("strip.showMoments")}
        </button>
      </div>
      {mode === "steps" ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={(event) => {
            const from = steps.findIndex((item) => item.id === event.active.id);
            const to = steps.findIndex((item) => item.id === event.over?.id);
            if (from < 0 || to < 0 || from === to) return;
            onMoveStep?.(from, to);
          }}
        >
          <SortableContext items={steps.map((item) => item.id)} strategy={horizontalListSortingStrategy}>
            <div className="v2-strip-cards" data-testid="strip-steps" aria-label={t("strip.stepsTitle")}>
              {steps.map((step, index) => (
                <StepCard
                  key={step.id}
                  step={step}
                  index={index}
                  active={index === selectedStep}
                  variables={project.meta.variables}
                  names={project}
                  onSelect={() => onSelectStep(index)}
                  onKey={(event) => stepKey(event, index)}
                  onMenu={(event) => openStepMenu(event, index)}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        <div className="v2-moments-scroll" data-testid="strip-moments" ref={scrollRef}>
          <div className="v2-moments-track">
            <div className="v2-moment-row">
              {moments.map((moment, index) => {
                const thumb = thumbs[index];
                const chips = momentChips(moment, steps, t as any, project as any);
                const sounds = momentSounds(moment, steps);
                if (moment.exitChoice) chips.push({ kind: "choice", label: tp("strip.ways", moment.exitChoice) });
                // The scene's own enter and exit (frame 08: ▶ only).
                if (index === 0) chips.unshift({ kind: "scene", label: "", effect: "sceneIn" });
                if (index === moments.length - 1 && scene.exit.type !== "end") chips.push({ kind: "scene", label: "", effect: "sceneOut" });
                const wait = moment.exitOnly ? undefined : steps[moment.end];
                // Every kind in plain words: "Choice: 2 answers" (QA P2-3); a
                // background by the picture's name, not its path (QA F18).
                const summary = moment.exitChoice && wait?.type !== "choice"
                  ? t("strip.cardLabel", { kind: stepCardKind({ type: "choice" }), detail: tp("scene.optionCount", moment.exitChoice) })
                  : wait ? stepCardLabel(wait, project.meta.variables, project).text : "";
                const speaker = wait?.type === "line" && wait.presentation !== "caption" ? characterName(project as any, wait.speaker) : "";
                const lineText = speaker && wait?.type === "line" ? (cardWords(wait.text) || t("card.emptyLine")) : summary;
                const picUrl = thumb.background ? previews[thumb.background] : null;
                const fallback = thumb.background ? assetDisplayName(thumb.background) : thumb.waiting === "choice" ? t("strip.add.choice") : t(stepKindKey((thumb.waiting ?? "line") as any));
                return (
                  <div className={`v2-moment-col${index === selectedMoment ? " active" : ""}`} data-testid={`moment-col-${index}`} key={moment.stepIds.join("|") || `exit-${index}`}>
                    <button type="button" data-testid={`moment-${index}`} className={`v2-moment-card${index === selectedMoment ? " active" : ""}${marks.some((m) => m.moment === index) ? ` mark-${marks.find((m) => m.moment === index)?.severity ?? "warning"}` : ""}`} onClick={() => onSelectMoment ? onSelectMoment(index) : onSelectStep(stepForMoment(moments, index))}>
                      <span className="v2-moment-n">{index + 1}</span>
                      {marks.some((m) => m.moment === index) && <span className={`v2-moment-warn ${marks.find((m) => m.moment === index)?.severity ?? "warning"}`} data-testid={`moment-warning-${index}`}>!</span>}
                      {sounds.length > 0 && (
                        <span className="v2-moment-sound" role="img" data-testid={`moment-sound-${index}`} aria-label={tp("strip.sounds", sounds.length, { names: sounds.join(", ") })} title={tp("strip.sounds", sounds.length, { names: sounds.join(", ") })}>
                          {soundBadge(sounds.length)}
                        </span>
                      )}
                      <span className="v2-moment-pic" data-bg={thumb.background ?? ""} data-wait={thumb.waiting ?? ""}>
                        <MomentStill
                          scene={scene.id}
                          step={steps[stepForMoment(moments, index)]?.id}
                          exit={Boolean(moment.exitChoice)}
                          leadIn={leadIn}
                          fallback={picUrl ? <img src={picUrl} alt="" /> : fallback}
                        />
                      </span>
                      <span className="v2-moment-tx">{speaker ? <><b>{speaker}</b> {lineText}</> : lineText}</span>
                      {/* Room for the chips, which sit over the card as their own buttons. */}
                      <span className="v2-moment-chips v2-chips-room" aria-hidden="true" />
                    </button>
                    <span className="v2-moment-chips v2-chips-over">
                      {chips.map((chip, ci) => {
                        const name = chip.label || (chip.effect ? t(`effect.chip.${chip.effect}` as MessageKey) : chip.kind === "background" ? t("step.background") : chip.kind === "music" ? t("step.music") : "");
                        const body = <>{CHIP_ICON[chip.kind] && <img src={`/icons/v2/${CHIP_ICON[chip.kind]}.svg`} alt="" width="11" height="11" />}{chip.label}</>;
                        if (!chip.effect) return <i key={`${chip.kind}-${ci}`} data-kind={chip.kind} className={`v2-chip v2-chip-${chip.kind}`} title={name} aria-label={name || undefined}>{body}</i>;
                        const stepId = chip.effect === "sceneIn" || chip.effect === "sceneOut" ? scene.id : steps[chip.step ?? -1]?.id ?? "";
                        const open = openChip?.stepId === stepId && openChip.kind === chip.effect;
                        return (
                          <button key={`${chip.kind}-${ci}`} type="button" data-kind={chip.kind} data-effect={chip.effect} data-step={stepId} data-testid={`moment-effect-${index}-${chip.effect}`}
                            className={`v2-chip v2-chip-${chip.kind} v2-chip-effect${open ? " open" : ""}`} title={t("effect.open", { name })} aria-label={t("effect.open", { name })} aria-pressed={open}
                            onClick={() => {
                              if (open) { openEffect(null); return; }
                              if (onSelectMoment) onSelectMoment(index); else onSelectStep(stepForMoment(moments, index));
                              openEffect({ stepId, kind: chip.effect! });
                            }}>{body}</button>
                        );
                      })}
                    </span>
                    {index < moments.length - 1 && (
                      <button type="button" className="v2-moment-plus" data-testid={`moment-add-${index + 1}`} aria-label={t("strip.addAfter", { number: index + 1 })} onClick={(e) => openMenu(e, index + 1)}>+</button>
                    )}
                  </div>
                );
              })}
              <button type="button" className="v2-new-moment" data-testid={`moment-add-${moments.length}`} onClick={(e) => openMenu(e, moments.length)}>
                <span>+</span>{t("strip.newMoment")}
              </button>
            </div>
            {lanes.length > 0 && (
              <div className="v2-music-lane" data-testid="moment-music-lane" style={{ gridTemplateColumns: `repeat(${Math.max(1, moments.length)}, 126px)` }}>
                {lanes.map((lane) => {
                  const a = momentForStep(moments, lane.from);
                  const b = momentForStep(moments, lane.to);
                  return <span key={lane.key} style={{ gridColumn: `${Math.max(1, a + 1)} / ${Math.max(1, b + 2)}` }}><b className="v2-music-label">♪ {lane.label}</b></span>;
                })}
              </div>
            )}
            <div className={`v2-next${ending.earlier.length ? " with-earlier" : ""}`} data-testid="moment-next" data-ending={ending.kind}>
              {onSelectEnding ? (
                <button type="button" className="v2-next-ending" data-testid="moment-ending" title={t("stage.ending")} onClick={onSelectEnding}>
                  {endingTitle}
                </button>
              ) : (
                <b data-testid="moment-ending-text">{endingTitle}</b>
              )}
              {ending.ways.map((way, index) => {
                const via = way.answers.length ? quoted(way.answers) : "";
                // A way decided by a condition says which: "if … → Forest", "otherwise → …".
                const lead = (scene: string) => way.when
                  ? t("strip.ifWay", { condition: formatCondition(way.when, project), scene })
                  : way.otherwise ? t("strip.otherwiseWay", { scene }) : scene;
                if (way.scene === null || !project.scenes[way.scene]) {
                  // The end of the story, or a scene that is gone: words, not a scene to open.
                  const gone = way.scene !== null;
                  const words = lead(!gone ? t("strip.end") : way.scene === "" ? t("scene.pickScene") : t("strip.sceneDeleted"));
                  return (
                    <span key={`way-${index}`} className={`v2-next-end${gone ? " gone" : ""}`} data-testid={gone ? "moment-gone-way" : "moment-end-way"} title={via ? t("strip.viaAnswers", { answers: via, scene: words }) : undefined}>
                      {via && <span className="v2-next-via">{t("strip.viaAnswers", { answers: via, scene: "" }).trim()} </span>}
                      {words}
                    </span>
                  );
                }
                return (
                  <NextButton key={`way-${index}`} id={way.scene} title={lead(project.scenes[way.scene].title)} via={via} label={`${t("strip.nextScene")} ${index + 1}`} onSelect={onSelectScene} />
                );
              })}
              {ending.earlier.length > 0 && (
                // Ways out before the end, quieter (at most three, then "and N more").
                <span className="v2-next-earlier" data-testid="moment-earlier">
                  <span className="v2-next-earlier-label">{t("strip.earlier")}</span>
                  {ending.earlier.slice(0, EARLIER_SHOWN).map(({ scene: id, answers }, index) => project.scenes[id]
                    ? <NextButton key={id} id={id} title={project.scenes[id].title} via={answers.length ? quoted(answers) : ""} label={`${t("strip.nextScene")} ${ending.ways.length + index + 1}`} onSelect={onSelectScene} earlier />
                    : <span key={id} className="v2-next-end gone" data-testid="moment-gone-way">{answers.length ? `${quoted(answers)} → ` : ""}{t("strip.sceneDeleted")}</span>)}
                  {ending.earlier.length > EARLIER_SHOWN && (
                    <span className="v2-next-more" data-testid="moment-earlier-more" title={ending.earlier.slice(EARLIER_SHOWN).map(({ scene: id }) => project.scenes[id]?.title ?? t("strip.sceneDeleted")).join(", ")}>
                      {t("strip.andMore", { count: ending.earlier.length - EARLIER_SHOWN })}
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
      {stepMenu && createPortal(
        <div
          className="v2-add-menu v2-step-menu"
          role="menu"
          aria-label={t("stage.stepMenu", { number: stepMenu.index + 1, kind: t(stepKindKey(steps[stepMenu.index]?.type ?? "line")) })}
          style={{ left: stepMenu.x, top: stepMenu.y }}
          data-testid="strip-step-menu"
          ref={stepMenuRef}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            const items = [...(stepMenuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
            const current = items.indexOf(document.activeElement as HTMLButtonElement);
            items[(current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
          }}
        >
          <button type="button" role="menuitem" data-testid="strip-step-duplicate" onClick={() => stepMenuDo(() => onDuplicateStep?.(stepMenu.index))}>
            {t("stage.duplicateStep")}
          </button>
          <button type="button" role="menuitem" className="danger" data-testid="strip-step-delete" onClick={() => stepMenuDo(() => onDeleteStep?.(stepMenu.index))}>
            {t("stage.deleteStep")}
          </button>
        </div>,
        document.body,
      )}
      {menu && createPortal(
        <div className="v2-add-menu" role="dialog" aria-label={t("strip.newMoment")} style={{ left: menu.x, top: menu.y }} data-testid="moment-add-menu" ref={menuRef} onKeyDown={menuKey}>
          <div className="v2-add-menu-title">{t("strip.newMoment")}</div>
          {menuPlacementText && <div className="v2-add-menu-sub" data-testid="moment-add-placement">{menuPlacementText}</div>}
          <div className="v2-add-menu-cols">
            {ADD_GROUPS.map((group) => (
              <div key={group.title}>
                <div className="v2-add-menu-group">{t(group.title as any)}</div>
                {group.types.map((type) => (
                  <button key={type} type="button" data-testid={`moment-add-type-${type}`} onClick={() => insert(menu.slot, type)}>
                    {ICON[type] && <img src={`/icons/v2/${ICON[type]}.svg`} alt="" width="15" height="15" />}
                    {t(("strip.add." + type) as any)}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
