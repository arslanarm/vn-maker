import { useEffect, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import type { StepType } from "./model";
import { stepKindKey, stepSummary } from "./model";
import { groupMoments, momentChips, momentForStep, momentMusicLane, momentThumbnail, nextSceneTargets, stepForMoment } from "./moments";
import { t, tp } from "../i18n";

export type StripMode = "moments" | "steps";

const ADD_GROUPS: { title: string; types: StepType[] }[] = [
  { title: "strip.playerClicks", types: ["line", "choice", "hotspots"] },
  { title: "strip.onPicture", types: ["background", "show", "hide", "insert_show"] },
  { title: "strip.feelingLogic", types: ["music", "sound", "camera", "scene_effect", "camera_shake", "set", "jump"] },
];

export function MomentStrip({ scene, project, selectedStep, mode, onSelectStep, onSelectScene, onInsert, onMode }: {
  scene: Scene;
  project: Project;
  selectedStep: number;
  mode: StripMode;
  onSelectStep: (index: number) => void;
  onSelectScene: (id: string) => void;
  onInsert: (index: number, type: StepType) => void;
  onMode: (mode: StripMode) => void;
}) {
  const steps = scene.steps as Step[];
  const moments = groupMoments(steps);
  const selectedMoment = momentForStep(moments, selectedStep);
  const [menu, setMenu] = useState<{ slot: number; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") setMenu(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);
  const lanes = momentMusicLane(steps, scene.id);
  const next = nextSceneTargets(scene);
  function openMenu(event: MouseEvent<HTMLButtonElement>, slot: number) {
    event.stopPropagation();
    const r = event.currentTarget.getBoundingClientRect();
    setMenu({ slot, x: Math.max(8, Math.min(r.left, window.innerWidth - 580)), y: Math.max(8, r.top - 310) });
  }
  function insert(slot: number, type: StepType) {
    const index = slot <= 0 ? 0 : (moments[slot - 1]?.end ?? steps.length - 1) + 1;
    onInsert(Math.min(index, steps.length), type);
    setMenu(null);
  }
  const menuTitle = (slot: number) => slot <= 0 ? t("strip.addBefore", { number: 1 }) : slot >= moments.length ? t("strip.addEnd") : t("strip.addAfter", { number: slot });
  const plus = (slot: number, className = "") => (
    <button type="button" className={`v2-moment-plus ${className}`} data-testid={`moment-add-${slot}`} aria-label={slot <= 0 ? t("strip.addBefore", { number: 1 }) : slot >= moments.length ? t("strip.addEnd") : t("strip.addAfter", { number: slot })} onClick={(e) => openMenu(e, slot)}>+</button>
  );
  return (
    <div className="v2-moments-wrap" data-testid="moment-strip">
      <div className="v2-strip-tools">
        <button type="button" className="v2-mode-toggle" data-testid="strip-mode-toggle" onClick={() => onMode(mode === "moments" ? "steps" : "moments")}>
          {mode === "moments" ? t("strip.showEveryStep") : t("strip.showMoments")}
        </button>
      </div>
      {mode === "steps" ? (
        <div className="v2-strip-cards" data-testid="strip-steps" aria-label={t("strip.stepsTitle")}>
          {steps.length === 0 && <span className="v2-strip-empty">{t("scene.noStep")}</span>}
          {steps.map((step, index) => (
            <button key={step.id} type="button" data-testid={`strip-step-${index}`} aria-label={`${t("scene.step")} ${index + 1}: ${t(stepKindKey(step.type))}`} className={index === selectedStep ? "v2-strip-card active" : "v2-strip-card"} onClick={() => onSelectStep(index)}>
              <span>{index + 1}</span>
              <b>{t(stepKindKey(step.type))}</b>
              <em>{stepSummary(step, project.meta.variables)}</em>
            </button>
          ))}
        </div>
      ) : (
        <div className="v2-moments" data-testid="strip-moments">
          {moments.length === 0 && <span className="v2-strip-empty">{t("strip.newMoment")}</span>}
          {moments.map((moment, index) => {
            const thumb = momentThumbnail(moment, steps);
            const chips = momentChips(moment, steps, t as any);
            const wait = steps[moment.end];
            const summary = wait ? stepSummary(wait, project.meta.variables) : "";
            return (
              <div className="v2-moment-slot" key={moment.stepIds.join("|") || index}>
                {plus(index)}
                <button type="button" data-testid={`moment-${index}`} className={index === selectedMoment ? "v2-moment-card active" : "v2-moment-card"} onClick={() => onSelectStep(stepForMoment(moments, index))}>
                  <span className="v2-moment-n">{index + 1}</span>
                  <span className="v2-moment-pic" data-bg={thumb.background ?? ""} data-wait={thumb.waiting ?? ""}>
                    {thumb.background ? thumb.background.split("/").pop() : (wait ? t(stepKindKey(wait.type)) : t("strip.newMoment"))}
                  </span>
                  <span className="v2-moment-tx">{wait?.type === "line" ? (wait.text || t(stepKindKey(wait.type))) : summary || t(stepKindKey(wait?.type ?? "line"))}</span>
                  <span className="v2-moment-chips">
                    {chips.map((chip, ci) => <i key={`${chip.kind}-${ci}`} data-kind={chip.kind} className={`v2-chip v2-chip-${chip.kind}`}>{chip.label}</i>)}
                  </span>
                </button>
              </div>
            );
          })}
          {plus(moments.length, "end")}
          {lanes.length > 0 && (
            <div className="v2-music-lane" data-testid="moment-music-lane" style={{ gridTemplateColumns: `repeat(${Math.max(1, moments.length)}, minmax(118px, 1fr))` }}>
              {lanes.map((lane) => {
                const a = momentForStep(moments, lane.from);
                const b = momentForStep(moments, lane.to);
                return <span key={lane.key} style={{ gridColumn: `${Math.max(1, a + 1)} / ${Math.max(1, b + 2)}` }}>♪ {lane.label}</span>;
              })}
            </div>
          )}
          <div className="v2-next" data-testid="moment-next">
            <b>{next.length ? t("strip.next") : t("strip.end")}</b>
            {next.map((id, index) => project.scenes[id] && (
              <button key={id} type="button" data-testid={`moment-next-${id}`} aria-label={`${t("strip.nextScene")} ${index + 1}`} onClick={() => onSelectScene(id)}>{project.scenes[id].title}</button>
            ))}
          </div>
        </div>
      )}
      {menu && createPortal(
        <div className="v2-add-menu" role="dialog" aria-label={menuTitle(menu.slot)} style={{ left: menu.x, top: menu.y }} data-testid="moment-add-menu">
          <div className="v2-add-menu-title">{menuTitle(menu.slot)}</div>
          <div className="v2-add-menu-cols">
            {ADD_GROUPS.map((group) => (
              <div key={group.title}>
                <div className="v2-add-menu-group">{t(group.title as any)}</div>
                {group.types.map((type) => (
                  <button key={type} type="button" data-testid={`moment-add-type-${type}`} onClick={() => insert(menu.slot, type)}>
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
