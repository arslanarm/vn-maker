import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { getLocale } from "../i18n";
import { useCommitOnSave } from "../commitOnSave";
import "./tokens.css";

export type Hint = { title: string; text: string; range?: string };
export type Scope = "here" | "all";

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** A typed number: a decimal comma or dot in either language («0,6», "0.6"). */
export function parseDecimal(raw: string, fallback: number): number {
  const text = raw.trim().replace(/\s/g, "");
  if (text === "" || (text.match(/[.,]/g) ?? []).length > 1) return fallback;
  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}
/** A number as the language writes it: «0,6» in Russian, "0.6" in English. */
export function decimalText(value: number, ru: boolean): string {
  return new Intl.NumberFormat(ru ? "ru" : "en", { maximumFractionDigits: 6, useGrouping: false }).format(value);
}
const parsed = parseDecimal;
export function v2Text() {
  const ru = getLocale() === "ru";
  return {
    ru,
    help: ru ? "Наведите на настройку, чтобы увидеть подсказку." : "Hover or focus a control for help.",
    choose: ru ? "Выбрать изображение" : "Choose image",
    reset: ru ? "Сбросить" : "Reset",
    decrease: ru ? "уменьшить" : "decrease",
    increase: ru ? "увеличить" : "increase",
    unitS: ru ? "с" : "s",
    percent: "%",
    value: ru ? "значение" : "value",
    sides: ru ? { top: "сверху", left: "слева", right: "справа", bottom: "снизу" } as Record<string, string> : {} as Record<string, string>,
    anchor: ru
      ? { "top-left": "сверху слева", top: "сверху", "top-right": "сверху справа", left: "слева", center: "по центру", right: "справа", "bottom-left": "снизу слева", bottom: "снизу", "bottom-right": "снизу справа" } as Record<string, string>
      : {} as Record<string, string>,
    pace: ru
      ? { even: "Равномерно", smooth: "Плавно", "slow-end": "Медленный конец", "slow-start": "Медленное начало" } as Record<string, string>
      : {} as Record<string, string>,
  };
}

let pointerHint: Hint | null = null;
let focusHint: { id: string; hint: Hint } | null = null;
const hintListeners = new Set<() => void>();
const emitHint = () => hintListeners.forEach((l) => l());
const setPointerHint = (hint: Hint | null) => { pointerHint = hint; emitHint(); };
const setFocusHint = (id: string, hint: Hint | null) => { focusHint = hint ? { id, hint } : focusHint?.id === id ? null : focusHint; emitHint(); };
const clearFocusHint = (id: string) => { if (focusHint?.id === id) { focusHint = null; emitHint(); } };

export function ResetIcon() {
  return <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" style={{ width: 13, height: 13, display: "block", flex: "none" }}><path d="M3 8a5 5 0 1 0 1.7-3.8M3 2v3h3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function ControlRow({ label, small, changed = false, scope, onReset, resetLabel, children, hint, onHint, twoLine, lit = false }: {
  label: ReactNode; small?: ReactNode; changed?: boolean; scope?: Scope; onReset?: () => void; resetLabel?: string;
  children: ReactNode; hint?: Hint; onHint?: (hint: Hint | null) => void; twoLine?: boolean;
  /** Pointed out from the stage, with no focus in it. */
  lit?: boolean;
}) {
  const id = useId();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const active = hover || focus || lit;
  const text = v2Text();
  const hotScope = scope ?? "here";
  const notify = (h: Hint | null) => { if (onHint) onHint(h); };
  // A row that goes away under the pointer or with the focus in it takes its
  // hint along: the next panel is about something else.
  const own = useRef<Hint | null>(null);
  useEffect(() => () => {
    clearFocusHint(id);
    if (own.current && pointerHint === own.current) setPointerHint(null);
  }, [id]);
  return (
    <div
      className={`v2-row${twoLine || small ? " v2-two" : ""}${active ? ` v2-hot v2-${hotScope}` : ""}${lit ? " v2-lit" : ""}`}
      onPointerEnter={() => { setHover(true); if (hint) { own.current = hint; setPointerHint(hint); notify(hint); } }}
      onPointerLeave={() => { setHover(false); setPointerHint(null); }}
      onFocusCapture={() => { setFocus(true); if (hint) { setFocusHint(id, hint); notify(hint); } }}
      onBlurCapture={(e) => { if (e.currentTarget.contains(e.relatedTarget as Node)) return; setFocus(false); clearFocusHint(id); }}
    >
      <span className="v2-row-label">
        <span>{changed && scope && <i className={`v2-dot v2-${scope}`} aria-hidden="true" />}{label}</span>
        {small && <small>{small}</small>}
      </span>
      {children}
      {onReset && <button type="button" className="v2-reset" aria-label={resetLabel ?? text.reset} title={resetLabel ?? text.reset} hidden={!changed} onClick={onReset}><ResetIcon /></button>}
    </div>
  );
}

export function HintLine(_props: { hint?: Hint | null } = {}) {
  const hint = useSyncExternalStore(
    (cb) => { hintListeners.add(cb); return () => hintListeners.delete(cb); },
    () => pointerHint ?? focusHint?.hint ?? null,
    () => null,
  );
  const text = v2Text();
  return (
    <div className="v2-hint-line" aria-live="polite">
      {hint ? <><div><b>{hint.title}</b>{hint.range && <em>{hint.range}</em>}</div><p>{hint.text}</p></> : <p>{text.help}</p>}
    </div>
  );
}

export function ScopeNote({ scope, children }: { scope: Scope; children: ReactNode }) {
  return <div className={`v2-scope v2-${scope}`} role="note">{children}</div>;
}

export function NumberField({ value, min, max, step = 1, onChange, label, className = "v2-field v2-number", disabled, decimal }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; className?: string; disabled?: boolean;
  /** Shown and typed with the language's decimal mark («0,6» / "0.6"). */
  decimal?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const commit = (raw: string) => { onChange(clamp(parsed(raw, value), min, max)); setDraft(null); };
  useCommitOnSave(() => { if (draft !== null) commit(draft); });
  return (
    <input
      className={className}
      type={decimal ? "text" : "number"}
      inputMode={decimal ? "decimal" : undefined}
      aria-label={label}
      min={decimal ? undefined : min}
      max={decimal ? undefined : max}
      step={decimal ? undefined : step}
      disabled={disabled}
      value={draft ?? (decimal ? decimalText(value, v2Text().ru) : String(value))}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={() => { cancelled.current = false; }}
      onBlur={() => { if (cancelled.current) { cancelled.current = false; setDraft(null); return; } if (draft !== null) commit(draft); }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); cancelled.current = true; setDraft(null); e.currentTarget.blur(); return; }
        if (e.key === "Enter") { e.preventDefault(); commit(draft ?? String(value)); e.currentTarget.blur(); }
        if ((e.key === "ArrowUp" || e.key === "ArrowDown") && draft === null) {
          e.preventDefault();
          onChange(clamp(value + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1), min, max));
        }
      }}
    />
  );
}

export function SliderNumber({ value, min, max, step = 1, onChange, label, unit, mark, disabled, decimal }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; unit?: string; mark?: number; disabled?: boolean; decimal?: boolean;
}) {
  const commit = (raw: string) => { onChange(clamp(parsed(raw, value), min, max)); };
  return (
    <span className="v2-slider-row">
      <span className="v2-slider-wrap">
        <input className="v2-slider" type="range" aria-label={label} min={min} max={max} step={step} value={clamp(value, min, max)} disabled={disabled} onChange={(e) => commit(e.target.value)} />
        {mark !== undefined && <i className="v2-slider-mark" style={{ left: `${((clamp(mark, min, max) - min) / (max - min || 1)) * 100}%` }} />}
      </span>
      <span className="v2-field-unit"><NumberField label={`${label} ${v2Text().value}`} value={value} min={min} max={max} step={step} onChange={onChange} disabled={disabled} decimal={decimal} />{unit && <em>{unit}</em>}</span>
    </span>
  );
}

export function DraggableNumber({ value, min, max, step = 1, onChange, label, unit }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; unit?: string;
}) {
  const start = useRef<{ x: number; value: number } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const set = (n: number) => onChange(clamp(Math.round(n / step) * step, min, max));
  const commit = (raw: string) => { set(parsed(raw, value)); setDraft(null); };
  useCommitOnSave(() => { if (draft !== null) commit(draft); });
  return (
    <span className="v2-field-unit">
      <input className="v2-field v2-number" type="number" aria-label={label} min={min} max={max} step={step} value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => { cancelled.current = false; }}
        onBlur={() => { if (cancelled.current) { cancelled.current = false; setDraft(null); return; } if (draft !== null) commit(draft); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); cancelled.current = true; setDraft(null); e.currentTarget.blur(); return; }
          if (e.key === "Enter") { e.preventDefault(); commit(draft ?? String(value)); e.currentTarget.blur(); }
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && draft === null) { e.preventDefault(); set(value + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1)); }
        }}
        onPointerDown={(e) => { if (e.button !== 0) return; start.current = { x: e.clientX, value }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
        onPointerMove={(e) => { if (!start.current) return; set(start.current.value + (e.clientX - start.current.x) * step); }}
        onPointerUp={() => { start.current = null; }} onPointerCancel={() => { start.current = null; }} />
      {unit && <em>{unit}</em>}
    </span>
  );
}

export function Stepper({ value, min, max, step = 1, onChange, label, unit }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; unit?: string;
}) {
  const text = v2Text();
  const set = (n: number) => onChange(clamp(n, min, max));
  return (
    <span className="v2-field-unit">
      <button type="button" className="v2-button v2-icon" aria-label={`${label} ${text.decrease}`} disabled={value <= min} onClick={() => set(value - step)}>−</button>
      <span className="v2-field v2-number" aria-label={label} style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end" }}>{value}</span>
      <button type="button" className="v2-button v2-icon" aria-label={`${label} ${text.increase}`} disabled={value >= max} onClick={() => set(value + step)}>+</button>
      {unit && <em>{unit}</em>}
    </span>
  );
}

/** A colour typed as a code: `#rrggbb`, `#rgb`, with or without "#"; null for
 * anything else. */
export function typedColour(raw: string): string | null {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw.trim())?.[1]?.toLowerCase();
  if (!digits) return null;
  return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits}`;
}

/** The colour's code as text. It is written when the field is left (or saved);
 * a code that is no colour is not, and the one before comes back. `usual`:
 * what stands there while no colour of its own is set. */
export function HexField({ value, usual, label, disabled, onChange }: { value: string; usual?: string; label: string; disabled?: boolean; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const write = () => {
    if (draft === null) return;
    const colour = typedColour(draft);
    setDraft(null);
    if (colour && (usual !== undefined || colour !== value.toLowerCase())) onChange(colour);
  };
  const latest = useRef(write);
  latest.current = write;
  useCommitOnSave(write);
  return (
    <input
      className="v2-hex"
      type="text"
      spellCheck={false}
      autoComplete="off"
      aria-label={`${label} ${v2Text().value}`}
      disabled={disabled}
      value={draft ?? usual ?? value.toUpperCase()}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => latest.current()}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); write(); }
        if (event.key === "Escape" && draft !== null) { event.preventDefault(); event.stopPropagation(); setDraft(null); }
      }}
    />
  );
}

/** `usual`: no colour of its own is set; the word for that, beside `value`,
 * the colour drawn meanwhile. */
export function Swatch({ value, onChange, label, palette, disabled, hideValue = false, usual }: { value: string; onChange: (v: string) => void; label: string; palette?: string[]; disabled?: boolean; hideValue?: boolean; usual?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className={hideValue ? "v2-swatch-control" : undefined}>
      <span className="v2-field-unit">
        <button type="button" className={hideValue ? "v2-swatch v2-swatch-compact" : "v2-swatch"} aria-label={label} disabled={disabled} onClick={() => input.current?.click()}>
          <i style={{ background: value }} />
        </button>
        {!hideValue && <HexField value={value} usual={usual} label={label} disabled={disabled} onChange={onChange} />}
        <input ref={input} type="color" aria-hidden="true" tabIndex={-1} value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={(e) => onChange(e.target.value)} />
      </span>
      {palette && <span className="v2-palette">{palette.map((c) => <button key={c} type="button" aria-label={`${label} ${c}`} style={{ background: c }} onClick={() => onChange(c)} />)}</span>}
    </span>
  );
}

export function Segments<T extends string>({ value, options, onChange, label, disabled }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; disabled?: boolean }) {
  const move = (e: React.KeyboardEvent<HTMLButtonElement>, dir: number) => {
    const i = options.findIndex((x) => x.value === value);
    const next = (i + dir + options.length) % options.length;
    e.preventDefault();
    onChange(options[next].value);
    const group = e.currentTarget.parentElement;
    window.requestAnimationFrame(() => group?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus());
  };
  return (
    <span className="v2-segments" role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" role="radio" className="v2-segment" aria-checked={value === o.value} tabIndex={value === o.value ? 0 : -1} disabled={disabled} onClick={() => onChange(o.value)}
        onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowDown") move(e, 1); if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(e, -1); }}>{o.label}</button>)}
    </span>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" className="v2-switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)} />;
}

const ANCHORS = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"] as const;
export type Anchor = typeof ANCHORS[number];

export function NinePointPad({ value, onChange, label }: { value: Anchor; onChange: (v: Anchor) => void; label: string }) {
  const text = v2Text();
  return (
    <span className="v2-pad" role="group" aria-label={label}>
      {ANCHORS.map((a) => <button key={a} type="button" aria-label={`${label} ${text.ru ? text.anchor[a] : a}`} aria-pressed={value === a} onClick={() => onChange(a)} />)}
    </span>
  );
}

export type Point = { x: number; y: number };
/** `rangeX`/`rangeY`: what the numbers accept. The little stage is 0–100. */
export function FreePlacePad({ value, onChange, label, rangeX = [0, 100], rangeY = [0, 100] }: { value: Point; onChange: (v: Point) => void; label: string; rangeX?: [number, number]; rangeY?: [number, number] }) {
  const ref = useRef<HTMLSpanElement>(null);
  const set = (x: number, y: number) => onChange({ x: Math.round(clamp(x, ...rangeX) * 10) / 10, y: Math.round(clamp(y, ...rangeY) * 10) / 10 });
  const fromEvent = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); set(clamp(((e.clientX - r.left) / r.width) * 100, 0, 100), clamp(((e.clientY - r.top) / r.height) * 100, 0, 100)); };
  const text = v2Text();
  return (
    <span className="v2-freeplace">
      <span ref={ref} className="v2-free-stage" role="presentation" aria-label={label} style={{ "--v2-x": `${clamp(value.x, 0, 100)}%`, "--v2-y": `${clamp(value.y, 0, 100)}%` } as CSSProperties}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); fromEvent(e); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) fromEvent(e); }}>
        <b style={{ left: `${clamp(value.x, 0, 100)}%`, top: `${clamp(value.y, 0, 100)}%` }} />
      </span>
      <span className="v2-free-fields">
        <label><i aria-hidden="true">↔</i><NumberField label={`${label} X`} value={value.x} min={rangeX[0]} max={rangeX[1]} step={0.1} onChange={(x) => set(x, value.y)} /><em>{text.percent}</em></label>
        <label><i aria-hidden="true">↕</i><NumberField label={`${label} Y`} value={value.y} min={rangeY[0]} max={rangeY[1]} step={0.1} onChange={(y) => set(value.x, y)} /><em>{text.percent}</em></label>
      </span>
    </span>
  );
}

export type Insets = { top: number; right: number; bottom: number; left: number };
export function InsetSides({ value, onChange, label }: { value: Insets; onChange: (v: Insets) => void; label: string }) {
  const text = v2Text();
  const side = (key: keyof Insets, name: string, cls: string) => (
    <NumberField key={key} className={`v2-field v2-inset-${cls}`} label={`${label} ${text.ru ? text.sides[name] : name}`} value={value[key]} min={0} max={9999} onChange={(n) => onChange({ ...value, [key]: Math.max(0, n) })} />
  );
  return (
    <span className="v2-inset">
      {side("top", "top", "t")}{side("left", "left", "l")}<i>Aa</i>{side("right", "right", "r")}{side("bottom", "bottom", "b")}
    </span>
  );
}

export function AssetThumb({ label, name, thumbnail, onOpen, onDrop }: { label: string; name?: string; thumbnail?: string; onOpen: () => void; onDrop?: (dataTransfer: DataTransfer) => void }) {
  const [over, setOver] = useState(false);
  const text = v2Text();
  return (
    <button type="button" className={`v2-thumb${over ? " v2-drop" : ""}`} aria-label={`${label}: ${name ?? text.choose}`} onClick={onOpen}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onDrop?.(e.dataTransfer); }}>
      <span className="v2-thumb-pic">{thumbnail ? <img src={thumbnail} alt="" /> : "▧"}</span>
      <span>{name ?? text.choose}</span>
    </button>
  );
}

export function TimeSlider({ value, max, onChange, label }: { value: number; max: number; onChange: (v: number) => void; label: string }) {
  return <SliderNumber label={label} value={value} min={0} max={max} step={0.05} unit={v2Text().unitS} onChange={onChange} decimal />;
}

export type Pace = "even" | "smooth" | "slow-end" | "slow-start";
const PACES: { value: Pace; label: string; d: string }[] = [
  { value: "even", label: "Even", d: "M2 12L22 2" },
  { value: "smooth", label: "Smooth", d: "M2 12C8 12 10 2 22 2" },
  { value: "slow-end", label: "Slow end", d: "M2 12C7 4 11 2 22 2" },
  { value: "slow-start", label: "Slow start", d: "M2 12C13 12 17 10 22 2" },
];
export function PaceCurves({ value, onChange, label }: { value: Pace; onChange: (v: Pace) => void; label: string }) {
  const text = v2Text();
  const move = (e: React.KeyboardEvent<HTMLButtonElement>, dir: number) => {
    const i = PACES.findIndex((x) => x.value === value);
    const next = (i + dir + PACES.length) % PACES.length;
    e.preventDefault();
    onChange(PACES[next].value);
    const group = e.currentTarget.parentElement;
    window.requestAnimationFrame(() => group?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus());
  };
  return (
    <span className="v2-pace" role="radiogroup" aria-label={label}>
      {PACES.map((p) => <button key={p.value} type="button" role="radio" aria-label={`${label} ${text.ru ? text.pace[p.value] : p.label}`} aria-checked={value === p.value} tabIndex={value === p.value ? 0 : -1} onClick={() => onChange(p.value)}
        onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowDown") move(e, 1); if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(e, -1); }}><svg viewBox="0 0 24 14" width="24" height="14" aria-hidden="true"><path d={p.d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></button>)}
    </span>
  );
}
