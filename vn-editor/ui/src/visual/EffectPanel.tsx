// The effect panel of design frame 08: kind as small pictures, Time, Pace,
// "A click can skip it" and the violet "Use for every …". Props only; the
// store wiring lives in StagePanel.

import type { KeyboardEvent } from "react";
import type { Easing } from "../gen/Easing";
import type { TransitionKind } from "../../../../vn-core/bindings/TransitionKind";
import { useI18n } from "../I18nProvider";
import { getLocale, t, type MessageKey } from "../i18n";
import { EFFECTS, PACE } from "../theme/settingsCatalog";
import { ControlRow, ScopeNote, Switch, TimeSlider } from "../v2/controls";
import { allowedKinds, effectiveEffect, useForEvery, withField, type EffectPatch, type PanelEffect, type ThemeTransition } from "./effectChoice";
import { EFFECT_MS_MAX, PACES, pacePath, secondsOf, msOfSeconds } from "./scrub";

/** The noun "Use for every …" talks about; inserts share show/hide. */
const NOUN: Record<PanelEffect, "entrance" | "exit" | "move" | "expression" | "background" | "scene" | "zones" | "hover" | "view"> = {
  entrance: "entrance",
  exit: "exit",
  move: "move",
  expression: "expression",
  background: "background",
  insertIn: "entrance",
  insertOut: "exit",
  sceneIn: "scene",
  sceneOut: "scene",
  zonesIn: "zones",
  hoverIn: "hover",
  viewChange: "view",
};

/** The faint line under the kind tiles: when it plays. */
function scopeKey(chip: PanelEffect): MessageKey {
  switch (chip) {
    case "sceneIn":
    case "sceneOut":
    case "zonesIn":
    case "hoverIn":
    case "viewChange":
      return `effect.scope.${chip}` as MessageKey;
    default:
      return "effect.scope";
  }
}

/** 24 × 16 pictures of each kind: a figure (filled) and what happens to it. */
const KIND_PICTURE: Record<TransitionKind, string> = {
  none: "M4 2v12M12 4h8v8h-8z",
  fade: "M3 4h7v8H3zM14 4h7v8h-7z",
  dissolve: "M3 4h2v2H3zM7 6h2v2H7zM4 9h2v2H4zM8 10h2v2H8zM14 4h7v8h-7z",
  slide: "M2 8h8M7 5l3 3-3 3M13 4h8v8h-8z",
  push: "M2 4h8v8H2zM12 4h8v8h-8zM21 8h2",
  wipe: "M2 3h20v10H2zM12 3v10",
  zoom: "M9 6h6v4H9zM4 3h16v10H4z",
  fade_zoom: "M9 6h6v4H9zM4 3h16v10H4zM2 14h20",
};

function radioKeys(e: KeyboardEvent<HTMLButtonElement>, count: number, index: number, pick: (next: number) => void) {
  const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!dir) return;
  e.preventDefault();
  const next = (index + dir + count) % count;
  pick(next);
  const group = e.currentTarget.parentElement;
  window.requestAnimationFrame(() => group?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus());
}

export interface EffectPanelNote {
  kind: "same" | "wrote";
  onUndo: () => void;
}

export function EffectPanel({ chip, patch, theme, onChange, onUseForEvery, note }: {
  chip: PanelEffect;
  /** The step's own transition patch (`transition`, `move_transition`, …). */
  patch: EffectPatch | null | undefined;
  /** The theme default this moment falls back to. */
  theme: ThemeTransition;
  onChange: (patch: EffectPatch) => void;
  onUseForEvery: () => void;
  /** The violet note after "Use for every …", with its Undo. */
  note?: EffectPanelNote | null;
}) {
  useI18n();
  const lang = getLocale() === "ru" ? "ru" : "en";
  const value = effectiveEffect(patch, theme);
  const kinds = allowedKinds(chip);
  const kindIndex = Math.max(0, kinds.indexOf(value.kind));
  const plan = useForEvery(patch, theme);
  const noun = NOUN[chip];
  const setKind = (kind: TransitionKind) => onChange(withField(patch, "kind", kind));
  const setPace = (easing: Easing) => onChange(withField(patch, "easing", easing));
  const pinned = value.duration_ms > EFFECT_MS_MAX;
  return (
    <section className="effect-panel" data-testid="effect-panel" data-chip={chip} aria-label={t(`effect.chip.${chip}` as MessageKey)}>
      <ScopeNote scope="here">{t(scopeKey(chip))}</ScopeNote>
      <div className="effect-kind-row">
        <span className="effect-kind-label" aria-hidden="true">{t("effect.kind")}</span>
        <span className="effect-kinds" role="radiogroup" aria-label={t("effect.kind")} data-testid="effect-kinds">
          {kinds.map((kind, index) => (
            <button key={kind} type="button" role="radio" className="effect-kind" aria-checked={value.kind === kind} tabIndex={index === kindIndex ? 0 : -1}
              title={EFFECTS[kind][lang]} data-kind={kind} onClick={() => setKind(kind)}
              onKeyDown={(e) => radioKeys(e, kinds.length, kindIndex, (next) => setKind(kinds[next]))}>
              <svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><path d={KIND_PICTURE[kind]} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
              <span>{EFFECTS[kind][lang]}</span>
            </button>
          ))}
        </span>
      </div>
      <ControlRow label={t("effect.time")}>
        <span className="effect-time" data-testid="effect-time" data-pinned={pinned ? "true" : undefined}>
          <TimeSlider label={t("effect.time")} value={secondsOf(value.duration_ms)} max={pinned ? secondsOf(value.duration_ms) : EFFECT_MS_MAX / 1000}
            onChange={(seconds) => onChange(withField(patch, "duration_ms", msOfSeconds(seconds)))} />
        </span>
      </ControlRow>
      <ControlRow label={t("effect.pace")}>
        <PacePicker value={value.easing} onChange={setPace} />
      </ControlRow>
      <ControlRow label={t("effect.skip")}>
        <Switch label={t("effect.skip")} checked={value.skippable} onChange={(on) => onChange(withField(patch, "skippable", on))} />
      </ControlRow>
      <div className="effect-every">
        <button type="button" className="v2-button effect-every-button" data-testid="effect-every"
          aria-disabled={plan.kind === "nothing" ? "true" : undefined}
          title={plan.kind === "nothing" ? t(`effect.already.${noun}` as MessageKey) : undefined}
          onClick={() => { if (plan.kind !== "nothing") onUseForEvery(); }}>
          {t(`effect.every.${noun}` as MessageKey)}
        </button>
        {plan.kind === "nothing" && !note && <small className="effect-every-hint">{t(`effect.already.${noun}` as MessageKey)}</small>}
        {plan.kind === "write" && (chip === "insertIn" || chip === "insertOut") && (
          <small className="effect-every-hint" data-testid="effect-every-shared">{t(`effect.shared.${noun}` as MessageKey)}</small>
        )}
        {note && (
          <div className="v2-scope v2-all effect-every-note" role="status" data-testid="effect-every-note">
            <span>{t(`effect.${note.kind}.${noun}` as MessageKey)}</span>
            <button type="button" className="v2-button" data-testid="effect-every-undo" onClick={note.onUndo}>{t("effect.undo")}</button>
          </div>
        )}
      </div>
    </section>
  );
}

/** The four pace curves (§13.4), named with the catalog's words. */
export function PacePicker({ value, onChange }: { value: Easing; onChange: (pace: Easing) => void }) {
  useI18n();
  const lang = getLocale() === "ru" ? "ru" : "en";
  const paceIndex = Math.max(0, PACES.indexOf(value));
  const setPace = onChange;
  const current = value;
  return (
    <span className="effect-pace v2-pace" role="radiogroup" aria-label={t("effect.pace")} data-testid="effect-pace">
          {PACES.map((pace, index) => (
            <button key={pace} type="button" role="radio" aria-label={PACE[pace][lang]} title={PACE[pace][lang]} aria-checked={current === pace}
              tabIndex={index === paceIndex ? 0 : -1} data-pace={pace} onClick={() => setPace(pace)}
              onKeyDown={(e) => radioKeys(e, PACES.length, paceIndex, (next) => setPace(PACES[next]))}>
              <svg viewBox="-1 -1 30 16" width="30" height="16" aria-hidden="true"><path d={pacePath(pace)} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
            </button>
          ))}
        </span>
  );
}
