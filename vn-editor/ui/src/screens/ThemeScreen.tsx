import { useEffect, useMemo, useRef, useState } from "react";
import type { AssetEntry, Theme } from "../api/types";
import { useEditor } from "../store";
import { defaultAt, getPath, setPath, themeForEditing } from "../theme/defaults";
import { compositeFor, type Composite } from "../theme/controls";
import { THEME_GROUPS, groupedFields, type ThemeGroupId } from "../theme/groups";

const IMAGE_KEYS = new Set(["image", "logo", "background", "icon", "knob_image", "off_image", "on_image"]);

function labelFor(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (character) => character.toUpperCase());
}

function isImagePath(path: string): boolean {
  return path.startsWith("menus.background_images.") || IMAGE_KEYS.has(path.split(".").pop() ?? "");
}

function isAudioPath(path: string): boolean {
  return (
    path === "title.music" ||
    path.includes(".sounds.hover") ||
    path.includes(".sounds.click") ||
    path === "dialogue.typewriter_sound.path"
  );
}

function sliderRange(path: string, value: number): [number, number, number] | null {
  const key = path.split(".").pop() ?? "";
  if (["opacity", "volume", "background_opacity", "scale"].includes(key)) return [0, 1, 0.01];
  if (key === "size" || key === "font_size") return [8, 96, 1];
  if (key.endsWith("_ms") || key.includes("duration")) return [0, 2000, 10];
  if (key === "width" && value <= 1) return [0, 1, 0.01];
  if ((key === "x" || key === "y") && (path.includes("position") || path.includes("offset"))) {
    return [0, 1, 0.01];
  }
  return null;
}

export function ThemeScreen() {
  const snapshot = useEditor((state) => state.snapshot);
  const path = useEditor((state) => state.path);
  const updateTheme = useEditor((state) => state.updateTheme);
  const assets = snapshot?.assets ?? [];
  const [theme, setTheme] = useState<Theme>(() => themeForEditing(snapshot?.theme ?? null));
  const [previewTheme, setPreviewTheme] = useState<Theme>(theme);
  const [search, setSearch] = useState("");
  const [previewMode, setPreviewMode] = useState<ThemeGroupId | "dialogue">("dialogue");
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(THEME_GROUPS.map((group) => [group.id, group.id !== "texts"])),
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setTheme(themeForEditing(useEditor.getState().snapshot?.theme ?? null));
  }, [path]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setPreviewTheme(theme), 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [theme]);

  const grouped = useMemo(() => groupedFields(theme), [theme]);

  function change(path: string, value: unknown) {
    setTheme((current) => {
      const next = setPath(current, path, value) as Theme;
      updateTheme(next);
      return next;
    });
  }

  function reset(path: string) {
    change(path, defaultAt(path));
  }

  function resetGroup(paths: string[]) {
    setTheme((current) => {
      let next = current;
      for (const field of paths) next = setPath(next, field, defaultAt(field)) as Theme;
      updateTheme(next);
      return next;
    });
  }

  const issues = snapshot?.issues ?? [];
  const query = search.trim().toLowerCase();
  const ctx: RenderContext = { theme, assets, change, reset };

  return (
    <div className="theme-layout">
      <section className="panel theme-forms">
        <div className="row spread">
          <h2>Theme</h2>
          <button
            className="small"
            onClick={() => {
              const defaults = themeForEditing(null);
              setTheme(defaults);
              updateTheme(defaults);
            }}
          >
            Reset all
          </button>
        </div>
        <input
          className="theme-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search theme settings"
          aria-label="Search theme settings"
        />
        <p className="muted">
          Every field falls back to the built-in default. Leave a field alone to keep the current
          look. Font coverage warnings are reported at export time.
        </p>
        {issues.length > 0 && (
          <p className="muted">{issues.length} validation problem(s) — see Problems.</p>
        )}
        {THEME_GROUPS.map((group) => {
          const all = grouped.get(group.id) ?? [];
          const fields = query
            ? [
                ...new Set(
                  all
                    .filter(
                      (field) =>
                        field.toLowerCase().includes(query) ||
                        labelFor(field).toLowerCase().includes(query) ||
                        group.title.toLowerCase().includes(query),
                    )
                    .flatMap((field) => compositeFor(field, theme)?.paths ?? [field]),
                ),
              ]
            : all;
          if (fields.length === 0) return null;
          const open = Boolean(query) || openSections[group.id];
          return (
            <details
              className="theme-section"
              key={group.id}
              open={open}
              onToggle={(event) => {
                const isOpen = event.currentTarget.open;
                setOpenSections((current) =>
                  current[group.id] === isOpen ? current : { ...current, [group.id]: isOpen },
                );
                if (isOpen) setPreviewMode(group.id);
              }}
            >
              <summary onClick={() => setPreviewMode(group.id)}>{group.title}</summary>
              <div className="theme-section-body">
                {group.id === "fonts" ? (
                  <FontsEditor
                    fonts={theme.fonts}
                    assets={assets}
                    onChange={(fonts) => change("fonts", fonts)}
                  />
                ) : (
                  <GroupFields paths={fields} ctx={ctx} />
                )}
                <button
                  type="button"
                  className="small theme-reset-section"
                  onClick={() => resetGroup(all)}
                >
                  Reset section
                </button>
              </div>
            </details>
          );
        })}
      </section>
      <ThemePreview
        theme={previewTheme}
        title={snapshot?.project.meta.title ?? "Your novel"}
        mode={previewMode}
      />
    </div>
  );
}

interface RenderContext {
  theme: Theme;
  assets: AssetEntry[];
  change: (path: string, value: unknown) => void;
  reset: (path: string) => void;
}

function GroupFields({ paths, ctx }: { paths: string[]; ctx: RenderContext }) {
  const handled = new Set<string>();
  return (
    <>
      {paths.map((path) => {
        if (handled.has(path)) return null;
        const value = getPath(ctx.theme, path);

        if (path === "dialogue.typewriter_sound") {
          handled.add(path);
          return (
            <TypewriterEditor
              key={path}
              value={value}
              assets={ctx.assets}
              onChange={(next) => ctx.change(path, next)}
              onReset={() => ctx.reset(path)}
            />
          );
        }
        if (path.endsWith(".buttons")) {
          handled.add(path);
          return <ButtonsEditor key={path} path={path} items={value ?? []} ctx={ctx} />;
        }

        const composite = compositeFor(path, ctx.theme);
        if (composite) {
          composite.paths.forEach((item) => handled.add(item));
          return <CompositeControl key={path} composite={composite} ctx={ctx} />;
        }

        handled.add(path);
        return (
          <Field
            key={path}
            path={path}
            label={labelFor(path.split(".").pop() ?? path)}
            value={value}
            ctx={ctx}
          />
        );
      })}
    </>
  );
}

function CompositeControl({ composite, ctx }: { composite: Composite; ctx: RenderContext }) {
  const values = composite.paths.map((path) => getPath(ctx.theme, path));
  const rootLabel = labelFor(composite.root.split(".").pop() ?? composite.root);
  const set = (index: number, value: unknown) => {
    ctx.change(composite.paths[index], value);
  };

  if (composite.kind === "position") {
    return (
      <div className="theme-field theme-composite" data-theme-path={composite.root}>
        <span>{rootLabel}</span>
        <div className="theme-composite-row">
          {["X", "Y"].map((label, index) => (
            <label key={label} className="theme-axis">
              <span>{label}</span>
              <input
                type="number"
                value={Number(values[index] ?? 0)}
                step={0.01}
                onChange={(event) => set(index, Number(event.target.value))}
              />
            </label>
          ))}
        </div>
      </div>
    );
  }

  if (composite.kind === "padding") {
    return <PaddingControl composite={composite} values={values} onChange={set} />;
  }

  if (composite.kind === "colorOpacity") {
    return (
      <div className="theme-field theme-composite" data-theme-path={composite.root}>
        <span>{rootLabel}</span>
        <div className="theme-composite-row">
          <ColorControl value={values[0] as string | null} onChange={(next) => set(0, next)} />
          <label className="theme-axis">
            <span>Opacity</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={Number(values[1] ?? 1)}
              onChange={(event) => set(1, Number(event.target.value))}
            />
            <input
              type="number"
              min={0}
              max={1}
              step={0.01}
              value={Number(values[1] ?? 1)}
              onChange={(event) => set(1, Number(event.target.value))}
            />
          </label>
        </div>
      </div>
    );
  }

  return (
    <div className="theme-composite theme-image-slice">
      <AssetControl
        label={rootLabel}
        kind="image"
        value={values[0] as string | null}
        assets={ctx.assets}
        onChange={(next) => set(0, next)}
        onReset={() => ctx.reset(composite.paths[0])}
      />
      <div className="theme-slice">
        {["left", "right", "top", "bottom"].map((side, index) => (
          <label key={side} className="theme-axis">
            <span>{side}</span>
            <input
              type="number"
              min={0}
              value={Number(values[index + 1] ?? 0)}
              onChange={(event) => set(index + 1, Number(event.target.value))}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

function PaddingControl({
  composite,
  values,
  onChange,
}: {
  composite: Composite;
  values: unknown[];
  onChange: (index: number, value: unknown) => void;
}) {
  const [locked, setLocked] = useState(true);
  const sides = ["Left", "Top", "Right", "Bottom"];
  return (
    <div className="theme-field theme-composite" data-theme-path={composite.root}>
      <span className="theme-composite-title">
        {labelFor(composite.root.split(".").pop() ?? "padding")}
        <label className="checkbox">
          <input type="checkbox" checked={locked} onChange={(event) => setLocked(event.target.checked)} />
          link
        </label>
      </span>
      <div className="theme-composite-row">
        {sides.map((side, index) => (
          <label key={side} className="theme-axis">
            <span>{side}</span>
            <input
              type="number"
              value={Number(values[index] ?? 0)}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (locked) sides.forEach((_, other) => onChange(other, value));
                else onChange(index, value);
              }}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

function Field({
  path,
  label,
  value,
  ctx,
}: {
  path: string;
  label: string;
  value: unknown;
  ctx: RenderContext;
}) {
  const key = path.split(".").pop() ?? "";
  const set = (next: unknown) => ctx.change(path, next);
  const numericValue = typeof value === "number" ? value : 0;
  const range = typeof value === "number" ? sliderRange(path, value) : null;

  let control: React.ReactNode;
  if (typeof value === "boolean") {
    control = (
      <input type="checkbox" checked={value} onChange={(event) => set(event.target.checked)} />
    );
  } else if (range) {
    control = (
      <div className="theme-slider">
        <input
          type="range"
          min={range[0]}
          max={range[1]}
          step={range[2]}
          value={numericValue}
          onChange={(event) => set(Number(event.target.value))}
        />
        <input
          type="number"
          min={range[0]}
          max={range[1]}
          step={range[2]}
          value={numericValue}
          onChange={(event) => set(Number(event.target.value))}
        />
      </div>
    );
  } else if (typeof value === "number") {
    control = (
      <input
        type="number"
        value={value}
        step={Number.isInteger(value) ? 1 : 0.01}
        onChange={(event) => set(Number(event.target.value))}
      />
    );
  } else if (isImagePath(path)) {
    control = (
      <AssetControl
        label={label}
        kind="image"
        value={value as string | null}
        assets={ctx.assets}
        onChange={set}
        onReset={() => ctx.reset(path)}
        hideLabel
      />
    );
  } else if (isAudioPath(path)) {
    control = (
      <AssetControl
        label={label}
        kind="audio"
        value={value as string | null}
        assets={ctx.assets}
        onChange={set}
        onReset={() => ctx.reset(path)}
        hideLabel
      />
    );
  } else if (key.endsWith("color")) {
    control = <ColorControl value={value as string | null} onChange={set} />;
  } else if (key === "window_title") {
    control = (
      <input
        value={(value as string | null) ?? ""}
        placeholder="Project title"
        onChange={(event) => set(event.target.value || null)}
      />
    );
  } else if (enumOptions(path)) {
    control = (
      <select value={String(value)} onChange={(event) => set(event.target.value)}>
        {enumOptions(path)!.map((option) => (
          <option key={option} value={option}>
            {labelFor(option)}
          </option>
        ))}
      </select>
    );
  } else {
    control = <input value={String(value ?? "")} onChange={(event) => set(event.target.value)} />;
  }

  return (
    <label className="theme-field" data-theme-path={path}>
      <span>{label}</span>
      <div className="theme-control">
        {control}
        <button type="button" className="icon" title={`Reset ${label}`} onClick={() => ctx.reset(path)}>
          ↺
        </button>
      </div>
    </label>
  );
}

const ENUMS: Record<string, string[]> = {
  scaling: ["native", "stretch", "fit"],
  anchor: ["bottom", "center"],
  align: ["left", "center", "right"],
  layout: ["vertical", "horizontal"],
  button_layout: ["vertical", "horizontal"],
  position: ["box_bottom", "screen_bottom"],
  thumbnail: ["off", "small", "large"],
};

function enumOptions(path: string): string[] | undefined {
  if (path === "save_slots.layout") return ["list", "grid"];
  const key = path.split(".").pop() ?? "";
  return ENUMS[key];
}

function ColorControl({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (next: string | null) => void;
}) {
  return (
    <div className="row">
      <input type="color" value={value ?? "#000000"} onChange={(event) => onChange(event.target.value)} />
      <input
        className="hex"
        value={value ?? ""}
        placeholder="none"
        onChange={(event) => onChange(event.target.value || null)}
      />
      <button type="button" className="small" onClick={() => onChange(null)}>
        none
      </button>
    </div>
  );
}

function AssetControl({
  label,
  kind,
  value,
  assets,
  onChange,
  onReset,
  hideLabel = false,
}: {
  label: string;
  kind: "image" | "audio" | "font" | "licence";
  value: string | null;
  assets: AssetEntry[];
  onChange: (next: string | null) => void;
  onReset: () => void;
  hideLabel?: boolean;
}) {
  const matching = assets.filter((asset) => asset.kind === kind);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!value) {
      setPreview(null);
      return;
    }
    void useEditor.getState().api.assetPreview(value).then((url) => {
      if (alive) setPreview(url);
    });
    return () => {
      alive = false;
    };
  }, [value]);

  return (
    <div className={`theme-field theme-asset${hideLabel ? " compact" : ""}`}>
      {!hideLabel && <span>{label}</span>}
      <div className="theme-control">
        {kind === "image" && preview && <img className="theme-thumb" src={preview} alt="" />}
        {kind === "audio" && preview && (
          <button
            type="button"
            className="icon"
            title={`Play ${label}`}
            onClick={() => {
              void new Audio(preview).play().catch(() => undefined);
            }}
          >
            ▶
          </button>
        )}
        <select value={value ?? ""} onChange={(event) => onChange(event.target.value || null)}>
          <option value="">None</option>
          {matching.map((asset) => (
            <option key={asset.path} value={asset.path}>
              {asset.path.split("/").pop()}
            </option>
          ))}
        </select>
        <button type="button" className="icon" title={`Reset ${label}`} onClick={onReset}>
          ↺
        </button>
      </div>
    </div>
  );
}

function FontsEditor({
  fonts,
  assets,
  onChange,
}: {
  fonts: Record<string, any>;
  assets: AssetEntry[];
  onChange: (next: Record<string, any>) => void;
}) {
  const fontAssets = assets.filter((asset) => asset.kind === "font");
  const licenceAssets = assets.filter((asset) => asset.kind === "licence");
  return (
    <div className="theme-group">
      {(["dialogue", "name", "ui"] as const).map((role) => {
        const spec = fonts[role];
        return (
          <div className="theme-subgroup" key={role}>
            <span className="theme-subtitle">{labelFor(role)}</span>
            <label className="theme-field">
              <span>Font file</span>
              <div className="theme-control">
                <select
                  value={spec?.path ?? ""}
                  onChange={(event) => {
                    const path = event.target.value;
                    onChange({
                      ...fonts,
                      [role]: path ? { path, license: spec?.license ?? "" } : null,
                    });
                  }}
                >
                  <option value="">Default / inherit</option>
                  {fontAssets.map((asset) => (
                    <option key={asset.path} value={asset.path}>
                      {asset.path.split("/").pop()}
                    </option>
                  ))}
                </select>
              </div>
            </label>
            {spec && (
              <label className="theme-field">
                <span>Licence file</span>
                <div className="theme-control">
                  <select
                    value={spec.license ?? ""}
                    onChange={(event) =>
                      onChange({ ...fonts, [role]: { ...spec, license: event.target.value } })
                    }
                  >
                    <option value="">Choose a licence…</option>
                    {licenceAssets.map((asset) => (
                      <option key={asset.path} value={asset.path}>
                        {asset.path.split("/").pop()}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TypewriterEditor({
  value,
  assets,
  onChange,
  onReset,
}: {
  value: any;
  assets: AssetEntry[];
  onChange: (next: any) => void;
  onReset: () => void;
}) {
  return (
    <div className="theme-subgroup">
      <label className="theme-field">
        <span>Typewriter sound</span>
        <div className="theme-control">
          <input
            type="checkbox"
            checked={Boolean(value)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? { path: "", volume: 0.5, every_chars: 2, min_interval_ms: 30 }
                  : null,
              )
            }
          />
          <button type="button" className="small" onClick={onReset}>
            Reset
          </button>
        </div>
      </label>
      {value && (
        <>
          <AssetControl
            label="Sound file"
            kind="audio"
            value={value.path || null}
            assets={assets}
            onChange={(path) => onChange({ ...value, path: path ?? "" })}
            onReset={() => onChange({ ...value, path: "" })}
          />
          <label className="theme-field">
            <span>Volume</span>
            <div className="theme-slider">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={value.volume}
                onChange={(event) => onChange({ ...value, volume: Number(event.target.value) })}
              />
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={value.volume}
                onChange={(event) => onChange({ ...value, volume: Number(event.target.value) })}
              />
            </div>
          </label>
          <label className="theme-field">
            <span>Every N characters</span>
            <input
              type="number"
              min={1}
              max={50}
              value={value.every_chars}
              onChange={(event) => onChange({ ...value, every_chars: Number(event.target.value) })}
            />
          </label>
          <label className="theme-field">
            <span>Minimum interval (ms)</span>
            <input
              type="range"
              min={0}
              max={1000}
              step={10}
              value={value.min_interval_ms}
              onChange={(event) => onChange({ ...value, min_interval_ms: Number(event.target.value) })}
            />
          </label>
        </>
      )}
    </div>
  );
}

const TITLE_ACTIONS = ["new_game", "continue", "load", "settings", "quit"];
const QUICK_ACTIONS = ["backlog", "skip", "auto", "save", "load", "quicksave", "quickload", "settings"];

function ButtonsEditor({ path, items, ctx }: { path: string; items: any[]; ctx: RenderContext }) {
  const actions = path.startsWith("title.") ? TITLE_ACTIONS : QUICK_ACTIONS;
  const update = (index: number, next: any) =>
    ctx.change(path, items.map((item, current) => (current === index ? next : item)));
  return (
    <div className="theme-group">
      {items.map((item, index) => (
        <div className="theme-button-row" key={`${item.action}-${index}`}>
          <select
            value={item.action}
            onChange={(event) => update(index, { ...item, action: event.target.value })}
          >
            {actions.map((action) => (
              <option key={action} value={action}>
                {labelFor(action)}
              </option>
            ))}
          </select>
          <input
            placeholder="default label"
            value={item.label ?? ""}
            onChange={(event) => update(index, { ...item, label: event.target.value || null })}
          />
          <label className="checkbox">
            <input
              type="checkbox"
              checked={item.show}
              onChange={(event) => update(index, { ...item, show: event.target.checked })}
            />
            show
          </label>
          <button
            className="icon"
            title="Move up"
            disabled={index === 0}
            onClick={() => {
              const next = [...items];
              [next[index - 1], next[index]] = [next[index], next[index - 1]];
              ctx.change(path, next);
            }}
          >
            ↑
          </button>
          <button
            type="button"
            className="icon danger"
            title="Remove"
            onClick={() => ctx.change(path, items.filter((_, i) => i !== index))}
          >
            ×
          </button>
        </div>
      ))}
      <div className="row">
        <button
          className="small"
          onClick={() => ctx.change(path, [...items, { action: actions[0], label: null, show: true }])}
        >
          + Button
        </button>
        <button className="small" onClick={() => ctx.reset(path)}>
          Reset list
        </button>
      </div>
    </div>
  );
}

function ThemePreview({ theme, title, mode }: { theme: Theme; title: string; mode: ThemeGroupId | "dialogue" }) {
  const dialogue = theme.dialogue ?? {};
  const box = dialogue.box ?? {};
  const layout = box.layout ?? {};
  const text = dialogue.text ?? {};
  const name = dialogue.name?.text ?? {};
  const titleStyle = theme.title?.title_text ?? {};
  const subtitleStyle = theme.title?.subtitle_text ?? {};
  const subtitle = theme.strings?.title?.subtitle ?? "VN-Maker";
  const opacity = Math.round((box.opacity ?? 0.88) * 255).toString(16).padStart(2, "0");
  const quickLabels = ["Backlog", "Skip", "Auto", "Save", "Load", "Q.Save", "Q.Load", "Settings"];
  const showTitle = mode === "title";
  const showChoices = mode === "choices";
  const showMenu = mode === "menus" || mode === "controls" || mode === "saves";

  return (
    <section className="panel theme-preview">
      <div className="row spread">
        <h3>Live preview</h3>
        <span className="muted">~300 ms after the last edit</span>
      </div>
      {showTitle && (
        <div className="preview-title" style={{ backgroundColor: theme.title?.background_color ?? "#0a0e1a" }}>
          <div style={{ color: titleStyle.color, fontSize: `${(titleStyle.size ?? 64) / 3}px` }}>{title}</div>
          <div style={{ color: subtitleStyle.color, fontSize: `${(subtitleStyle.size ?? 24) / 2}px` }}>{subtitle}</div>
        </div>
      )}
      {showChoices && (
        <div className="preview-choices">
          {["Say hello", "Walk away"].map((choice) => (
            <div key={choice} style={{ borderColor: theme.choices?.button?.normal?.border?.color }}>
              {choice}
            </div>
          ))}
        </div>
      )}
      {showMenu && (
        <div className="preview-menu">
          <h4 style={{ color: theme.menus?.heading?.color }}>{theme.strings?.headings?.pause ?? "Paused"}</h4>
          <label className="checkbox">
            <input type="checkbox" checked={false} readOnly /> {theme.strings?.settings?.skip_unread ?? "Skip unread"}
          </label>
          <div className="preview-slider" style={{ background: theme.menus?.slider?.track_color }} />
        </div>
      )}
      {!showTitle && !showChoices && !showMenu && (
        <>
          <div className="preview-title" style={{ backgroundColor: theme.title?.background_color ?? "#0a0e1a" }}>
            <div style={{ color: titleStyle.color, fontSize: `${(titleStyle.size ?? 64) / 3}px` }}>{title}</div>
            <div style={{ color: subtitleStyle.color, fontSize: `${(subtitleStyle.size ?? 24) / 2}px` }}>{subtitle}</div>
          </div>
          <div
            className="preview-dialogue"
            style={{
              ["--box-color" as string]: `${box.color ?? "#080a12"}${opacity}`,
              borderColor: box.border?.color ?? undefined,
              borderWidth: `${box.border?.width ?? 0}px`,
              padding: `${Math.max(4, (box.padding?.top ?? 20) / 4)}px`,
            }}
          >
            <div style={{ color: name.color ?? "#96beff", fontSize: `${(name.size ?? 28) / 2}px` }}>Анна</div>
            <div style={{ color: text.color ?? "#ffffff", fontSize: `${(text.size ?? 30) / 2}px` }}>
              Nice view, isn&apos;t it?
            </div>
            <div className="preview-quick">
              {quickLabels.map((label) => (
                <span key={label}>{label}</span>
              ))}
            </div>
          </div>
          <p className="muted">
            Box {Math.round((layout.width ?? 0) ? Number(layout.width) : Number(theme.screen?.base_width ?? 1280))}
            {" "}× {layout.height ?? 250}; this is a CSS approximation, export preview uses the player.
          </p>
        </>
      )}
    </section>
  );
}
