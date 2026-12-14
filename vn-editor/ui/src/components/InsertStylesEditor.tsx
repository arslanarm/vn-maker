import type { AssetEntry } from "../api/types";
import { t } from "../i18n";
import { AssetPicker } from "./AssetPicker";

function emptyStyle() {
  return {
    slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 },
    border: { color: null, width: 0 },
    padding: { left: 0, top: 0, right: 0, bottom: 0 },
    opacity: 1,
  };
}

function NumberRow({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <label className="theme-field theme-compact-field">
      <span>{label}</span>
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) =>
          onChange(Math.max(min, Math.min(max, Number(event.target.value) || min)))
        }
      />
    </label>
  );
}

export function InsertStylesEditor({
  inserts,
  assets,
  onChange,
}: {
  inserts: Record<string, any> | undefined;
  assets: AssetEntry[];
  onChange: (next: Record<string, any>) => void;
}) {
  const styles: Record<string, any> = inserts?.styles ?? {};
  const ids = Object.keys(styles);
  const setStyles = (next: Record<string, any>) =>
    onChange({ ...(inserts ?? {}), styles: next });
  const updateStyle = (id: string, nextStyle: Record<string, any>) =>
    setStyles({ ...styles, [id]: nextStyle });
  return (
    <div className="theme-group" data-testid="insert-styles-editor">
      <span className="theme-subtitle">{t("theme.inserts")}</span>
      {ids.map((id) => {
        const style = styles[id] ?? emptyStyle();
        const slice = style.slice ?? {};
        const border = style.border ?? {};
        const padding = style.padding ?? {};
        const shadow = style.shadow ?? null;
        const set = (patch: Record<string, any>) => updateStyle(id, { ...style, ...patch });
        const setPart = (part: string, patch: Record<string, any>) =>
          set({ [part]: { ...(style[part] ?? {}), ...patch } });
        return (
          <div className="theme-subgroup insert-style-card" key={id} data-theme-path={`inserts.styles.${id}`} data-insert-style={id}>
            <div className="row spread">
              <strong>{id}</strong>
              <button
                type="button"
                className="small danger"
                disabled={id === "default"}
                onClick={() => {
                  const next = { ...styles };
                  delete next[id];
                  setStyles(next);
                }}
              >
                {t("common.remove")}
              </button>
            </div>
            <AssetPicker
              label={t("theme.insertFrame")}
              kind="image"
              assets={assets}
              value={style.frame ?? null}
              allowEmpty
              onChange={(path) => set({ frame: path ?? null })}
            />
            <div className="theme-field">
              <span>{t("theme.insertFill")}</span>
              <div className="row">
                <input
                  type="color"
                  aria-label={t("theme.insertFill")}
                  value={style.background ?? "#1c1f1e"}
                  onChange={(event) => set({ background: event.target.value })}
                />
                <button
                  type="button"
                  className="small"
                  onClick={() => set({ background: null })}
                >
                  {t("common.clear")}
                </button>
              </div>
            </div>
            <div className="theme-field">
              <span>{t("theme.slice")}</span>
              <div className="theme-mini-grid">
                <NumberRow label={t("theme.left")} value={Number(slice.left ?? 0)} min={0} max={512} onChange={(v) => setPart("slice", { left: v })} />
                <NumberRow label={t("theme.right")} value={Number(slice.right ?? 0)} min={0} max={512} onChange={(v) => setPart("slice", { right: v })} />
                <NumberRow label={t("theme.top")} value={Number(slice.top ?? 0)} min={0} max={512} onChange={(v) => setPart("slice", { top: v })} />
                <NumberRow label={t("theme.bottom")} value={Number(slice.bottom ?? 0)} min={0} max={512} onChange={(v) => setPart("slice", { bottom: v })} />
                <NumberRow label={t("theme.scale")} value={Number(slice.scale ?? 1)} min={0.1} max={4} step={0.1} onChange={(v) => setPart("slice", { scale: v })} />
              </div>
            </div>
            <div className="theme-field">
              <span>{t("theme.insertBorderColor")} / {t("theme.insertBorderWidth")}</span>
              <div className="row">
                <input
                  type="color"
                  aria-label={t("theme.insertBorderColor")}
                  value={border.color ?? "#ffffff"}
                  onChange={(event) => setPart("border", { color: event.target.value })}
                />
                <input
                  type="number"
                  aria-label={t("theme.insertBorderWidth")}
                  min={0}
                  max={8}
                  step={0.5}
                  value={Number(border.width ?? 0)}
                  onChange={(event) =>
                    setPart("border", { width: Math.max(0, Math.min(8, Number(event.target.value) || 0)) })
                  }
                />
              </div>
            </div>
            <div className="theme-field">
              <span>{t("theme.padding")}</span>
              <div className="theme-mini-grid">
                <NumberRow label={`${t("theme.padding")} ${t("theme.left")}`} value={Number(padding.left ?? 0)} min={0} max={512} onChange={(v) => setPart("padding", { left: v })} />
                <NumberRow label={`${t("theme.padding")} ${t("theme.right")}`} value={Number(padding.right ?? 0)} min={0} max={512} onChange={(v) => setPart("padding", { right: v })} />
                <NumberRow label={`${t("theme.padding")} ${t("theme.top")}`} value={Number(padding.top ?? 0)} min={0} max={512} onChange={(v) => setPart("padding", { top: v })} />
                <NumberRow label={`${t("theme.padding")} ${t("theme.bottom")}`} value={Number(padding.bottom ?? 0)} min={0} max={512} onChange={(v) => setPart("padding", { bottom: v })} />
              </div>
            </div>
            <label className="theme-field">
              <span>{t("theme.opacity")}</span>
              <div className="theme-slider">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={Number(style.opacity ?? 1)}
                  onChange={(event) => set({ opacity: Number(event.target.value) })}
                />
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={Number(style.opacity ?? 1)}
                  onChange={(event) =>
                    set({ opacity: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })
                  }
                />
              </div>
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={shadow != null}
                onChange={(event) =>
                  set({
                    shadow: event.target.checked
                      ? { color: "#000000", opacity: 0.5, offset_x: 0, offset_y: 4 }
                      : null,
                  })
                }
              />
              {t("theme.insertShadow")}
            </label>
            {shadow && (
              <div className="theme-subgroup">
                <div className="theme-field">
                  <span>{t("theme.insertShadowColor")}</span>
                  <input
                    type="color"
                    aria-label={t("theme.insertShadowColor")}
                    value={shadow.color ?? "#000000"}
                    onChange={(event) => set({ shadow: { ...shadow, color: event.target.value } })}
                  />
                </div>
                <div className="theme-mini-grid">
                  <NumberRow label={t("theme.insertShadowOpacity")} value={Number(shadow.opacity ?? 0)} min={0} max={1} step={0.05} onChange={(v) => set({ shadow: { ...shadow, opacity: v } })} />
                  <NumberRow label={t("theme.insertShadowX")} value={Number(shadow.offset_x ?? 0)} min={-64} max={64} onChange={(v) => set({ shadow: { ...shadow, offset_x: v } })} />
                  <NumberRow label={t("theme.insertShadowY")} value={Number(shadow.offset_y ?? 0)} min={-64} max={64} onChange={(v) => set({ shadow: { ...shadow, offset_y: v } })} />
                </div>
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="small"
        onClick={() => {
          let n = 1;
          while (styles[`style_${n}`]) n += 1;
          setStyles({ ...styles, [`style_${n}`]: emptyStyle() });
        }}
      >
        {t("theme.addInsertStyle")}
      </button>
    </div>
  );
}
