import { useEffect, useMemo, useRef, useState } from "react";
import type { AssetEntry, Theme } from "../api/types";
import { useEditor } from "../store";
import {
  clone,
  defaultAt,
  getPath,
  setPath,
  themeForEditing,
} from "../theme/defaults";

const SECTION_LABELS: Record<string, string> = {
  screen: "Screen",
  fonts: "Fonts",
  dialogue: "Dialogue",
  title: "Title screen",
  menus: "Menus",
  quick_bar: "Quick bar",
  choices: "Choices",
  save_slots: "Save slots",
  transitions: "Transitions",
  strings: "UI strings",
};

const IMAGE_KEYS = new Set(["image", "logo", "background", "icon", "knob_image", "off_image", "on_image"]);

function labelFor(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (character) => character.toUpperCase());
}

export function ThemeScreen() {
  const snapshot = useEditor((state) => state.snapshot);
  const path = useEditor((state) => state.path);
  const updateTheme = useEditor((state) => state.updateTheme);
  const assets = snapshot?.assets ?? [];
  const [theme, setTheme] = useState<Theme>(() => themeForEditing(snapshot?.theme ?? null));
  const [previewTheme, setPreviewTheme] = useState<Theme>(theme);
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

  const issues = snapshot?.issues ?? [];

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
        <p className="muted">
          Every field falls back to the built-in default. Leave a field alone to keep the current
          look. Font coverage warnings are reported at export time.
        </p>
        {issues.length > 0 && (
          <p className="muted">{issues.length} validation problem(s) — see Problems.</p>
        )}
        {Object.entries(theme)
          .filter(([key]) => key !== "theme_version")
          .map(([key, value]) =>
            key === "fonts" ? (
              <FontsEditor
                key={key}
                fonts={value as Record<string, any>}
                assets={assets}
                onChange={(fonts) => change("fonts", fonts)}
                onReset={() => reset("fonts")}
              />
            ) : (
              <details key={key} open={key !== "strings"}>
                <summary>{SECTION_LABELS[key] ?? labelFor(key)}</summary>
                {renderGroup(`${key}`, value, { theme, assets, change, reset })}
              </details>
            ),
          )}
      </section>
      <ThemePreview theme={previewTheme} title={snapshot?.project.meta.title ?? "Your novel"} />
    </div>
  );
}

interface RenderContext {
  theme: Theme;
  assets: AssetEntry[];
  change: (path: string, value: unknown) => void;
  reset: (path: string) => void;
}

function renderGroup(path: string, value: any, ctx: RenderContext): React.ReactNode {
  if (value === null || value === undefined) {
    return renderSpecial(path, value, ctx);
  }
  if (Array.isArray(value)) {
    if (path.endsWith(".buttons")) return <ButtonsEditor path={path} items={value} ctx={ctx} />;
    return <span className="muted">Unsupported list</span>;
  }
  if (typeof value === "object") {
    if (path.endsWith("background_images")) {
      return Object.entries(value).map(([name, asset]) => (
        <AssetControl
          key={name}
          label={labelFor(name)}
          kind="image"
          value={asset as string | null}
          assets={ctx.assets}
          onChange={(next) => ctx.change(`${path}.${name}`, next)}
          onReset={() => ctx.reset(`${path}.${name}`)}
        />
      ));
    }
    return (
      <div className="theme-group">
        {Object.entries(value).map(([key, child]) => {
          const childPath = `${path}.${key}`;
          if (key === "typewriter_sound") {
            return (
              <TypewriterEditor
                key={key}
                value={child as any}
                assets={ctx.assets}
                onChange={(next) => ctx.change(childPath, next)}
                onReset={() => ctx.reset(childPath)}
              />
            );
          }
          if (child !== null && typeof child === "object") {
            return (
              <div className="theme-subgroup" key={key}>
                <span className="theme-subtitle">{labelFor(key)}</span>
                {renderGroup(childPath, child, ctx)}
              </div>
            );
          }
          return (
            <Field
              key={key}
              path={childPath}
              label={labelFor(key)}
              value={child}
              ctx={ctx}
            />
          );
        })}
      </div>
    );
  }
  return renderSpecial(path, value, ctx);
}

function renderSpecial(path: string, value: any, ctx: RenderContext): React.ReactNode {
  if (path.startsWith("menus.background_images.")) {
    return (
      <AssetControl
        label={labelFor(path.split(".").pop() ?? "background")}
        kind="image"
        value={value as string | null}
        assets={ctx.assets}
        onChange={(next) => ctx.change(path, next)}
        onReset={() => ctx.reset(path)}
      />
    );
  }
  if (path === "dialogue.typewriter_sound") {
    return (
      <TypewriterEditor
        value={value}
        assets={ctx.assets}
        onChange={(next) => ctx.change(path, next)}
        onReset={() => ctx.reset(path)}
      />
    );
  }
  return <Field path={path} label={labelFor(path.split(".").pop() ?? path)} value={value} ctx={ctx} />;
}

function Field({
  path,
  label,
  value,
  ctx,
}: {
  path: string;
  label: string;
  value: any;
  ctx: RenderContext;
}) {
  const key = path.split(".").pop() ?? "";
  const set = (next: unknown) => ctx.change(path, next);

  let control: React.ReactNode;
  if (typeof value === "boolean") {
    control = (
      <input type="checkbox" checked={value} onChange={(event) => set(event.target.checked)} />
    );
  } else if (typeof value === "number") {
    const step = path.includes("opacity")
      ? 0.01
      : path.includes("position") || path.endsWith(".width") && value <= 1
        ? 0.01
        : Number.isInteger(value)
          ? 1
          : 0.01;
    const min = path.includes("opacity") || path.includes("position") ? 0 : undefined;
    const max = path.includes("opacity") || path.includes("position") ? 1 : undefined;
    control = (
      <input
        type="number"
        value={value}
        step={step}
        min={min}
        max={max}
        onChange={(event) => set(Number(event.target.value))}
      />
    );
  } else if (key.endsWith("color")) {
    control = <ColorControl value={value as string | null} onChange={set} />;
  } else if (IMAGE_KEYS.has(key)) {
    control = (
      <AssetControl
        label={label}
        kind={key === "icon" ? "image" : "image"}
        value={value as string | null}
        assets={ctx.assets}
        onChange={set}
        onReset={() => ctx.reset(path)}
        hideLabel
      />
    );
  } else if (key === "music" || path.endsWith(".sounds.hover") || path.endsWith(".sounds.click")) {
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
    control = <input value={String(value)} onChange={(event) => set(event.target.value)} />;
  }

  return (
    <label className="theme-field">
      <span>{label}</span>
      <div className="theme-control">
        {control}
        <button
          type="button"
          className="icon"
          title={`Reset ${label}`}
          onClick={() => ctx.reset(path)}
        >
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
      <input
        type="color"
        value={value ?? "#000000"}
        onChange={(event) => onChange(event.target.value)}
      />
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
  return (
    <label className="theme-field">
      {!hideLabel && <span>{label}</span>}
      <div className="theme-control">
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
    </label>
  );
}

function FontsEditor({
  fonts,
  assets,
  onChange,
  onReset,
}: {
  fonts: Record<string, any>;
  assets: AssetEntry[];
  onChange: (next: Record<string, any>) => void;
  onReset: () => void;
}) {
  const fontAssets = assets.filter((asset) => asset.kind === "font");
  const licenceAssets = assets.filter((asset) => asset.kind === "licence");
  return (
    <details open>
      <summary>Fonts</summary>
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
      <button type="button" className="small" onClick={onReset}>
        Reset fonts
      </button>
    </details>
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
            <input
              type="number"
              min={0}
              max={1}
              step={0.01}
              value={value.volume}
              onChange={(event) => onChange({ ...value, volume: Number(event.target.value) })}
            />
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
              type="number"
              min={0}
              max={1000}
              value={value.min_interval_ms}
              onChange={(event) =>
                onChange({ ...value, min_interval_ms: Number(event.target.value) })
              }
            />
          </label>
        </>
      )}
    </div>
  );
}

const TITLE_ACTIONS = ["new_game", "continue", "load", "settings", "quit"];
const QUICK_ACTIONS = ["backlog", "skip", "auto", "save", "load", "quicksave", "quickload", "settings"];

function ButtonsEditor({
  path,
  items,
  ctx,
}: {
  path: string;
  items: any[];
  ctx: RenderContext;
}) {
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
          <button type="button" className="icon danger" title="Remove" onClick={() => ctx.change(path, items.filter((_, i) => i !== index))}>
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

function ThemePreview({ theme, title }: { theme: Theme; title: string }) {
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
  return (
    <section className="panel theme-preview">
      <div className="row spread">
        <h3>Live preview</h3>
        <span className="muted">~300 ms after the last edit</span>
      </div>
      <div
        className="preview-title"
        style={{ backgroundColor: theme.title?.background_color ?? "#0a0e1a" }}
      >
        <div style={{ color: titleStyle.color, fontSize: `${(titleStyle.size ?? 64) / 3}px` }}>
          {title}
        </div>
        <div style={{ color: subtitleStyle.color, fontSize: `${(subtitleStyle.size ?? 24) / 2}px` }}>
          {subtitle}
        </div>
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
        <div style={{ color: name.color ?? "#96beff", fontSize: `${(name.size ?? 28) / 2}px` }}>
          Анна
        </div>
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
    </section>
  );
}
