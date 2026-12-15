import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { AssetEntry, Theme } from "../api/types";
import { t } from "../i18n";
import { themePathLabel, themeWord } from "../theme/labels";
import { useEditor } from "../store";
import { AssetPicker } from "../components/AssetPicker";
import { FontsEditor } from "../components/FontsEditor";
import { InsertStylesEditor } from "../components/InsertStylesEditor";
import type { PickerKind } from "../assets/filter";
import { ScreenPreview } from "./ScreenPreview";
import { screenForGroup, type PreviewGameState, type PreviewScreenId } from "./preview-intent";
import { defaultAt, getPath, setPath, themeForEditing } from "../theme/defaults";
import { compositeFor, paddingLocked, sliderRange, type Composite } from "../theme/controls";
import { THEME_GROUPS, groupedFields, type ThemeGroupId } from "../theme/groups";

const IMAGE_KEYS = new Set(["image", "logo", "background", "icon", "knob_image", "off_image", "on_image"]);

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


export function ThemeScreen() {
  const snapshot = useEditor((state) => state.snapshot);
  const path = useEditor((state) => state.path);
  const updateTheme = useEditor((state) => state.updateTheme);
  const assets = snapshot?.assets ?? [];
  const [theme, setTheme] = useState<Theme>(() => themeForEditing(snapshot?.theme ?? null));
  const [previewTheme, setPreviewTheme] = useState<Theme>(theme);
  const [search, setSearch] = useState("");
  const [previewMode, setPreviewMode] = useState<ThemeGroupId | "dialogue">("dialogue");
  const [workspaceMode, setWorkspaceMode] = useState<"design" | "content">("design");
  const [previewScreen, setPreviewScreen] = useState<PreviewScreenId>("title");
  const [gameState, setGameState] = useState<PreviewGameState>("normal");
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

  if (workspaceMode === "content") {
    return (
      <div className="theme-layout">
        <section className="panel theme-forms">
          <div className="view-toggle" style={{ marginBottom: 8 }}>
            <button onClick={() => setWorkspaceMode("design")}>{t("preview.mode.design")}</button>
            <button className="active" onClick={() => setWorkspaceMode("content")}>{t("preview.mode.content")}</button>
          </div>
          <h2>{t("shell.tab.theme")}</h2>
          <p>{t("preview.contentSoon")}</p>
        </section>
      </div>
    );
  }

  return (
    <div className="theme-layout">
      <section className="panel theme-forms">
        <div className="row spread">
          <div className="view-toggle" style={{ marginBottom: 8 }}>
            <button className={workspaceMode === "design" ? "active" : ""} onClick={() => setWorkspaceMode("design")}>{t("preview.mode.design")}</button>
            <button className={String(workspaceMode) === "content" ? "active" : ""} onClick={() => setWorkspaceMode("content")}>{t("preview.mode.content")}</button>
          </div>
          <h2>{t("theme.title")}</h2>
          <button
            className="small"
            onClick={() => {
              const defaults = themeForEditing(null);
              setTheme(defaults);
              updateTheme(defaults);
            }}
          >
            {t("common.resetAll")}
          </button>
        </div>
        <input
          className="theme-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("theme.search")}
          aria-label={t("theme.search")}
        />
        <p className="muted">
          {t("theme.hint")}
        </p>
        {issues.length > 0 && (
          <p className="muted">{t("theme.problems", { count: issues.length })}</p>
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
                        themePathLabel(field).toLowerCase().includes(query) ||
                        t(group.titleKey as Parameters<typeof t>[0]).toLowerCase().includes(query),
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
                if (isOpen) { setPreviewMode(group.id); setPreviewScreen(screenForGroup(group.id)); }
              }}
            >
              <summary onClick={() => { setPreviewMode(group.id); setPreviewScreen(screenForGroup(group.id)); }}>{t(group.titleKey as Parameters<typeof t>[0])}</summary>
              <div className="theme-section-body">
                {group.id === "fonts" ? (
                  <FontsEditor
                    fonts={theme.fonts}
                    assets={assets}
                    onChange={(fonts) => change("fonts", fonts)}
                  />
                ) : group.id === "controls" ? (
                  <>
                    {fields.some((field) => field.startsWith("inserts.")) && (
                      <InsertStylesEditor
                        inserts={theme.inserts}
                        assets={assets}
                        onChange={(inserts) => change("inserts", inserts)}
                      />
                    )}
                    {fields.some((field) => !field.startsWith("inserts.")) && (
                      <GroupFields
                        paths={fields.filter((field) => !field.startsWith("inserts."))}
                        ctx={ctx}
                      />
                    )}
                  </>
                ) : group.id === "hotspots_captions" ? (
                  <>
                    <HotspotThemeExtras theme={theme} assets={assets} onChange={change} />
                    <GroupFields paths={fields} ctx={ctx} />
                  </>
                ) : (
                  <GroupFields paths={fields} ctx={ctx} />
                )}
                <button
                  type="button"
                  className="small theme-reset-section"
                  onClick={() => resetGroup(all)}
                >
                  {t("common.resetSection")}
                </button>
              </div>
            </details>
          );
        })}
      </section>
      <ScreenPreview
        theme={previewTheme}
        screen={previewScreen}
        gameState={gameState}
        onScreen={setPreviewScreen}
        onGameState={setGameState}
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

const HOTSPOT_SECTIONS: Record<string, string> = {
  highlight: "hotspots.section.highlight",
  focus: "hotspots.section.focus",
  visited: "hotspots.section.visited",
  tooltip: "hotspots.section.tooltip",
  dialogue: "hotspots.section.dialogue",
  progress: "hotspots.section.progress",
  outline: "hotspots.section.outline",
  hint_button: "hotspots.section.hintButton",
  nav_arrows: "hotspots.section.navArrows",
  appear_transition: "hotspots.section.appearTransition",
  hover_transition: "hotspots.section.hoverTransition",
  view_transition: "hotspots.section.viewTransition",
};

function sectionTitle(path: string): string | null {
  if (path.startsWith("hotspots.")) {
    const key = path.slice("hotspots.".length).split(".")[0];
    const labelKey = HOTSPOT_SECTIONS[key];
    return labelKey ? t(labelKey as Parameters<typeof t>[0]) : null;
  }
  if (path.startsWith("captions.")) return t("hotspots.captionStyles");
  return null;
}

function GroupFields({ paths, ctx }: { paths: string[]; ctx: RenderContext }) {
  const handled = new Set<string>();
  let lastSection: string | null = null;
  return (
    <>
      {paths.map((path) => {
        if (handled.has(path)) return null;
        const value = getPath(ctx.theme, path);
        const section = sectionTitle(path);
        const heading =
          section && section !== lastSection ? (
            <span className="theme-subtitle theme-subsection" data-section-title={section}>{section}</span>
          ) : null;
        if (section) lastSection = section;

        if (path === "dialogue.typewriter_sound") {
          handled.add(path);
          return (
            <Fragment key={path}>
              {heading}
              <TypewriterEditor
                value={value}
                assets={ctx.assets}
                onChange={(next) => ctx.change(path, next)}
                onReset={() => ctx.reset(path)}
              />
            </Fragment>
          );
        }
        if (path.endsWith(".buttons")) {
          handled.add(path);
          return <Fragment key={path}>{heading}<ButtonsEditor path={path} items={value ?? []} ctx={ctx} /></Fragment>;
        }

        const composite = compositeFor(path, ctx.theme);
        if (composite) {
          composite.paths.forEach((item) => handled.add(item));
          return <Fragment key={path}>{heading}<CompositeControl composite={composite} ctx={ctx} /></Fragment>;
        }

        handled.add(path);
        return (
          <Fragment key={path}>
            {heading}
            <Field
              path={path}
              label={themePathLabel(path)}
              value={value}
              ctx={ctx}
            />
          </Fragment>
        );
      })}
    </>
  );
}

function CompositeControl({ composite, ctx }: { composite: Composite; ctx: RenderContext }) {
  const values = composite.paths.map((path) => getPath(ctx.theme, path));
  const rootLabel = themePathLabel(composite.root);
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
            <span>{t("theme.opacity")}</span>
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
            <span>{themeWord(side)}</span>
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
  const [locked, setLocked] = useState(() => paddingLocked(values));
  const sides = ["left", "top", "right", "bottom"];
  return (
    <div className="theme-field theme-composite" data-theme-path={composite.root}>
      <span className="theme-composite-title">
        {themePathLabel(composite.root)}
        <label className="checkbox">
          <input type="checkbox" checked={locked} onChange={(event) => setLocked(event.target.checked)} />
          {t("theme.link")}
        </label>
      </span>
      <div className="theme-composite-row">
        {sides.map((side, index) => (
          <label key={side} className="theme-axis">
            <span>{themeWord(side)}</span>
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
        placeholder={t("theme.placeholderTitle")}
        onChange={(event) => set(event.target.value || null)}
      />
    );
  } else if (enumOptions(path)) {
    control = (
      <select value={String(value)} onChange={(event) => set(event.target.value)}>
        {enumOptions(path)!.map((option) => (
          <option key={option} value={option}>
            {themeWord(option)}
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
        <button type="button" className="icon" title={t("theme.resetField", { label })} onClick={() => ctx.reset(path)}>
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
        {t("common.none")}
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
  kind: PickerKind;
  value: string | null;
  assets: AssetEntry[];
  onChange: (next: string | null) => void;
  onReset: () => void;
  hideLabel?: boolean;
}) {
  return (
    <div className="theme-asset">
      <AssetPicker
        label={label}
        kind={kind}
        assets={assets}
        value={value}
        onChange={(next) => {
          if (next === null) onReset();
          else onChange(next);
        }}
        hideLabel={hideLabel}
        allowEmpty
      />
    </div>
  );
}

function HotspotThemeExtras({
  theme,
  assets,
  onChange,
}: {
  theme: Theme;
  assets: AssetEntry[];
  onChange: (path: string, value: unknown) => void;
}) {
  const hotspots = (theme.hotspots ?? {}) as Record<string, any>;
  const captions = (theme.captions ?? {}) as { styles?: Record<string, any> };
  const styles = captions.styles ?? {};
  const styleIds = Object.keys(styles);
  const [selectedStyle, setSelectedStyle] = useState(styleIds.includes("default") ? "default" : styleIds[0] ?? "default");
  const activeId = styleIds.includes(selectedStyle) ? selectedStyle : styleIds[0] ?? "default";
  const activeStyle = styles[activeId] ?? null;
  const examineReturn = hotspots.examine_camera_return_transition ?? "none";
  function setStyles(nextStyles: Record<string, any>) {
    onChange("captions", { ...(theme.captions ?? {}), styles: nextStyles });
  }
  function updateStyle(nextStyle: Record<string, any>) {
    setStyles({ ...styles, [activeId]: nextStyle });
  }
  function addCaptionStyle() {
    if (styles.default) return;
    // Mirrors core CaptionStyle::default(): no frame until explicitly added.
    setStyles({
      ...styles,
      default: {
        font: "dialogue",
        size: 32,
        color: "#ffffff",
        letter_spacing: 0,
        line_spacing: 0,
        position: { x: 0.5, y: 0.5 },
        max_width: 0.8,
        max_height: 0.4,
        align: "center",
      },
    });
    setSelectedStyle("default");
  }
  function defaultFrame(): Record<string, any> {
    return {
      image: null,
      mode: "nine_slice",
      slice: { left: 24, right: 24, top: 24, bottom: 24, scale: 1 },
      padding: { left: 48, top: 28, right: 48, bottom: 28 },
      opacity: 0,
      color: null,
    };
  }
  return (
    <div className="theme-group" data-testid="hotspot-theme-extras">
      <span className="theme-subtitle">{t("hotspots.themeTitle")}</span>
      <label className="theme-field" data-theme-path="hotspots.examine_camera_return_transition">
        <span>{t("hotspots.examineCameraReturn")}</span>
        <div className="theme-control">
          <select
            aria-label={t("hotspots.examineCameraReturn")}
            value={examineReturn}
            onChange={(event) => onChange("hotspots.examine_camera_return_transition", event.target.value)}
          >
            <option value="none">{t("hotspots.examineReturnNone")}</option>
            <option value="slide">{t("hotspots.examineReturnSlide")}</option>
          </select>
        </div>
      </label>
      <label className="theme-field" data-theme-path="hotspots.dialogue">
        <span>{t("hotspots.dialogueTheme")}</span>
        <div className="theme-control">
          <select
            aria-label={t("hotspots.dialogueTheme")}
            value={hotspots.dialogue ?? "hidden"}
            onChange={(event) => onChange("hotspots.dialogue", event.target.value)}
          >
            <option value="hidden">{t("hotspots.dialogueHidden")}</option>
            <option value="keep">{t("hotspots.dialogueKeep")}</option>
          </select>
        </div>
      </label>
      <span className="theme-subtitle">{t("hotspots.navArrows")}</span>
      <div className="row">
        {(["left", "right", "up", "down"] as const).map((side) => {
          const arrows = (hotspots.nav_arrows ?? {}) as Record<string, any>;
          const present = arrows[side] != null;
          return (
            <button
              key={side}
              type="button"
              className="small"
              aria-label={t("hotspots.navArrowToggle", { side })}
              onClick={() => {
                const next = { ...arrows };
                if (present) delete next[side];
                else next[side] = { position: { x: side === "left" ? 0.06 : side === "right" ? 0.94 : 0.5, y: side === "up" ? 0.08 : side === "down" ? 0.92 : 0.5 }, size: 48, opacity: 1, visible: "auto", image: null };
                onChange("hotspots", { ...(theme.hotspots ?? {}), nav_arrows: next });
              }}
            >
              {present ? "✓ " : "+ "}{side}
            </button>
          );
        })}
      </div>
      <span className="theme-subtitle">{t("hotspots.captionStyles")}</span>
      <div className="row">
        <label className="theme-field">
          <span>{t("hotspots.captionStyle")}</span>
          <div className="theme-control">
            <select
              aria-label={t("hotspots.captionStyle")}
              value={activeId}
              disabled={styleIds.length === 0}
              onChange={(event) => setSelectedStyle(event.target.value)}
            >
              {styleIds.length === 0 && <option value="default">{t("common.none")}</option>}
              {styleIds.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
          </div>
        </label>
        {!styles.default && (
          <button type="button" className="small" onClick={addCaptionStyle}>{t("hotspots.addCaptionStyle")}</button>
        )}
      </div>
      {activeStyle && (
        <div className="theme-subgroup" data-theme-path={`captions.styles.${activeId}`}>
          {!activeStyle.frame ? (
            <button
              type="button"
              className="small"
              onClick={() => updateStyle({ ...activeStyle, frame: defaultFrame() })}
            >
              {t("hotspots.addCaptionFrame")}
            </button>
          ) : (
            <>
              <AssetPicker
                label={t("hotspots.captionFrameImage")}
                kind="image"
                assets={assets}
                value={activeStyle.frame.image ?? null}
                field={`captions.styles.${activeId}.frame.image`}
                allowEmpty
                onChange={(image) => {
                  if (image) {
                    updateStyle({ ...activeStyle, frame: { ...(activeStyle.frame ?? defaultFrame()), image } });
                  } else {
                    const next = { ...activeStyle };
                    delete next.frame;
                    updateStyle(next);
                  }
                }}
              />
              <label className="theme-field">
                <span>{t("hotspots.captionFrameMode")}</span>
                <div className="theme-control">
                  <select
                    aria-label={t("hotspots.captionFrameMode")}
                    value={activeStyle.frame.mode ?? "nine_slice"}
                    onChange={(event) => updateStyle({
                      ...activeStyle,
                      frame: { ...activeStyle.frame, mode: event.target.value },
                    })}
                  >
                    <option value="nine_slice">nine_slice</option>
                    <option value="fit">fit</option>
                    <option value="stretch">stretch</option>
                  </select>
                  <button
                    type="button"
                    className="small"
                    onClick={() => {
                      const next = { ...activeStyle };
                      delete next.frame;
                      updateStyle(next);
                    }}
                  >
                    {t("common.remove")}
                  </button>
                </div>
              </label>
            </>
          )}
        </div>
      )}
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
        <span>{t("theme.typewriterSound")}</span>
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
            {t("common.reset")}
          </button>
        </div>
      </label>
      {value && (
        <>
          <AssetControl
            label={t("theme.soundFile")}
            kind="audio"
            value={value.path || null}
            assets={assets}
            onChange={(path) => onChange({ ...value, path: path ?? "" })}
            onReset={() => onChange({ ...value, path: "" })}
          />
          <label className="theme-field">
            <span>{t("theme.volume")}</span>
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
            <span>{t("theme.everyChars")}</span>
            <input
              type="number"
              min={1}
              max={50}
              value={value.every_chars}
              onChange={(event) => onChange({ ...value, every_chars: Number(event.target.value) })}
            />
          </label>
          <label className="theme-field">
            <span>{t("theme.minInterval")}</span>
            <div className="theme-slider">
              <input
                type="range"
                min={0}
                max={1000}
                step={10}
                value={value.min_interval_ms}
                onChange={(event) =>
                  onChange({ ...value, min_interval_ms: Number(event.target.value) })
                }
              />
              <input
                type="number"
                min={0}
                max={1000}
                step={10}
                value={value.min_interval_ms}
                onChange={(event) =>
                  onChange({ ...value, min_interval_ms: Number(event.target.value) })
                }
              />
            </div>
          </label>
        </>
      )}
    </div>
  );
}

const TITLE_ACTIONS = ["new_game", "continue", "load", "settings", "quit"];
const QUICK_ACTIONS = ["back", "backlog", "skip", "auto", "save", "load", "quicksave", "quickload", "settings", "show_hotspots", "hint"];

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
                {themeWord(action)}
              </option>
            ))}
          </select>
          <input
            placeholder={t("theme.defaultLabel")}
            value={item.label ?? ""}
            onChange={(event) => update(index, { ...item, label: event.target.value || null })}
          />
          <label className="checkbox">
            <input
              type="checkbox"
              checked={item.show}
              onChange={(event) => update(index, { ...item, show: event.target.checked })}
            />
            {t("theme.show")}
          </label>
          <button
            className="icon"
            title={t("theme.moveUp")}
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
            title={t("common.remove")}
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
          {t("theme.addButton")}
        </button>
        <button className="small" onClick={() => ctx.reset(path)}>
          {t("theme.resetList")}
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
  const quickLabels = ["back", "backlog", "skip", "auto", "save", "load", "quicksave", "quickload", "settings"].map(themeWord);
  const showTitle = mode === "title";
  const showChoices = mode === "choices";
  const showMenu = mode === "menus" || mode === "controls" || mode === "saves";

  return (
    <section className="panel theme-preview">
      <div className="row spread">
        <h3>{t("theme.livePreview")}</h3>
        <span className="muted">{t("theme.previewDelay")}</span>
      </div>
      {showTitle && (
        <div className="preview-title" style={{ backgroundColor: theme.title?.background_color ?? "#0a0e1a" }}>
          <div style={{ color: titleStyle.color, fontSize: `${(titleStyle.size ?? 64) / 3}px` }}>{title}</div>
          <div style={{ color: subtitleStyle.color, fontSize: `${(subtitleStyle.size ?? 24) / 2}px` }}>{subtitle}</div>
        </div>
      )}
      {showChoices && (
        <div className="preview-choices">
          {[t("theme.previewChoice1"), t("theme.previewChoice2")].map((choice) => (
            <div key={choice} style={{ borderColor: theme.choices?.button?.normal?.border?.color }}>
              {choice}
            </div>
          ))}
        </div>
      )}
      {showMenu && (
        <div className="preview-menu">
          <h4 style={{ color: theme.menus?.heading?.color }}>{theme.strings?.headings?.pause ?? t("theme.previewPaused")}</h4>
          <label className="checkbox">
            <input type="checkbox" checked={false} readOnly /> {theme.strings?.settings?.skip_unread ?? t("theme.previewSkipUnread")}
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
            <div style={{ color: name.color ?? "#96beff", fontSize: `${(name.size ?? 28) / 2}px` }}>{t("theme.previewSampleName")}</div>
            <div style={{ color: text.color ?? "#ffffff", fontSize: `${(text.size ?? 30) / 2}px` }}>
              {t("theme.previewSampleLine")}
            </div>
            <div className="preview-quick">
              {quickLabels.map((label) => (
                <span key={label}>{label}</span>
              ))}
            </div>
          </div>
          <p className="muted">
            {t("theme.previewBox", { width: Math.round((layout.width ?? 0) ? Number(layout.width) : Number(theme.screen?.base_width ?? 1280)), height: layout.height ?? 250 })}
          </p>
        </>
      )}
    </section>
  );
}
