import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { useEditor } from "../store";
import { getPath, themeForEditing, type Theme } from "../theme/defaults";
import { ControlRow, Segments, SliderNumber, Swatch } from "../v2/controls";
import {
  applyStyle,
  DEFAULT_SHAKE,
  DEFAULT_WAVE,
  setWait,
  styleIn,
  toggleFlag,
  type RichDoc,
} from "./stageRich";
import type { VisualRect } from "./types";
import { barPlace, nearestStep, SPEEDS, STRENGTH } from "./stageFormatModel";

export type FormatState = ReturnType<typeof styleIn>;
export type FormatEdit = (change: (doc: RichDoc, start: number, end: number) => RichDoc, options?: { at?: "caret" }) => void;

/** Limits of the player (`vn-core/src/rich.rs`). */
const SIZE = { min: 50, max: 200 };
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
const numberOr = (value: unknown, fallback: number) => (typeof value === "number" && value > 0 ? value : fallback);

/** Keep the selection in the field while a button is pressed. */
const keepFocus = (event: React.MouseEvent) => event.preventDefault();

/** A label on its own row and the control across the full width under it. */
function Stacked({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="stage-format-stack">
      <span className="stage-format-label">{label}</span>
      {children}
    </div>
  );
}

/** Bold, colour, size, font and movement of words: the same controls on the
 * stage's bar and in the panel. */
export function FormatControls({ state, edit, wait, words, variant, context = "line", title, hint }: {
  state: FormatState;
  edit: FormatEdit;
  /** Pause before the caret, in seconds; null hides the control. */
  wait: number | null;
  /** Words are selected: without them only the pause (at the caret) works. */
  words: boolean;
  variant: "bar" | "panel";
  /** Answers appear at once: no typing speed or pause. */
  context?: "line" | "answer";
  /** Overrides the panel heading (selected words or the whole line). */
  title?: string;
  /** Overrides the panel hint; null hides it. */
  hint?: string | null;
}) {
  const [more, setMore] = useState(false);
  const motion = motionOf(state);
  const off = !words;
  const flags = (
    <span className="stage-format-flags" role="group" aria-label={t("stage.format.bar")}>
      {FLAGS.map((flag) => (
        <button
          key={flag.key}
          type="button"
          className={`stage-format-flag is-${flag.key}`}
          aria-label={t(flag.label)}
          title={t(flag.label)}
          disabled={off}
          aria-pressed={state[flag.key] === true ? true : state[flag.key] === "mixed" ? "mixed" : false}
          onMouseDown={keepFocus}
          onClick={() => edit((doc, start, end) => toggleFlag(doc, start, end, flag.key))}
        >
          {flag.glyph}
        </button>
      ))}
    </span>
  );
  const ownColor = typeof state.color === "string" && /^#[0-9a-f]{6}$/i.test(state.color) ? state.color : null;
  // Without a colour of their own the letters have the look's.
  const usualColor = useEditor((editor) => getPath(themeForEditing((editor.snapshot?.theme as Theme | null) ?? null), context === "answer" ? "choices.button.text.color" : "dialogue.text.color") as string | undefined);
  const color = (
    <Swatch
      value={ownColor ?? usualColor ?? "#ffffff"}
      usual={ownColor ? undefined : state.color === "mixed" ? "—" : t("stage.format.colorUsual")}
      label={t("stage.format.color")}
      disabled={off}
      hideValue={variant === "bar"}
      onChange={(value) => edit((doc, start, end) => applyStyle(doc, start, end, { color: value }))}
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
      disabled={off}
      onChange={(value) => edit((doc, start, end) => applyStyle(doc, start, end, { size: value }))}
    />
  );
  const font = (
    <select
      className="v2-field stage-format-font"
      aria-label={t("stage.format.font")}
      disabled={off}
      value={typeof state.font === "string" ? state.font : ""}
      onChange={(event) => edit((doc, start, end) => applyStyle(doc, start, end, { font: event.target.value || null }))}
    >
      {FONTS.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
    </select>
  );
  const strength = motion === "still" ? null : STRENGTH[motion];
  const motionControls = (
    <>
      <Stacked label={t("stage.format.motion")}>
        <Segments<Motion>
          label={t("stage.format.motion")}
          value={motion}
          disabled={off}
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
      </Stacked>
      {strength && motion !== "still" && (
        <Stacked label={t("stage.format.strength")}>
          <Segments
            label={t("stage.format.strength")}
            value={nearestStep(strength, numberOr(state[motion], strength[1].value))}
            disabled={off}
            options={strength.map((step) => ({ value: step.name, label: t(step.label) }))}
            onChange={(name) => edit((doc, start, end) => applyStyle(doc, start, end, { [motion]: strength.find((step) => step.name === name)!.value }))}
          />
        </Stacked>
      )}
      {context === "line" && (
        <>
          <Stacked label={t("stage.format.speed")}>
            <Segments
              label={t("stage.format.speed")}
              value={nearestStep(SPEEDS, numberOr(state.speed, 1))}
              disabled={off}
              options={SPEEDS.map((step) => ({ value: step.name, label: t(step.label) }))}
              onChange={(name) => {
                const value = SPEEDS.find((step) => step.name === name)!.value;
                edit((doc, start, end) => applyStyle(doc, start, end, { speed: value === 1 ? null : value }));
              }}
            />
          </Stacked>
          {wait !== null && (
            <Stacked label={t("stage.format.pause")}>
              <SliderNumber
                label={t("stage.format.pause")}
                value={wait}
                {...WAIT}
                step={0.1}
                unit={t("stage.unit.seconds")}
                onChange={(value) => edit((doc, start) => setWait(doc, start, value), { at: "caret" })}
              />
            </Stacked>
          )}
        </>
      )}
    </>
  );

  if (variant === "panel") {
    const hintText = hint === null ? null : hint ?? (off ? t("stage.format.noWords") : t("stage.format.hint"));
    return (
      <div className="stage-format panel" data-testid="stage-format-panel">
        <h4 className="stage-format-title">{title ?? (wait === null ? t("stage.format.wholeLine") : t("stage.format.selected"))}</h4>
        {flags}
        <ControlRow label={t("stage.format.color")}>{color}</ControlRow>
        <ControlRow label={t("stage.format.size")}>{size}</ControlRow>
        <ControlRow label={t("stage.format.font")}>{font}</ControlRow>
        {motionControls}
        {hintText !== null && <p className="stage-format-hint">{hintText}</p>}
      </div>
    );
  }
  return (
    <div className="stage-format bar" role="toolbar" aria-label={t("stage.format.bar")} data-testid="stage-format-bar" onMouseDown={(event) => { if ((event.target as HTMLElement).closest("button")) event.preventDefault(); }}>
      {flags}
      {color}
      <Compact label={t("stage.format.size")}>
        <button type="button" aria-label={`${t("stage.format.size")} −`} disabled={off} onMouseDown={keepFocus} onClick={() => edit((doc, start, end) => applyStyle(doc, start, end, { size: Math.max(SIZE.min, numberOr(state.size, 100) - 10) }))}>A−</button>
        <output aria-label={t("stage.format.size")}>{state.size === "mixed" ? "—" : `${Math.round(numberOr(state.size, 100))}%`}</output>
        <button type="button" aria-label={`${t("stage.format.size")} +`} disabled={off} onMouseDown={keepFocus} onClick={() => edit((doc, start, end) => applyStyle(doc, start, end, { size: Math.min(SIZE.max, numberOr(state.size, 100) + 10) }))}>A+</button>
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

/** The formatting bar over a selected word on the stage: shared by line and
 * answer typing. It sits above the selection and never leaves the stage. */
export function StageFormatBar({
  state,
  edit,
  wait,
  words,
  context = "line",
  x,
  top,
  bottom,
  others,
  stage,
}: {
  state: FormatState;
  edit: FormatEdit;
  wait: number | null;
  words: boolean;
  context?: "line" | "answer";
  /** Middle of the selection, as a share of the stage width. */
  x: number;
  /** Top and bottom of the thing being edited, shares of the stage height. */
  top: number;
  bottom: number;
  /** The other answers of the choice, shares of the stage: not to be covered. */
  others?: VisualRect[];
  stage: { width: number; height: number };
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    const node = bar.current;
    if (!node) return;
    const place = () => {
      const spot = barPlace({
        stage,
        bar: { width: node.offsetWidth, height: node.offsetHeight },
        x,
        top,
        bottom,
        others: others?.map((rect) => ({ left: rect.x * stage.width, top: rect.y * stage.height, width: rect.w * stage.width, height: rect.h * stage.height })),
      });
      node.style.left = `${spot.left}px`;
      node.style.top = `${spot.top}px`;
      node.style.visibility = "visible";
      setBelow(spot.below);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.width, stage.height, x, top, bottom, JSON.stringify(others)]);
  return (
    <div ref={bar} className={`stage-format-place${below ? " below" : ""}`} style={{ visibility: "hidden" }}>
      <FormatControls state={state} edit={edit} wait={wait} words={words} variant="bar" context={context} />
    </div>
  );
}
