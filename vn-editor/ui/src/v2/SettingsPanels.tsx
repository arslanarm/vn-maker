import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { AssetEntry, Theme } from "../api/types";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import type { Setting, Text } from "../theme/settingsCatalog";
import { shownValue, storedValue } from "../theme/settingsCatalog";
import { getLocale } from "../i18n";
import { emptyScreens } from "../project/screens";
import { defaultAt } from "../theme/defaults";
import { getValueAtPath } from "../theme/themeEdit";
import {
  allSettingsForOwner,
  inspectorOwnerLabel,
  inspectorRows,
  materializePath,
  searchSettings,
  settingChanged,
  settingHint,
  settingHintRange,
  settingLabel,
  shownSettingValue,
  updateSettingDocument,
} from "../theme/inspector";
import {
  ControlRow,
  FreePlacePad,
  InsetSides,
  NinePointPad,
  NumberField,
  Segments,
  SliderNumber,
  Stepper,
  Swatch,
  Switch,
} from "./controls";
import { AssetPicker } from "../components/AssetPicker";

type Doc = Theme | Screens;

function firstStoryLine(project: Project | null | undefined): string {
  let found = "";
  const walk = (value: unknown) => {
    if (found || !value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const record = value as Record<string, unknown>;
    if ((record.type === "say" || record.type === "line" || record.type === "dialogue") && typeof record.text === "string" && record.text.trim()) {
      found = record.text.replace(/\{[^}]*\}/g, "").trim();
      return;
    }
    Object.values(record).forEach(walk);
  };
  walk(project);
  return found || "The quick brown fox jumps over the lazy dog. 0123456789";
}

function missingGlyphs(sample: string, family: string): string[] {
  if (typeof document === "undefined") return [];
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return [];
    const unique = [...new Set([...sample].filter((c) => c.trim()))];
    ctx.font = `32px ${family}`;
    const tofu = ctx.measureText("\uE000").width;
    const missing: string[] = [];
    for (const ch of unique) {
      const width = ctx.measureText(ch).width;
      if (width <= 0 || (tofu > 0 && Math.abs(width - tofu) < 0.01)) missing.push(ch);
    }
    return missing;
  } catch {
    return [];
  }
}

function familyFor(option: string): string {
  if (option === "serif") return "Georgia, 'Times New Roman', serif";
  if (option === "sans") return "system-ui, Arial, sans-serif";
  if (option === "mono") return "ui-monospace, Consolas, monospace";
  return `'${option.replace(/'/g, "")}', Georgia, serif`;
}

export function FontPicker({
  value,
  options,
  onChange,
  sample,
}: {
  value: string;
  options: Record<string, Text>;
  onChange: (next: string) => void;
  sample: string;
}) {
  const ru = getLocale() === "ru";
  const families = Object.keys(options);
  return (
    <div className="v2-font-picker" data-testid="font-picker">
      {families.map((key) => {
        const family = familyFor(key);
        const missing = missingGlyphs(sample, family);
        const active = value === key;
        return (
          <button
            key={key}
            type="button"
            className={active ? "v2-font-choice active" : "v2-font-choice"}
            aria-pressed={active}
            data-font-option={key}
            onClick={() => onChange(key)}
          >
            <b>{ru ? options[key].ru : options[key].en}</b>
            <span className="v2-font-sample" style={{ fontFamily: family }} data-testid={`font-sample-${key}`}>
              {sample}
            </span>
            <em className="v2-font-check" data-missing-count={missing.length}>
              {missing.length === 0
                ? (ru ? "Все буквы есть" : "All letters available")
                : `${ru ? "Нет букв" : "Missing letters"}: ${missing.join(" ")}`}
            </em>
          </button>
        );
      })}
      {families.length === 0 && <p className="muted">{ru ? "Нет шрифтов" : "No fonts"}</p>}
    </div>
  );
}

function assetKind(setting: Setting): "image" | "audio" {
  return /sound|audio|music|click|hover/.test(setting.path) ? "audio" : "image";
}

export function SettingControl({
  setting,
  shown,
  onChange,
  assets,
  ru,
  sample,
}: {
  setting: Setting;
  shown: unknown;
  onChange: (next: unknown) => void;
  assets: AssetEntry[];
  ru: boolean;
  sample: string;
}) {
  const label = settingLabel(setting, ru);
  const control = setting.control;
  const num = typeof shown === "number" ? shown : Number(shown ?? 0);
  const min = shownValue(setting.show, setting.min ?? 0);
  const max = shownValue(setting.show, setting.max ?? (num + 100));
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const unit = setting.unit ? (ru ? setting.unit.ru : setting.unit.en) : setting.show === "percent" || setting.show === "see_through" ? "%" : "";
  const opts = setting.options ?? {};
  const optionKeys = Object.keys(opts);

  if (control === "switch" || typeof shown === "boolean") {
    return <Switch checked={Boolean(shown)} label={label} onChange={onChange} />;
  }
  if (control === "border" && typeof shown === "number") {
    return <SliderNumber value={num} min={lo} max={hi} step={Number.isInteger(num) ? 1 : 0.01} unit={unit} label={label} onChange={onChange} />;
  }
  if (control === "color" || control === "border") {
    const value = typeof shown === "string" && shown ? shown : "#000000";
    return <Swatch value={value} label={label} onChange={onChange} />;
  }
  if (control === "slider" || control === "time") {
    const step = control === "time" || setting.show === "seconds" ? 0.05 : (setting.max ?? 1) <= 1 ? 0.01 : 1;
    return <SliderNumber value={num} min={lo} max={hi} step={step} unit={unit} label={label} onChange={onChange} />;
  }
  if (control === "stepper") {
    return <Stepper value={num} min={lo} max={hi} step={1} unit={unit} label={label} onChange={onChange} />;
  }
  if (control === "number") {
    return <NumberField value={num} min={lo} max={hi} step={Number.isInteger(num) ? 1 : 0.01} label={label} onChange={onChange} />;
  }
  if (control === "segments" && optionKeys.length > 0) {
    if (optionKeys.length <= 4) {
      return (
        <Segments
          value={String(shown ?? optionKeys[0])}
          label={label}
          options={optionKeys.map((key) => ({ value: key, label: ru ? opts[key].ru : opts[key].en }))}
          onChange={onChange}
        />
      );
    }
    return (
      <select className="v2-field" aria-label={label} value={String(shown ?? "")} onChange={(e) => onChange(e.target.value)}>
        {optionKeys.map((key) => (
          <option key={key} value={key}>{ru ? opts[key].ru : opts[key].en}</option>
        ))}
      </select>
    );
  }
  if ((control === "list" || control === "order" || control === "condition" || control === "pace") && optionKeys.length > 0) {
    return (
      <select className="v2-field" aria-label={label} value={String(shown ?? "")} onChange={(e) => onChange(e.target.value)}>
        {!optionKeys.includes(String(shown ?? "")) && <option value={String(shown ?? "")}>{String(shown ?? "")}</option>}
        {optionKeys.map((key) => (
          <option key={key} value={key}>{ru ? opts[key].ru : opts[key].en}</option>
        ))}
      </select>
    );
  }
  if (control === "anchor") {
    const value = String(shown ?? optionKeys[0] ?? "center").replace(/_/g, "-");
    return <NinePointPad value={value as any} label={label} onChange={(next) => onChange(next.replace(/-/g, "_"))} />;
  }
  if (control === "font") {
    if (optionKeys.length > 0) {
      return <FontPicker value={String(shown ?? optionKeys[0])} options={opts} sample={sample} onChange={onChange} />;
    }
    return <input className="v2-field" aria-label={label} value={String(shown ?? "")} onChange={(e) => onChange(e.target.value)} />;
  }
  if (control === "asset") {
    return (
      <AssetPicker
        label={label}
        kind={assetKind(setting)}
        assets={assets}
        value={typeof shown === "string" ? shown : null}
        onChange={onChange}
        hideLabel
        allowEmpty
      />
    );
  }
  if (control === "inset" && shown && typeof shown === "object") {
    return <InsetSides value={shown as any} label={label} onChange={onChange} />;
  }
  if (control === "place" && shown && typeof shown === "object") {
    const point = shown as { x: number; y: number };
    if (setting.show === "percent") return <FreePlacePad value={point} label={label} onChange={onChange} />;
    return (
      <span className="v2-field-unit">
        <NumberField label={`${label} X`} value={point.x ?? 0} min={setting.min ?? -10000} max={setting.max ?? 10000} step={1} onChange={(x) => onChange({ ...point, x })} />
        <NumberField label={`${label} Y`} value={point.y ?? 0} min={setting.min ?? -10000} max={setting.max ?? 10000} step={1} onChange={(y) => onChange({ ...point, y })} />
        {unit && <em>{unit}</em>}
      </span>
    );
  }
  return (
    <input
      className="v2-field"
      aria-label={label}
      value={String(shown ?? "")}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function rowLabel(rowSettings: Setting[], ru: boolean): string {
  const label = settingLabel(rowSettings[0], ru);
  if (rowSettings.length > 1 && rowSettings[0].control === "inset") {
    return label.replace(/[,\s]+(left|top|right|bottom|слева|сверху|справа|снизу).*$/i, "").trim() || label;
  }
  return label;
}

export function SettingRow({
  rowSettings,
  document,
  isScreens,
  assets,
  ru,
  sample,
  onChange,
  onReset,
  showHint,
  onFocusPath,
  testId,
}: {
  rowSettings: Setting[];
  document: Doc;
  isScreens: boolean;
  assets: AssetEntry[];
  ru: boolean;
  sample: string;
  onChange: (next: Doc) => void;
  onReset: (paths: string[]) => void;
  showHint?: boolean;
  onFocusPath?: (path: string | null, kind: "theme" | "screens") => void;
  testId?: string;
}) {
  const first = rowSettings[0];
  const kind = first.file === "screens" ? "screens" : "theme";
  const joined = rowSettings.length > 1 ? first.join : undefined;
  const joinedPath = joined ? materializePath(joined, document) : null;
  const joinedValue = joinedPath ? getValueAtPath(document, joinedPath) : undefined;
  const rowKey = joined ?? first.path;
  const changed = rowSettings.some((setting) => settingChanged(document, setting));
  const focusPath = joinedPath ?? materializePath(first.path, document);
  const hint = {
    title: rowLabel(rowSettings, ru),
    text: settingHint(first, ru),
    range: settingHintRange(first, ru),
  };
  const controls: ReactNode = (() => {
    if (joined && joinedValue && typeof joinedValue === "object" && rowSettings.every((s) => s.control === "inset")) {
      const setting = { ...first, control: "inset" as const, path: joined, show: undefined, unit: first.unit };
      return (
        <SettingControl
          setting={setting}
          shown={joinedValue}
          assets={assets}
          ru={ru}
          sample={sample}
          onChange={(next) => onChange(updateSettingDocument(document, setting, next, isScreens))}
        />
      );
    }
    if (joined && joinedValue && typeof joinedValue === "object" && rowSettings.every((s) => s.control === "place")) {
      const setting = { ...first, control: "place" as const, path: joined, show: first.show, unit: first.unit, min: first.min, max: first.max };
      const shown = first.show === "percent"
        ? { x: shownValue("percent", (joinedValue as any).x ?? 0), y: shownValue("percent", (joinedValue as any).y ?? 0) }
        : (joinedValue as { x: number; y: number });
      return (
        <SettingControl
          setting={setting}
          shown={shown}
          assets={assets}
          ru={ru}
          sample={sample}
          onChange={(next) => {
            const stored = first.show === "percent" && next && typeof next === "object"
              ? { x: storedValue("percent", (next as any).x ?? 0), y: storedValue("percent", (next as any).y ?? 0) }
              : next;
            onChange(updateSettingDocument(document, setting, stored, isScreens));
          }}
        />
      );
    }
    return rowSettings.map((setting) => {
      const actualPath = materializePath(setting.path, document);
      const current = getValueAtPath(document, actualPath);
      const resolvedShown = typeof current === "number" ? shownValue(setting.show, current) : current ?? shownSettingValue(document, setting);
      return (
        <SettingControl
          key={setting.path}
          setting={setting}
          shown={resolvedShown}
          assets={assets}
          ru={ru}
          sample={sample}
          onChange={(next) => onChange(updateSettingDocument(document, setting, next, isScreens))}
        />
      );
    });
  })();

  return (
    <div
      className={`v2-setting-row${changed ? " changed" : ""}`}
      data-setting-path={rowKey}
      data-testid={testId}
      onPointerEnter={() => onFocusPath?.(focusPath, kind)}
      onFocus={() => onFocusPath?.(focusPath, kind)}
      onPointerLeave={() => onFocusPath?.(null, kind)}
    >
      <ControlRow
        label={rowLabel(rowSettings, ru)}
        changed={changed}
        scope="all"
        onReset={() => onReset(rowSettings.map((setting) => materializePath(setting.path, document)))}
        resetLabel={ru ? "Сбросить" : "Reset"}
        hint={hint}
        twoLine
      >
        {controls}
      </ControlRow>
      {showHint && (
        <p className="v2-setting-hint">
          {hint.text}
          {hint.range && <em>{hint.range}</em>}
        </p>
      )}
    </div>
  );
}

export function InspectorPanel({
  theme,
  screens,
  assets,
  project,
  owner,
  onTheme,
  onScreens,
}: {
  theme: Theme;
  screens: Screens | null;
  assets: AssetEntry[];
  project: Project | null;
  owner: string;
  onTheme: (next: Theme) => void;
  onScreens: (next: Screens) => void;
}) {
  const ru = getLocale() === "ru";
  const sample = useMemo(() => firstStoryLine(project), [project]);
  const rows = useMemo(() => inspectorRows(owner), [owner]);
  const currentScreens = screens ?? emptyScreens();
  const focus = (path: string | null, kind: "theme" | "screens") => {
    window.dispatchEvent(new CustomEvent("vn-visual-focus-path", { detail: path ? { kind, path } : null }));
  };
  return (
    <section className="v2-inspector" data-testid="v2-inspector" data-owner={owner}>
      <header className="v2-panel-head">
        <h3>{inspectorOwnerLabel(owner, ru)}</h3>
        <span className="v2-scope-note">{ru ? "Меняет все сцены" : "Changes every scene"}</span>
      </header>
      {rows.length === 0 ? (
        <p className="muted">{ru ? "У этого элемента нет основных настроек." : "This element has no main settings."}</p>
      ) : (
        rows.map((row) => {
          const isScreens = row.settings[0].file === "screens";
          return (
            <SettingRow
              key={row.key}
              testId={`inspector-setting-${row.key}`}
              rowSettings={row.settings}
              document={isScreens ? currentScreens : theme}
              isScreens={isScreens}
              assets={assets}
              ru={ru}
              sample={sample}
              onChange={(next) => (isScreens ? onScreens(next as Screens) : onTheme(next as Theme))}
              onReset={(paths) => {
                if (isScreens) {
                  let next: any = currentScreens;
                  for (const path of paths) {
                    const def = getValueAtPath(emptyScreens(), path);
                    if (def !== undefined) next = updateSettingDocument(next, { ...row.settings[0], path }, def, true);
                  }
                  onScreens(next);
                } else {
                  let next: any = theme;
                  for (const path of paths) {
                    next = updateSettingDocument(next, { ...row.settings[0], path, show: undefined }, defaultAt(path), false);
                  }
                  onTheme(next);
                }
              }}
              onFocusPath={focus}
            />
          );
        })
      )}
    </section>
  );
}

export function AllSettingsPanel({
  theme,
  screens,
  assets,
  project,
  owner,
  onTheme,
  onScreens,
  search,
}: {
  theme: Theme;
  screens: Screens | null;
  assets: AssetEntry[];
  project: Project | null;
  owner: string;
  onTheme: (next: Theme) => void;
  onScreens: (next: Screens) => void;
  search?: string;
}) {
  const ru = getLocale() === "ru";
  const sample = useMemo(() => firstStoryLine(project), [project]);
  const [query, setQuery] = useState(search ?? "");
  useEffect(() => setQuery(search ?? ""), [search]);
  const results = useMemo(() => (query.trim() ? searchSettings(query, ru) : allSettingsForOwner(owner)), [query, owner, ru]);
  const currentScreens = screens ?? emptyScreens();
  const focus = (path: string | null, kind: "theme" | "screens") => {
    window.dispatchEvent(new CustomEvent("vn-visual-focus-path", { detail: path ? { kind, path } : null }));
  };
  return (
    <section className="v2-all-settings" data-testid="v2-all-settings">
      <header className="v2-panel-head">
        <h3>{ru ? "Все настройки" : "All settings"}</h3>
        <span className="v2-scope-note">{ru ? "Только выбранный элемент" : "Selected element only"}</span>
      </header>
      <input
        className="v2-field v2-all-search"
        data-testid="all-settings-search"
        type="search"
        placeholder={ru ? "Поиск: поля, прозрачность…" : "Search: margin, transparency…"}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {query.trim() && results.length === 0 && (
        <p className="muted" data-testid="all-settings-empty">{ru ? "Ничего не найдено" : "Nothing found"}</p>
      )}
      <div className="v2-all-list">
        {results.map((setting) => {
          const isScreens = setting.file === "screens";
          const ownerLabel = setting.owner ? inspectorOwnerLabel(setting.owner, ru) : setting.area ?? "";
          return (
            <div key={`${setting.file}:${setting.path}`} className={`v2-all-row${setting.inactive ? " v2-inactive" : ""}`} data-testid={`all-setting-${setting.path}`} data-all-owner={setting.owner ?? ""}>
              {query.trim() && <span className="v2-all-owner">{ownerLabel}</span>}
              <SettingRow
                rowSettings={[setting]}
                document={isScreens ? currentScreens : theme}
                isScreens={isScreens}
                assets={assets}
                ru={ru}
                sample={sample}
                showHint
                onChange={(next) => (isScreens ? onScreens(next as Screens) : onTheme(next as Theme))}
                onReset={(paths) => {
                  if (isScreens) {
                    let next: any = currentScreens;
                    for (const path of paths) {
                      const def = getValueAtPath(emptyScreens(), path);
                      if (def !== undefined) next = updateSettingDocument(next, { ...setting, path }, def, true);
                    }
                    onScreens(next);
                  } else {
                    const path = materializePath(setting.path, theme);
                    onTheme(updateSettingDocument(theme, { ...setting, show: undefined, path }, defaultAt(path), false) as Theme);
                  }
                }}
                onFocusPath={focus}
              />
              {setting.inactive && <p className="v2-inactive-note">{ru ? setting.inactive.ru : setting.inactive.en}</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
