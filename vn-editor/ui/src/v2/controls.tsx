import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import "./tokens.css";

export type Hint = { title: string; text: string; range?: string };
export type Scope = "here" | "all";

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const parsed = (raw: string, fallback: number) => { const n = Number(raw); return Number.isFinite(n) ? n : fallback; };

export function ResetIcon() {
  return <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.7-3.8M3 2v3h3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function ControlRow({ label, small, changed = false, scope, onReset, resetLabel = "Reset", children, hint, onHint, twoLine }: {
  label: ReactNode; small?: ReactNode; changed?: boolean; scope?: Scope; onReset?: () => void; resetLabel?: string;
  children: ReactNode; hint?: Hint; onHint?: (hint: Hint | null) => void; twoLine?: boolean;
}) {
  const hot = changed && scope;
  return (
    <div className={`v2-row${twoLine || small ? " v2-two" : ""}${hot ? ` v2-hot v2-${scope}` : ""}`}
      onPointerEnter={() => hint && onHint?.(hint)} onPointerLeave={() => onHint?.(null)}
      onFocus={() => hint && onHint?.(hint)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) onHint?.(null); dataHintClear(onHint); }}>
      <span className="v2-row-label">
        <span>{changed && scope && <i className={`v2-dot v2-${scope}`} aria-hidden="true" />}{label}</span>
        {small && <small>{small}</small>}
      </span>
      {children}
      {onReset && <button type="button" className="v2-reset" aria-label={resetLabel} title={resetLabel} hidden={!changed} onClick={onReset}><ResetIcon /></button>}
    </div>
  );
}

let hintClearTimer: ReturnType<typeof setTimeout> | undefined;
function dataHintClear(onHint?: (hint: Hint | null) => void) {
  if (!onHint) return;
  clearTimeout(hintClearTimer);
  hintClearTimer = setTimeout(() => onHint(null), 0);
}

export function HintLine({ hint }: { hint: Hint | null }) {
  return (
    <div className="v2-hint-line" aria-live="polite">
      {hint ? <><div><b>{hint.title}</b>{hint.range && <em>{hint.range}</em>}</div><p>{hint.text}</p></> : <p>Hover or focus a control for help.</p>}
    </div>
  );
}

export function ScopeNote({ scope, children }: { scope: Scope; children: ReactNode }) {
  return <div className={`v2-scope v2-${scope}`} role="note">{children}</div>;
}

export function SliderNumber({ value, min, max, step = 1, onChange, label, unit, mark, disabled }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; unit?: string; mark?: number; disabled?: boolean;
}) {
  const commit = (raw: string) => { const n = parsed(raw, value); onChange(clamp(n, min, max)); };
  return (
    <span className="v2-slider-row">
      <span className="v2-slider-wrap">
        <input className="v2-slider" type="range" aria-label={label} min={min} max={max} step={step} value={clamp(value, min, max)} disabled={disabled} onChange={(e) => commit(e.target.value)} />
        {mark !== undefined && <i className="v2-slider-mark" style={{ left: `${((clamp(mark, min, max) - min) / (max - min || 1)) * 100}%` }} />}
      </span>
      <span className="v2-field-unit"><input className="v2-field v2-number" type="number" aria-label={`${label} value`} min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => commit(e.target.value)} />{unit && <em>{unit}</em>}</span>
    </span>
  );
}

export function DraggableNumber({ value, min, max, step = 1, onChange, label, unit }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; unit?: string;
}) {
  const start = useRef<{ x: number; value: number } | null>(null);
  const set = (n: number) => onChange(clamp(Math.round(n / step) * step, min, max));
  return (
    <span className="v2-field-unit">
      <input className="v2-field v2-number" type="number" aria-label={label} min={min} max={max} step={step} value={value}
        onChange={(e) => set(parsed(e.target.value, value))}
        onKeyDown={(e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); set(value + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1)); } }}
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
  const set = (n: number) => onChange(clamp(n, min, max));
  return (
    <span className="v2-field-unit">
      <button type="button" className="v2-button v2-icon" aria-label={`${label} decrease`} disabled={value <= min} onClick={() => set(value - step)}>−</button>
      <span className="v2-field v2-number" aria-label={label} style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end" }}>{value}</span>
      <button type="button" className="v2-button v2-icon" aria-label={`${label} increase`} disabled={value >= max} onClick={() => set(value + step)}>+</button>
      {unit && <em>{unit}</em>}
    </span>
  );
}

export function Swatch({ value, onChange, label, palette, disabled }: { value: string; onChange: (v: string) => void; label: string; palette?: string[]; disabled?: boolean }) {
  return (
    <span>
      <span className="v2-field-unit">
        <button type="button" className="v2-swatch" aria-label={label} disabled={disabled} onClick={() => { const input = document.getElementById("v2-swatch-input") as HTMLInputElement | null; input?.click(); }}>
          <i style={{ background: value }} /><span>{value.toUpperCase()}</span>
        </button>
        <input id="v2-swatch-input" type="color" aria-hidden="true" tabIndex={-1} value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} style={{ position: "absolute", opacity: 0, width: 0, height: 0 }} onChange={(e) => onChange(e.target.value)} />
      </span>
      {palette && <span className="v2-palette">{palette.map((c) => <button key={c} type="button" aria-label={`${label} ${c}`} style={{ background: c }} onClick={() => onChange(c)} />)}</span>}
    </span>
  );
}

export function Segments<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <span className="v2-segments" role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" role="radio" className="v2-segment" aria-checked={value === o.value} tabIndex={value === o.value ? 0 : -1} onClick={() => onChange(o.value)}
        onKeyDown={(e) => { const i = options.findIndex((x) => x.value === value); if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); onChange(options[(i + (e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length].value); } }}>{o.label}</button>)}
    </span>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" className="v2-switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)} />;
}

const ANCHORS = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"] as const;
export type Anchor = typeof ANCHORS[number];

export function NinePointPad({ value, onChange, label }: { value: Anchor; onChange: (v: Anchor) => void; label: string }) {
  return (
    <span className="v2-pad" role="group" aria-label={label}>
      {ANCHORS.map((a) => <button key={a} type="button" aria-label={`${label} ${a}`} aria-pressed={value === a} onClick={() => onChange(a)} />)}
    </span>
  );
}

export type Point = { x: number; y: number };
export function FreePlacePad({ value, onChange, label }: { value: Point; onChange: (v: Point) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (x: number, y: number) => onChange({ x: Math.round(clamp(x, 0, 100) * 10) / 10, y: Math.round(clamp(y, 0, 100) * 10) / 10 });
  const fromEvent = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); set(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100); };
  return (
    <span className="v2-freeplace">
      <span ref={ref} className="v2-free-stage" role="presentation" aria-label={label} style={{ "--v2-x": `${value.x}%`, "--v2-y": `${value.y}%` } as CSSProperties}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); fromEvent(e); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) fromEvent(e); }}>
        <b style={{ left: `${value.x}%`, top: `${value.y}%` }} />
      </span>
      <span className="v2-field-unit">
        <input className="v2-field v2-number" type="number" aria-label={`${label} X`} min={0} max={100} step={0.1} value={value.x} onChange={(e) => set(parsed(e.target.value, value.x), value.y)} />
        <em>×</em>
        <input className="v2-field v2-number" type="number" aria-label={`${label} Y`} min={0} max={100} step={0.1} value={value.y} onChange={(e) => set(value.x, parsed(e.target.value, value.y))} />
      </span>
    </span>
  );
}

export type Insets = { top: number; right: number; bottom: number; left: number };
export function InsetSides({ value, onChange, label }: { value: Insets; onChange: (v: Insets) => void; label: string }) {
  const side = (key: keyof Insets, name: string, cls: string) => (
    <input key={key} className={`v2-field v2-inset-${cls}`} type="number" aria-label={`${label} ${name}`} value={value[key]} onChange={(e) => onChange({ ...value, [key]: Math.max(0, parsed(e.target.value, value[key])) })} />
  );
  return (
    <span className="v2-inset">
      {side("top", "top", "t")}{side("left", "left", "l")}<i>inset</i>{side("right", "right", "r")}{side("bottom", "bottom", "b")}
    </span>
  );
}

export function AssetThumb({ label, name, thumbnail, onOpen, onDrop }: { label: string; name?: string; thumbnail?: string; onOpen: () => void; onDrop?: (dataTransfer: DataTransfer) => void }) {
  const [over, setOver] = useState(false);
  return (
    <button type="button" className={`v2-thumb${over ? " v2-drop" : ""}`} aria-label={`${label}: ${name ?? "empty"}`} onClick={onOpen}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onDrop?.(e.dataTransfer); }}>
      <span className="v2-thumb-pic">{thumbnail ? <img src={thumbnail} alt="" /> : "▧"}</span>
      <span>{name ?? "Choose image"}</span>
    </button>
  );
}

export function TimeSlider({ value, max, onChange, label }: { value: number; max: number; onChange: (v: number) => void; label: string }) {
  return <SliderNumber label={label} value={value} min={0} max={max} step={0.05} unit="s" onChange={onChange} />;
}

export type Pace = "even" | "smooth" | "slow-end" | "slow-start";
const PACES: { value: Pace; label: string; d: string }[] = [
  { value: "even", label: "Even", d: "M2 12L22 2" },
  { value: "smooth", label: "Smooth", d: "M2 12C8 12 10 2 22 2" },
  { value: "slow-end", label: "Slow end", d: "M2 12C13 12 17 10 22 2" },
  { value: "slow-start", label: "Slow start", d: "M2 12C7 4 11 2 22 2" },
];
export function PaceCurves({ value, onChange, label }: { value: Pace; onChange: (v: Pace) => void; label: string }) {
  return (
    <span className="v2-pace" role="radiogroup" aria-label={label}>
      {PACES.map((p) => <button key={p.value} type="button" role="radio" aria-label={`${label} ${p.label}`} aria-checked={value === p.value} onClick={() => onChange(p.value)}><svg width="24" height="14" viewBox="0 0 24 14" aria-hidden="true"><path d={p.d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></button>)}
    </span>
  );
}
