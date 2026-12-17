import { useState, type ReactNode } from "react";
import { t } from "../i18n";
import { ControlRow, Segments, SliderNumber } from "../v2/controls";
import {
  applyStyle,
  DEFAULT_SHAKE,
  DEFAULT_WAVE,
  setWait,
  styleIn,
  toggleFlag,
  type RichDoc,
} from "./stageRich";

export type FormatState = ReturnType<typeof styleIn>;
export type FormatEdit = (change: (doc: RichDoc, start: number, end: number) => RichDoc, options?: { at?: "caret" }) => void;

/** Limits of the player (`vn-core/src/rich.rs`). */
const SIZE = { min: 50, max: 200 };
const SHAKE = { min: 1, max: 25 };
const WAVE = { min: 1, max: 50 };
const SPEED = { min: 0.25, max: 4 };
const WAIT = { min: 0, max: 10 };

const FLAGS = [
  { key: "b", label: "stage.format.bold", glyph: "B" },
  { key: "i", label: "stage.format.italic", glyph: "I" },
  { key: "u", label: "stage.format.underline", glyph: "U" },
  { key: "s", label: "stage.format.strike", glyph: "S" },
] as const;

const FONTS = [
  { value: "", label: "stage.format.font.dialogue" },
  { value: "name", label: "stage.format.font.name" },
  { value: "ui", label: "stage.format.font.ui" },
] as const;

type Motion = "still" | "shake" | "wave";
const motionOf = (state: FormatState): Motion => (state.shake && state.shake !== "mixed" ? "shake" : state.wave && state.wave !== "mixed" ? "wave" : "still");
const numberOr = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);

/** Keep the selection in the field while a button is pressed. */
const keepFocus = (event: React.MouseEvent) => event.preventDefault();

/** Bold, colour, size, font and movement of words: the same controls on the
 * stage's bar and in the panel. */
export function FormatControls({ state, edit, wait, variant }: {
  state: FormatState;
  edit: FormatEdit;
  /** Pause before the caret, in seconds; null hides the control. */
  wait: number | null;
  variant: "bar" | "panel";
}) {
  const [more, setMore] = useState(false);
  const motion = motionOf(state);
  const flags = (
    <span className="stage-format-flags" role="group" aria-label={t("stage.format.bar")}>
      {FLAGS.map((flag) => (
        <button
          key={flag.key}
          type="button"
          className={`stage-format-flag is-${flag.key}`}
          aria-label={t(flag.label)}
          title={t(flag.label)}
          aria-pressed={state[flag.key] === true ? true : state[flag.key] === "mixed" ? "mixed" : false}
          onMouseDown={keepFocus}
          onClick={() => edit((doc, start, end) => toggleFlag(doc, start, end, flag.key))}
        >
          {flag.glyph}
        </button>
      ))}
    </span>
  );
  const color = (
    <input
      type="color"
      className="stage-format-color"
      aria-label={t("stage.format.color")}
      title={t("stage.format.color")}
      value={typeof state.color === "string" && /^#[0-9a-f]{6}$/i.test(state.color) ? state.color : "#ffffff"}
      onChange={(event) => edit((doc, start, end) => applyStyle(doc, start, end, { color: event.target.value }))}
    />
  );
  const size = (
    <SliderNumber
      label={t("stage.format.size")}
      value={numberOr(state.size, 100)}
      min={SIZE.min}
      max={SIZE.max}
      step={5}
      mark={100}
      unit="%"
      onChange={(value) => edit((doc, start, end) => applyStyle(doc, start, end, { size: value }))}
    />
  );
  const font = (
    <select
      className="v2-field stage-format-font"
      aria-label={t("stage.format.font")}
      value={typeof state.font === "string" ? state.font : ""}
      onChange={(event) => edit((doc, start, end) => applyStyle(doc, start, end, { font: event.target.value || null }))}
    >
      {FONTS.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
    </select>
  );
  const motionControls = (
    <>
      <ControlRow label={t("stage.format.motion")}>
        <Segments<Motion>
          label={t("stage.format.motion")}
          value={motion}
          options={[
            { value: "still", label: t("stage.format.still") },
            { value: "shake", label: t("stage.format.shake") },
            { value: "wave", label: t("stage.format.wave") },
          ]}
          onChange={(value) =>
            edit((doc, start, end) =>
              applyStyle(doc, start, end, value === "still" ? { shake: null, wave: null } : value === "shake" ? { shake: DEFAULT_SHAKE } : { wave: DEFAULT_WAVE }),
            )
          }
        />
      </ControlRow>
      {motion !== "still" && (
        <ControlRow label={t("stage.format.strength")}>
          <SliderNumber
            label={t("stage.format.strength")}
            value={numberOr(state[motion], motion === "shake" ? DEFAULT_SHAKE : DEFAULT_WAVE)}
            {...(motion === "shake" ? SHAKE : WAVE)}
            unit="px"
            onChange={(value) => edit((doc, start, end) => applyStyle(doc, start, end, { [motion]: value }))}
          />
        </ControlRow>
      )}
      <ControlRow label={t("stage.format.speed")}>
        <SliderNumber
          label={t("stage.format.speed")}
          value={numberOr(state.speed, 1)}
          {...SPEED}
          step={0.25}
          mark={1}
          unit={t("stage.unit.times")}
          onChange={(value) => edit((doc, start, end) => applyStyle(doc, start, end, { speed: value === 1 ? null : value }))}
        />
      </ControlRow>
      {wait !== null && (
        <ControlRow label={t("stage.format.pause")}>
          <SliderNumber
            label={t("stage.format.pause")}
            value={wait}
            {...WAIT}
            step={0.1}
            unit={t("stage.unit.seconds")}
            onChange={(value) => edit((doc, start) => setWait(doc, start, value), { at: "caret" })}
          />
        </ControlRow>
      )}
    </>
  );

  if (variant === "panel") {
    return (
      <div className="stage-format panel" data-testid="stage-format-panel">
        <ControlRow label={t("stage.format.bar")}>{flags}</ControlRow>
        <ControlRow label={t("stage.format.color")}>{color}</ControlRow>
        <ControlRow label={t("stage.format.size")}>{size}</ControlRow>
        <ControlRow label={t("stage.format.font")}>{font}</ControlRow>
        {motionControls}
        <p className="stage-format-hint">{t("stage.format.hint")}</p>
      </div>
    );
  }
  return (
    <div className="stage-format bar" role="toolbar" aria-label={t("stage.format.bar")} data-testid="stage-format-bar" onMouseDown={(event) => { if ((event.target as HTMLElement).tagName === "BUTTON") event.preventDefault(); }}>
      {flags}
      {color}
      <Compact label={t("stage.format.size")}>
        <button type="button" aria-label={`${t("stage.format.size")} −`} onMouseDown={keepFocus} onClick={() => edit((doc, start, end) => applyStyle(doc, start, end, { size: Math.max(SIZE.min, numberOr(state.size, 100) - 10) }))}>A−</button>
        <output aria-label={t("stage.format.size")}>{state.size === "mixed" ? "—" : `${Math.round(numberOr(state.size, 100))}%`}</output>
        <button type="button" aria-label={`${t("stage.format.size")} +`} onMouseDown={keepFocus} onClick={() => edit((doc, start, end) => applyStyle(doc, start, end, { size: Math.min(SIZE.max, numberOr(state.size, 100) + 10) }))}>A+</button>
      </Compact>
      {font}
      <button type="button" className="stage-format-more" aria-expanded={more} onMouseDown={keepFocus} onClick={() => setMore(!more)}>
        {t("stage.format.more")}
      </button>
      {more && <div className="stage-format-pop" data-testid="stage-format-more">{motionControls}</div>}
    </div>
  );
}

function Compact({ label, children }: { label: string; children: ReactNode }) {
  return <span className="stage-format-compact" role="group" aria-label={label}>{children}</span>;
}
