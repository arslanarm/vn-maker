import { t } from "../i18n";
import type { Issue } from "../gen/Issue";
import { ThemeIssues } from "../components/ThemeIssues";
import { AssetPicker } from "../components/AssetPicker";
import type { AssetEntry } from "../api/types";
import { addDecoration, buttonStateView, canonicalButton, clearOptionalStyle, customizeOptionalStyle, moveDecoration, removeDecoration, setButtonState, BUTTON_STATES, DECORATION_ANCHORS, type ButtonState, type DecorationValue } from "../theme/blockForms";
import { useState } from "react";
import { getPath, setPath } from "../theme/defaults";

export function DecorationList({
  path,
  items,
  assets,
  issues = [],
  onChange,
  onReset,
}: {
  path: string;
  items: DecorationValue[];
  assets: AssetEntry[];
  issues?: Issue[];
  onChange: (next: DecorationValue[]) => void;
  onReset: () => void;
}) {
  const set = (index: number, patch: Partial<DecorationValue>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };
  return (
    <div className="theme-subgroup" data-design-block="decorations" data-theme-path={path}>
      <div className="row spread">
        <strong>{t("design.decorations")}</strong>
        <div className="row">
          <button type="button" className="small" onClick={() => onChange(addDecoration(items))}>
            {t("design.addDecoration")}
          </button>
          <button type="button" className="small" onClick={onReset}>{t("common.resetSection")}</button>
        </div>
      </div>
      <ThemeIssues issues={issues} field={path} />
      {items.map((item, index) => (
        <div key={index} className="theme-subgroup" data-decoration-index={index}>
          <div className="row spread">
            <span>#{index + 1}</span>
            <div className="row">
              <button type="button" className="icon" disabled={index === 0} onClick={() => onChange(moveDecoration(items, index, -1))}>↑</button>
              <button type="button" className="icon" disabled={index === items.length - 1} onClick={() => onChange(moveDecoration(items, index, 1))}>↓</button>
              <button type="button" className="icon danger" title={t("common.remove")} onClick={() => onChange(removeDecoration(items, index))}>×</button>
            </div>
          </div>
          <div data-theme-path={`${path}[${index}].image`}>
            <AssetPicker
              label={t("design.dImage")}
              kind="image"
              assets={assets}
              value={item.image ?? null}
              field={`${path}[${index}].image`}
              allowEmpty
              onChange={(image) => set(index, { image })}
            />
          </div>
          <label className="theme-field" data-theme-path={`${path}[${index}].color`}>
            <span>{t("design.dColor")}</span>
            <div className="row">
              <input type="color" value={item.color ?? "#000000"} onChange={(e) => set(index, { color: e.target.value })} />
              <button type="button" className="small" onClick={() => set(index, { color: null })}>{t("design.clear")}</button>
            </div>
          </label>
          <label className="theme-field">
            <span>{t("design.dAnchor")}</span>
            <select value={item.anchor} onChange={(e) => set(index, { anchor: e.target.value })}>
              {DECORATION_ANCHORS.map((v) => (
                <option key={v} value={v}>{t((`design.anchor.${v}`) as Parameters<typeof t>[0])}</option>
              ))}
            </select>
          </label>
          <label className="theme-field">
            <span>{t("design.xy")}</span>
            <div className="theme-composite-row">
              <input type="number" step={0.01} value={item.position.x} onChange={(e) => set(index, { position: { ...item.position, x: Number(e.target.value) } })} />
              <input type="number" step={0.01} value={item.position.y} onChange={(e) => set(index, { position: { ...item.position, y: Number(e.target.value) } })} />
            </div>
          </label>
          <label className="theme-field">
            <span>{t("design.dSize")}</span>
            <div className="theme-composite-row">
              <input type="number" value={item.width} onChange={(e) => set(index, { width: Number(e.target.value) })} />
              <input type="number" value={item.height} onChange={(e) => set(index, { height: Number(e.target.value) })} />
            </div>
          </label>
          <label className="theme-field">
            <span>{t("theme.opacity")}</span>
            <input type="number" min={0} max={1} step={0.01} value={item.opacity} onChange={(e) => set(index, { opacity: Number(e.target.value) })} />
          </label>
          <label className="theme-field">
            <span>{t("design.dLayer")}</span>
            <select value={item.layer} onChange={(e) => set(index, { layer: e.target.value })}>
              {["back", "front"].map((v) => <option key={v} value={v}>{t((`design.layer.${v}`) as Parameters<typeof t>[0])}</option>)}
            </select>
          </label>
          <label className="theme-field">
            <span>{t("design.dSlice")}</span>
            <input type="checkbox" checked={item.slice != null} onChange={(e) => set(index, { slice: e.target.checked ? { left: 0, right: 0, top: 0, bottom: 0, scale: 1 } : null })} />
          </label>
          {item.slice && (
            <div className="theme-composite-row">
              {(["left", "right", "top", "bottom"] as const).map((side) => (
                <label key={side} className="theme-axis">
                  <span>{t((`design.slice.${side}`) as Parameters<typeof t>[0])}</span>
                  <input type="number" min={0} value={item.slice![side]} onChange={(e) => set(index, { slice: { ...item.slice!, [side]: Math.max(0, Math.round(Number(e.target.value))) } })} />
                </label>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const CHROME_OPTION_DEFAULTS: Record<string, unknown> = {
  watermark: { image: null, position: { x: 0.5, y: 0.5 }, width: 420, opacity: 0.07 },
  side_tab: { label_key: "menu.tab", side: "right", width: 34 },
  close_button: { position: { x: 0.96, y: 0.06 }, label_key: "menu.close", icon: null },
};

export function ChromeOptionButtons({
  chrome,
  buttonBase,
  onChange,
}: {
  chrome: Record<string, any>;
  buttonBase?: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
}) {
  return (
    <div className="row" data-design-block="chrome-options">
      {(["watermark", "side_tab", "close_button"] as const).map((key) => {
        const present = chrome[key] != null;
        return (
          <button
            key={key}
            type="button"
            className="small"
            onClick={() =>
              onChange({
                ...chrome,
                [key]: present
                  ? null
                  : {
                      ...(structuredClone(CHROME_OPTION_DEFAULTS[key]) as Record<string, unknown>),
                      ...(key !== "watermark" && buttonBase ? { style: structuredClone(buttonBase) } : {}),
                    },
              })
            }
          >
            {present
              ? t("design.removeOptional", { name: t((`design.optional.${key}`) as Parameters<typeof t>[0]) })
              : t("design.addOptional", { name: t((`design.optional.${key}`) as Parameters<typeof t>[0]) })}
          </button>
        );
      })}
    </div>
  );
}


const STATE_KEYS: Record<ButtonState, string> = {
  normal: "design.state.normal",
  hover: "design.state.hover",
  pressed: "design.state.pressed",
  disabled: "design.state.disabled",
};

export function ButtonStyleEditor({
  path,
  button,
  assets,
  issues = [],
  onChange,
  onReset,
}: {
  path: string;
  button: Record<string, any>;
  assets: AssetEntry[];
  issues?: Issue[];
  onChange: (next: Record<string, any>) => void;
  onReset: () => void;
}) {
  const [state, setState] = useState<ButtonState>("normal");
  const view = buttonStateView(button, state);
  const style = view.style as Record<string, any>;
  const patch = (changes: Record<string, unknown>) => onChange(setButtonState(button, state, changes));
  return (
    <div className="theme-subgroup" data-design-block="button-style" data-theme-path={path}>
      <div className="row spread">
        <strong>{t("design.buttonStyle")}</strong>
        <div className="row">
          <select aria-label={t("design.buttonVariant")} value={String(button.variant ?? "box")} onChange={(e) => onChange({ ...button, variant: e.target.value })}>
            {["box", "text", "image"].map((v) => <option key={v} value={v}>{t((`design.variant.${v}`) as Parameters<typeof t>[0])}</option>)}
          </select>
          <button type="button" className="small" onClick={onReset}>{t("common.resetSection")}</button>
        </div>
      </div>
      <label className="theme-field">
        <span>{t("design.underline")}</span>
        <div className="row">
          <input type="color" value={button.underline?.color ?? "#ffffff"} onChange={(e) => onChange({ ...button, underline: { ...(button.underline ?? {}), color: e.target.value } })} />
          <input type="number" min={0} step={0.5} value={Number(button.underline?.width ?? 2)} onChange={(e) => onChange({ ...button, underline: { ...(button.underline ?? {}), width: Number(e.target.value) } })} />
        </div>
      </label>
      <div className="row" role="tablist" aria-label={t("design.buttonState")}>
        {BUTTON_STATES.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={state === id} className={state === id ? "small active" : "small"} onClick={() => setState(id)}>
            {t(STATE_KEYS[id] as Parameters<typeof t>[0])}
          </button>
        ))}
      </div>
      <ThemeIssues issues={issues} field={path} />
      {view.implicitDisabled && <p className="muted" data-implicit-disabled="1">{t("design.implicitDisabled")}</p>}
      <label className="theme-field">
        <span>{t("design.dColor")}</span>
        <input type="color" value={style.color ?? "#141a28"} onChange={(e) => patch({ color: e.target.value })} />
      </label>
      <label className="theme-field">
        <span>{t("theme.opacity")}</span>
        <input type="number" min={0} max={1} step={0.01} value={Number(style.opacity ?? 1)} onChange={(e) => patch({ opacity: Number(e.target.value) })} />
      </label>
      <div data-theme-path={`${path}.${state}.image`}>
        <AssetPicker
          label={t("design.dImage")}
          kind="image"
          assets={assets}
          value={style.image ?? null}
          field={`${path}.${state}.image`}
          allowEmpty
          onChange={(image) => patch({ image })}
        />
      </div>
      <label className="theme-field">
        <span>{t("design.border")}</span>
        <div className="row">
          <input type="color" value={style.border?.color ?? "#000000"} onChange={(e) => patch({ border: { ...(style.border ?? {}), color: e.target.value } })} />
          <input type="number" min={0} step={0.5} value={Number(style.border?.width ?? 0)} onChange={(e) => patch({ border: { ...(style.border ?? {}), width: Number(e.target.value) } })} />
        </div>
      </label>
      <label className="theme-field">
        <span>{t("design.dSlice")}</span>
        <div className="theme-composite-row">
          {(["left", "right", "top", "bottom", "scale"] as const).map((side) => (
            <label key={side} className="theme-axis">
              <span>{t((`design.slice.${side}`) as Parameters<typeof t>[0])}</span>
              <input type="number" min={side === "scale" ? 1 : 0} value={Number(style.slice?.[side] ?? (side === "scale" ? 1 : 0))} onChange={(e) => patch({ slice: { ...(style.slice ?? { left: 0, right: 0, top: 0, bottom: 0, scale: 1 }), [side]: Math.max(side === "scale" ? 1 : 0, Math.round(Number(e.target.value))) } })} />
            </label>
          ))}
        </div>
      </label>
      <button type="button" className="small" onClick={() => onChange(canonicalButton(button))}>{t("design.canonicalize")}</button>
    </div>
  );
}


const SLIDER_ART = ["knob_image", "track_image", "fill_image", "knob_hover_image", "knob_active_image"] as const;
const CHECKBOX_ART = ["off_image", "on_image", "knob_off_image", "knob_on_image", "knob_hover_image"] as const;

export function ArtExtras({
  kind,
  path = `menus.${kind}`,
  value,
  assets,
  onChange,
}: {
  kind: "slider" | "checkbox";
  path?: string;
  value: Record<string, any>;
  assets: AssetEntry[];
  onChange: (next: Record<string, any>) => void;
}) {
  const keys = kind === "slider" ? SLIDER_ART : CHECKBOX_ART;
  return (
    <div className="theme-subgroup" data-design-block={`${kind}-art`}>
      <strong>{t(kind === "slider" ? "design.sliderArt" : "design.checkboxArt")}</strong>
      {keys.map((key) => (
        <div key={key} data-theme-path={`${path}.${key}`}>
          <AssetPicker
            label={t(`design.art.${key}` as Parameters<typeof t>[0])}
            kind="image"
            assets={assets}
            value={value[key] ?? null}
            field={`${path}.${key}`}
            allowEmpty
            onChange={(next) => onChange({ ...value, [key]: next })}
          />
        </div>
      ))}
    </div>
  );
}


/** Add/remove optional ButtonStyle hover/disabled slots (HintButton only). */
export function OptionalStateStyles({
  parent,
  theme,
  onTheme,
}: {
  parent: string;
  theme: Record<string, any>;
  onTheme: (next: Record<string, any>) => void;
}) {
  if (getPath(theme, parent) == null) return null;
  return (
    <div className="row" data-design-block="optional-state-styles" data-parent={parent}>
      {(["hover", "disabled"] as const).map((state) => {
        const present = getPath(theme, `${parent}.${state}`) != null;
        const name = t((`design.state.${state}`) as Parameters<typeof t>[0]);
        return (
          <button
            key={state}
            type="button"
            className="small"
            data-optional-state={state}
            onClick={() => onTheme(present ? clearOptionalStyle(theme, parent, state) : customizeOptionalStyle(theme, parent, state))}
          >
            {present ? t("design.resetState", { name }) : t("design.customize", { name })}
          </button>
        );
      })}
    </div>
  );
}


export function OptionalImageField({
  path,
  labelKey,
  value,
  assets,
  onChange,
}: {
  path: string;
  labelKey: string;
  value: string | null;
  assets: AssetEntry[];
  onChange: (next: string | null) => void;
}) {
  return (
    <div data-theme-path={path}>
      <AssetPicker
        label={t(labelKey as Parameters<typeof t>[0])}
        kind="image"
        assets={assets}
        value={value}
        field={path}
        allowEmpty
        onChange={onChange}
      />
    </div>
  );
}

export function OptionalColorField({
  path,
  labelKey,
  value,
  onChange,
}: {
  path: string;
  labelKey: string;
  value: string | null;
  onChange: (next: string | null) => void;
}) {
  const label = t(labelKey as Parameters<typeof t>[0]);
  return (
    <div data-theme-path={path}>
      <label className="theme-field">
        <span>{label}</span>
        <div className="theme-control">
          <input
            type="color"
            aria-label={label}
            value={value ?? "#000000"}
            onChange={(event) => onChange(event.target.value)}
          />
          <input
            className="hex"
            aria-label={label}
            value={value ?? ""}
            placeholder="none"
            onChange={(event) => onChange(event.target.value || null)}
          />
          <button type="button" className="small" onClick={() => onChange(null)}>
            {t("common.none")}
          </button>
        </div>
      </label>
    </div>
  );
}
