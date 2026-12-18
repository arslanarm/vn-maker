import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import type { StepType } from "./model";
import { plainWords, stepKindKey, stepSummary } from "./model";
import { characterName, cleanAssetName, groupSceneMoments, momentChips, momentForStep, momentMusicLane, momentSounds, momentThumbnail, nextScenes, soundBadge, stepForMoment } from "./moments";
import { previewFor } from "../assets/preview";
import { StillImage } from "../visual/StillImage";
import { stillCard } from "../visual/stillRules";
import { t, tp, type MessageKey } from "../i18n";
import { openEffect, useStage } from "../visual/stageSession";

export type StripMode = "moments" | "steps";
type AddType = StepType | "caption";
const ICON: Record<string, string> = {
  line: "message-square", choice: "split", hotspots: "mouse-pointer-click", caption: "type",
  background: "image", show: "user-round", hide: "log-out", insert_show: "images",
  music: "music", sound: "volume-2", camera: "video", scene_effect: "sparkles",
  camera_shake: "vibrate", set: "flag", jump: "arrow-right",
};
const CHIP_ICON: Record<string, string> = { background: "image", show: "log-in", move: "move", face: "user-round", hide: "log-out", music: "music", sound: "volume-2", choice: "split", scene: "clapperboard", camera: "video", insert: "images", effect: "sparkles" };
const ADD_GROUPS: { title: string; types: AddType[] }[] = [
  { title: "strip.playerClicks", types: ["line", "choice", "hotspots", "caption"] },
  { title: "strip.onPicture", types: ["background", "show", "hide", "insert_show"] },
  { title: "strip.feelingLogic", types: ["music", "sound", "camera", "scene_effect", "camera_shake", "set", "jump"] },
];

/** The moment as the player draws it; until then its background or its kind. */
function MomentStill({ scene, step, exit, fallback }: { scene: string; step: string | undefined; exit: boolean; fallback: ReactNode }) {
  const request = useMemo(
    () => (exit ? { scene, exit: true as const } : step ? { scene, step } : null),
    [scene, step, exit],
  );
  return <StillImage card={exit ? stillCard.exitChoice(scene) : stillCard.moment(scene, step ?? "")} request={request} className="v2-moment-still" fallback={fallback} />;
}

export function MomentStrip({ scene, project, selectedStep, selectedMoment: selectedMomentProp, marks = [], mode, onSelectStep, onSelectMoment, onSelectScene, onInsert, onMode }: {
  scene: Scene;
  project: Project;
  selectedStep: number;
  selectedMoment?: number;
  marks?: { moment: number; severity: "error" | "warning" }[];
  mode: StripMode;
  onSelectStep: (index: number) => void;
  onSelectMoment?: (index: number) => void;
  onSelectScene: (id: string) => void;
  onInsert: (index: number, type: AddType) => void;
  onMode: (mode: StripMode) => void;
}) {
  const steps = scene.steps as Step[];
  const moments = groupSceneMoments(steps, scene.exit);
  const selectedMoment = selectedMomentProp ?? momentForStep(moments, selectedStep);
  const [menu, setMenu] = useState<{ slot: number; x: number; y: number; trigger: HTMLElement | null } | null>(null);
  const [previews, setPreviews] = useState<Record<string, string | null>>({});
  const menuRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lanes = momentMusicLane(steps, scene.id);
  const next = nextScenes(scene);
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
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onPointer, true); };
  }, [menu]);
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
    const index = slot <= 0 ? 0 : Math.min(steps.length, (moments[slot - 1]?.end ?? steps.length - 1) + 1);
    onInsert(Math.min(index, steps.length), type);
    setMenu(null);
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
  const menuTitle = (slot: number) => slot >= moments.length ? t("strip.addEnd") : t("strip.addAfter", { number: slot });
  return (
    <div className="v2-moments-wrap" data-testid="moment-strip">
      <div className="v2-strip-tools">
        <button type="button" className="v2-mode-toggle" data-testid="strip-mode-toggle" onClick={switchMode}>
          {mode === "moments" ? t("strip.showEveryStep") : t("strip.showMoments")}
        </button>
      </div>
      {mode === "steps" ? (
        <div className="v2-strip-cards" data-testid="strip-steps" aria-label={t("strip.stepsTitle")}>
          {steps.map((step, index) => (
            <button key={step.id} type="button" data-testid={`strip-step-${index}`} aria-label={`${t("scene.step")} ${index + 1}: ${t(stepKindKey(step.type))}`} className={index === selectedStep ? "v2-strip-card active" : "v2-strip-card"} onClick={() => onSelectStep(index)}>
              <span>{index + 1}</span>
              <b>{t(stepKindKey(step.type))}</b>
              <em>{stepSummary(step, project.meta.variables)}</em>
            </button>
          ))}
        </div>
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
                const plainChoice = Boolean(moment.exitChoice) || wait?.type === "choice";
                const summary = plainChoice
                  ? t("strip.add.choice")
                  : wait?.type === "jump"
                    ? `→ ${project.scenes[wait.to]?.title ?? wait.to}`
                    : wait?.type === "background"
                      // The picture's name, not its path (QA F18).
                      ? cleanAssetName(wait.asset) || t("summary.noImage")
                      : wait ? stepSummary(wait, project.meta.variables) : t("strip.add.choice");
                const speaker = wait?.type === "line" ? characterName(project as any, wait.speaker) : "";
                const lineText = wait?.type === "line" ? (plainWords(wait.text) || t("summary.emptyLine")) : summary;
                const picUrl = thumb.background ? previews[thumb.background] : null;
                const fallback = thumb.background ? cleanAssetName(thumb.background) : thumb.waiting === "choice" ? t("strip.add.choice") : t(stepKindKey((thumb.waiting ?? "line") as any));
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
            <div className="v2-next" data-testid="moment-next">
              <b>{next.length ? t("strip.next") : t("strip.end")}</b>
              {next.map(({ scene: id, answers }, index) => project.scenes[id] && (
                <button
                  key={id}
                  type="button"
                  className={answers.length ? "via" : undefined}
                  title={answers.length ? t("strip.viaAnswers", { answers: answers.map((answer) => t("strip.answerQuoted", { answer })).join(", "), scene: project.scenes[id].title }) : undefined}
                  data-testid={`moment-next-${id}`}
                  aria-label={`${t("strip.nextScene")} ${index + 1}`}
                  aria-description={answers.length ? t("strip.viaAnswers", { answers: answers.map((answer) => t("strip.answerQuoted", { answer })).join(", "), scene: project.scenes[id].title }) : undefined}
                  onClick={() => onSelectScene(id)}
                >
                  {answers.length > 0 && (
                    // Which answers lead there; a compact strip keeps it in the tooltip.
                    <span className="v2-next-via">{t("strip.viaAnswers", { answers: answers.map((answer) => t("strip.answerQuoted", { answer })).join(", "), scene: "" }).trim()} </span>
                  )}
                  {project.scenes[id].title}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {menu && createPortal(
        <div className="v2-add-menu" role="dialog" aria-label={menuTitle(menu.slot)} style={{ left: menu.x, top: menu.y }} data-testid="moment-add-menu" ref={menuRef} onKeyDown={menuKey}>
          <div className="v2-add-menu-title">{menuTitle(menu.slot)}</div>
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
