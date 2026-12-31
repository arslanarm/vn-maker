import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { askConfirm } from "../confirm";
import type { AssetEntry, Theme } from "../api/types";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import type { Setting, Text } from "../theme/settingsCatalog";
import { settingFor, shownValue } from "../theme/settingsCatalog";
import { settingScope, settingScopeLabel } from "../theme/settingScope";
import { EMPTY_ALIGN_PATH, LIST_SLOT_PATHS, SLOT_LAYOUT_PATH, isSlotOwner, slotsHavePages, slotsShowList, withListRows } from "../theme/saveSlots";
import { getLocale, t } from "../i18n";
import { emptyScreens } from "../project/screens";
import {
  creditsEntryCount,
  creditsFocusPath,
  creditsFromPath,
  creditsPartOfOwner,
  helpRowFocusPath,
  helpRowFromPath,
  helpRowGroupTitle,
  helpRowIndex,
  helpSectionIndex,
  helpTabFromPath,
  helpTabGroupTitle,
  itemGroupTitle,
  splashEntryIndex,
  splashFocusPath,
  splashFromPath,
  type ItemKind,
} from "../scene/helpRow";
import { quickButtonFocusPath, quickButtonGroupTitle } from "../scene/quickBar";
import {
  isBuiltinOptionsTabKey,
  optionsTabCount,
  optionsTabDefaultKey,
  optionsTabFocusPath,
  optionsTabFromPath,
  optionsTabGroupTitle,
  optionsTabKeyWord,
  optionsTabWordPath,
} from "../scene/optionsTabs";
import { useFocusPathSender } from "../visual/focus-path";
import { defaultWordFor } from "../theme/defaultWord";
import { storedScreens, storedTheme } from "./storedNow";
import { resetPaths, settingsEditor } from "./settingsEdit";
import { defaultAt } from "../theme/defaults";
import { getValueAtPath, removeThemePaths, setValueAtPath } from "../theme/themeEdit";
import {
  allSettingsForFocus,
  allSettingsForOwner,
  foldInactiveSettingRows,
  inspectorFocusKey,
  inspectorOwnerLabel,
  inspectorRows,
  materializePath,
  numberedPart,
  ownerPatternMatches,
  searchSettings,
  settingShownOrFocused,
  settingChanged,
  settingHint,
  settingHintRange,
  settingLabel,
  settingOwnerText,
  absentSettingValue,
  anchorVariantsForSetting,
  padAnchorFromStored,
  storedAnchorFromPad,
  updateSettingDocument,
  type InspectorRow,
} from "../theme/inspector";
import { fontCodepoints, missingChars } from "../theme/fontCoverage";
import {
  ControlRow,
  FreePlacePad,
  HintLine,
  InsetSides,
  NinePointPad,
  NumberField,
  Segments,
  SliderNumber,
  Stepper,
  HexField,
  Swatch,
  Switch,
} from "./controls";
import { AssetPicker } from "../components/AssetPicker";
import { useEditor } from "../store";
import { askForFont, type AddFontRequest } from "../addFont";
import { assetDisplayName } from "../project/assetNames";
import { isThemeFontRole, knownFontLicence, roleFontPath, roleReach } from "../project/fontLicence";
import { setRoleFont } from "./roleFont";
import { effectiveAnchor, usualAnchorFor } from "../visual/geometry";
import { editShift, isShiftPath, shownShift, wholePixels } from "../visual/wholePixels";
import { assetCreditsEmpty } from "../project/assetCreditsScreen";
import type { Issue } from "../gen/Issue";
import { matchesIssueField, rowIssueMessage, rowIssues, type RowNumberShape } from "../problems/fieldIssues";
import { presentIssue } from "../problems/present";
import { DetailsFold } from "../components/DetailsFold";
import { DRAGGED, FREE_PLACE_PATH, QUICK_BAR_POSITION, quickBarPlaceOptions, quickBarPlaceShown } from "./quickBarPlace";
import {
  CAPTION_FRAME_TITLE,
  CaptionFrameControl,
  LIST_BLOCK_PATHS,
  ThemeListBlocks,
  captionFrameOwner,
  hasThemeListBlocks,
  isCaptionFramePath,
} from "./ThemeListBlocks";
import { closeWhenPageMoves, revealOnPage } from "../visual/pageScroll";

type Doc = Theme | Screens;

const STORED = { theme: storedTheme, screens: storedScreens };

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

type FontInfo = { family: string; covered: Set<number> | null; missing: string[] };

const NO_ASSETS: AssetEntry[] = [];

/** The role's own font file, not the one it takes from the lines. */
function ownFontPath(theme: Theme, role: string): string | null {
  const path = theme?.fonts?.[role]?.path;
  return typeof path === "string" && path ? path : null;
}

function FontChoice({
  option,
  label,
  active,
  sample,
  info,
  builtIn,
  onPick,
}: {
  option: string;
  label: string;
  active: boolean;
  sample: string;
  info: FontInfo;
  builtIn: boolean;
  onPick: () => void;
}) {
  const ru = getLocale() === "ru";
  let letters = "";
  if (builtIn) letters = t("fontMenu.builtIn");
  else if (info.covered) {
    letters = info.missing.length === 0
      ? (ru ? "Все буквы есть" : "All letters available")
      : `${ru ? "Нет букв" : "Missing letters"}: ${info.missing.join(" ")}`;
  }
  return (
    <button type="button" className={`v2-font-choice${active ? " active" : ""}`} aria-pressed={active} data-font-option={option} onClick={onPick}>
      <span className="v2-font-sample" style={{ fontFamily: info.family }} data-testid={`font-sample-${option}`}>
        {sample}
      </span>
      <span className="v2-font-meta">
        <b>{label}</b>
        {letters !== label && <em className="v2-font-check" data-missing-count={info.missing.length}>{letters}</em>}
      </span>
    </button>
  );
}

/** Close to the player's own font, which is one for every role. */
const BUILT_IN_FAMILY = "'Noto Sans', 'DejaVu Sans', sans-serif";

export function FontPicker({
  value,
  options,
  onChange,
  sample,
  theme,
  defaultRole,
}: {
  value: string;
  options: Record<string, Text>;
  onChange: (next: string) => void;
  sample: string;
  theme: Theme;
  defaultRole?: string;
}) {
  const ru = getLocale() === "ru";
  const api = useEditor((state) => state.api);
  const roles = useMemo(() => Object.keys(options), [options]);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const [fonts, setFonts] = useState<Record<string, FontInfo>>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = value || defaultRole || roles[0] || "dialogue";
  const assets = useEditor((state) => state.snapshot?.assets ?? NO_ASSETS);

  const applied = isThemeFontRole(active) ? active : null;
  const ownPath = applied ? ownFontPath(theme, applied) : null;
  const projectFonts = useMemo(() => {
    const paths = assets.filter((asset) => asset.kind === "font").map((asset) => asset.path);
    return ownPath && !paths.includes(ownPath) ? [ownPath, ...paths] : paths;
  }, [assets, ownPath]);

  // A long list opens at the font in use, not with it under the edge.
  useEffect(() => {
    if (!open) return;
    const used = menuRef.current?.querySelectorAll<HTMLElement>(".v2-font-choice.active");
    used?.[used.length - 1]?.scrollIntoView({ block: "nearest" });
  }, [open]);

  // Every font the menu shows, by its file, only while the menu is open.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const faces: FontFace[] = [];
    const rolePaths = roles.map((role) => roleFontPath(theme, role)).filter((path): path is string => Boolean(path));
    for (const path of new Set([...rolePaths, ...projectFonts])) {
      void (async () => {
        try {
          const buffer = await api.fontFile(path);
          const covered = fontCodepoints(buffer);
          const family = `v2font-${path.replace(/[^\p{L}\p{N}]+/gu, "_")}`;
          if (typeof FontFace !== "undefined") {
            try {
              const face = await new FontFace(family, buffer).load();
              if (cancelled) return;
              document.fonts.add(face);
              faces.push(face);
            } catch {
              // still use the parsed coverage; browser may fall back to a system face
            }
          }
          if (!cancelled) setFonts((now) => ({ ...now, [path]: { family: `'${family}', ${BUILT_IN_FAMILY}`, covered, missing: missingChars(sample, covered) } }));
        } catch {
          // The sample stays in the editor's own font.
        }
      })();
    }
    return () => {
      cancelled = true;
      faces.forEach((face) => document.fonts.delete(face));
      setFonts({});
    };
  }, [api, open, projectFonts, roles, sample, theme]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    const still = closeWhenPageMoves(buttonRef.current, () => { setOpen(false); buttonRef.current?.focus({ preventScroll: true }); });
    return () => {
      still();
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const shortLabels: Record<string, [string, string]> = {
    dialogue: ["Dialogue", "Реплики"],
    name: ["Name", "Имена"],
    ui: ["Menu", "Меню"],
  };
  const short = shortLabels[active];
  const selectedText = short ? (ru ? short[1] : short[0]) : options[active] ? (ru ? options[active].ru : options[active].en) : active;

  const inherited = applied && applied !== "dialogue" ? roleFontPath(theme, "dialogue") : null;
  const shownFont = (path: string | null): { info: FontInfo; builtIn: boolean } => ({
    info: (path && fonts[path]) || { family: BUILT_IN_FAMILY, covered: null, missing: [] },
    builtIn: !path,
  });

  /** The window gives the focus back to what had it: the menu's button. */
  function openAddFont(request: AddFontRequest) {
    setOpen(false);
    buttonRef.current?.focus();
    askForFont(request);
  }

  function toggle() {
    const rect = buttonRef.current?.getBoundingClientRect();
    const panel = buttonRef.current?.closest(".v2-panel")?.getBoundingClientRect();
    if (rect) {
      setPos({
        left: Math.max(8, (panel?.left ?? rect.left) - 328),
        top: Math.max(8, Math.min(rect.top - 80, window.innerHeight - 568)),
      });
    }
    setOpen((current) => !current);
  }

  return (
    <span className="v2-font-control">
      <button
        ref={buttonRef}
        type="button"
        className="v2-font-button"
        data-testid="font-picker-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      >
        <span>{selectedText}</span>
        <i aria-hidden="true">▾</i>
      </button>
      {open &&
        createPortal(
          <div className="v2-font-menu" ref={menuRef} role="dialog" aria-label={ru ? "Выбор шрифта" : "Font picker"} data-testid="font-picker" style={pos}>
            <header>
              <b>{ru ? "Шрифт" : "Font"}</b>
              <button type="button" className="v2-font-close" aria-label={ru ? "Закрыть" : "Close"} onClick={() => setOpen(false)}>×</button>
            </header>
            {roles.map((role) => (
              <FontChoice
                key={role}
                option={role}
                label={options[role] ? (ru ? options[role].ru : options[role].en) : role}
                active={role === active}
                sample={sample}
                {...shownFont(roleFontPath(theme, role))}
                onPick={() => {
                  onChange(role);
                  setOpen(false);
                }}
              />
            ))}
            {applied && (
              <>
                <p className="v2-font-for" data-testid="font-menu-for">{t(`fontMenu.for.${roleReach(theme, applied)}`)}</p>
                <FontChoice
                  option="built-in"
                  label={inherited ? t("fontMenu.asLines") : t("fontMenu.builtIn")}
                  active={!ownPath}
                  sample={sample}
                  {...shownFont(inherited)}
                  onPick={() => {
                    if (ownPath) setRoleFont(applied, null);
                    setOpen(false);
                  }}
                />
                {projectFonts.map((path) => (
                  <FontChoice
                    key={path}
                    option={path}
                    label={assetDisplayName(path)}
                    active={path === ownPath}
                    sample={sample}
                    {...shownFont(path)}
                    onPick={() => {
                      setOpen(false);
                      if (path === ownPath) return;
                      const license = knownFontLicence(theme, assets, path);
                      if (license) setRoleFont(applied, { path, license });
                      else openAddFont({ role: applied, font: path });
                    }}
                  />
                ))}
                <button type="button" className="v2-font-add" data-testid="font-menu-add" onClick={() => openAddFont({ role: applied })}>
                  {t("addFont.menu")}
                </button>
              </>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}

export function OptionalColor({
  label,
  emptyLabel,
  emptyColor,
  value,
  onChange,
}: {
  label: string;
  emptyLabel: string;
  /** What the player draws for an empty value; absent means nothing is drawn. */
  emptyColor?: string;
  value: string | null;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const set = Boolean(value);
  return (
    <span className="v2-field-unit">
      <button
        type="button"
        className={set || emptyColor ? "v2-swatch" : "v2-swatch v2-swatch-empty"}
        aria-label={set ? label : `${label}: ${emptyLabel}`}
        onClick={() => input.current?.click()}
      >
        {set ? (
          <>
            <i style={{ background: value! }} />
          </>
        ) : (
          <>
            {emptyColor ? <i style={{ background: emptyColor }} aria-hidden="true" /> : <i className="v2-swatch-none" aria-hidden="true" />}
            <span>{emptyLabel}</span>
          </>
        )}
      </button>
      {set && <HexField value={value!} label={label} onChange={onChange} />}
      <input
        ref={input}
        type="color"
        aria-hidden="true"
        tabIndex={-1}
        value={value ?? emptyColor ?? "#000001"}
        style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }}
        onChange={(event) => {
          if (event.target.value) onChange(event.target.value);
        }}
      />
    </span>
  );
}

/** Font and licence files are picked from the project's own files, by name. */
function ProjectFileSelect({
  label,
  kind,
  assets,
  value,
  empty,
  ru,
  onChange,
}: {
  label: string;
  kind: "font" | "licence";
  assets: AssetEntry[];
  value: unknown;
  empty?: Text;
  ru: boolean;
  onChange: (next: string | null) => void;
}) {
  const current = typeof value === "string" && value ? value : "";
  const files = assets.filter((asset) => asset.kind === kind).map((asset) => asset.path);
  if (current && !files.includes(current)) files.unshift(current);
  const none = empty ? (ru ? empty.ru : empty.en) : ru ? "Нет" : "None";
  return (
    <select className="v2-field" aria-label={label} value={current} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">{none}</option>
      {files.map((path) => (
        <option key={path} value={path}>{path.split("/").pop()}</option>
      ))}
    </select>
  );
}

export function assetKind(setting: Pick<Setting, "path">): "image" | "audio" {
  if (/(?:^|[._])(?:image|icon|picture|background)$/.test(setting.path)) return "image";
  return /sound|audio|music|click|hover|\.asset$/.test(setting.path) ? "audio" : "image";
}

export function SettingControl({
  setting,
  shown,
  onChange,
  assets,
  ru,
  sample,
  theme,
  placeholder,
}: {
  setting: Setting;
  shown: unknown;
  onChange: (next: unknown) => void;
  assets: AssetEntry[];
  ru: boolean;
  sample: string;
  theme: Theme;
  /** Grey word an empty text field shows: the word the player draws for it. */
  placeholder?: string;
}) {
  const label = settingLabel(setting, ru);
  const control = setting.control;
  const selectedPlace = useEditor((store) => store.visualSelectedPlace);
  const isObject = Boolean(shown && typeof shown === "object");
  const borderWidth = control === "border" && setting.path.endsWith(".width");
  const [autoDraft, setAutoDraft] = useState<string | null>(null);
  const numericControl =
    ["slider", "number", "stepper", "time"].includes(control) ||
    borderWidth ||
    ((control === "inset" || control === "place") && !isObject);
  const num = typeof shown === "number" ? shown : Number(shown ?? 0);
  const min = shownValue(setting.show, setting.min ?? 0);
  const max = shownValue(setting.show, setting.max ?? (num + 100));
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const unit = setting.unit ? (ru ? setting.unit.ru : setting.unit.en) : setting.show === "percent" || setting.show === "see_through" ? "%" : setting.show === "seconds" ? (ru ? "с" : "s") : "";
  const opts = setting.options ?? {};
  const optionKeys = Object.keys(opts);
  const nullable = Boolean(setting.whenEmpty) && numericControl && !borderWidth;

  if (nullable && (shown === null || shown === undefined || autoDraft !== null)) {
    return (
      <span className="v2-field-unit">
        <input
          className="v2-field v2-number"
          type="number"
          aria-label={label}
          placeholder={ru ? "Авто" : "Auto"}
          value={autoDraft ?? ""}
          onFocus={() => setAutoDraft("")}
          onChange={(event) => {
            setAutoDraft(event.target.value);
            const typed = Number(event.target.value);
            if (event.target.value !== "" && Number.isFinite(typed)) onChange(isShiftPath(setting.path) ? wholePixels(typed) : typed);
          }}
          onBlur={() => setAutoDraft(null)}
        />
        {unit && <em>{unit}</em>}
      </span>
    );
  }
  if (control === "switch" || typeof shown === "boolean") {
    return <Switch checked={Boolean(shown)} label={label} onChange={onChange} />;
  }
  if (borderWidth) {
    return <SliderNumber value={num} min={lo} max={hi} step={Number.isInteger(num) ? 1 : 0.01} unit={unit} label={label} onChange={onChange} />;
  }
  if (numericControl) {
    const step = control === "time" || setting.show === "seconds" ? 0.05 : control === "stepper" ? 1 : (setting.max ?? 1) <= 1 || setting.show ? 0.01 : 1;
    if (control === "stepper") {
      return <Stepper value={num} min={lo} max={hi} step={1} unit={unit} label={label} onChange={onChange} />;
    }
    if (setting.control === "number" && setting.min === undefined && setting.max === undefined) {
      return <NumberField value={num} min={lo} max={hi} step={step} label={label} onChange={onChange} />;
    }
    return <SliderNumber value={num} min={lo} max={hi} step={step} unit={unit} label={label} onChange={onChange} />;
  }
  if (control === "color" || control === "border") {
    if (control === "color" && setting.whenEmpty) {
      const value = typeof shown === "string" && shown ? shown : null;
      const emptyLabel = ru ? setting.whenEmpty.ru : setting.whenEmpty.en;
      return (
        <OptionalColor
          label={label}
          emptyLabel={emptyLabel}
          emptyColor={(setting.emptyFrom ? (getValueAtPath(theme, setting.emptyFrom) as string | undefined) : undefined) ?? setting.emptyColor}
          value={value}
          onChange={onChange}
        />
      );
    }
    const value = typeof shown === "string" && shown ? shown : "#000000";
    return <Swatch value={value} label={label} onChange={onChange} hideValue={control === "border"} />;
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
    const variants = anchorVariantsForSetting(setting);
    // No saved anchor: the cell where the element sits, as a drag would write it (#6ht9abd8).
    const usual = usualAnchorFor(setting.path, selectedPlace);
    const value = padAnchorFromStored(effectiveAnchor(shown, usual, optionKeys[0] ?? "center"), variants);
    return <NinePointPad value={value as any} label={label} onChange={(next) => onChange(storedAnchorFromPad(next, variants))} />;
  }
  if (control === "font") {
    if (optionKeys.length > 0) {
      const defaultRole = setting.path.includes(".name") ? "name" : setting.path.startsWith("fonts.ui") ? "ui" : "dialogue";
      return <FontPicker value={String(shown ?? "")} options={opts} sample={sample} theme={theme} defaultRole={defaultRole} onChange={onChange} />;
    }
    if (setting.path.endsWith(".path")) {
      return <ProjectFileSelect label={label} kind="font" assets={assets} value={shown} empty={setting.whenEmpty} ru={ru} onChange={onChange} />;
    }
    return <input className="v2-field" aria-label={label} value={String(shown ?? "")} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
  }
  if (control === "asset" && setting.path.endsWith(".license")) {
    return <ProjectFileSelect label={label} kind="licence" assets={assets} value={shown} empty={{ en: "No file chosen", ru: "Файл не выбран" }} ru={ru} onChange={onChange} />;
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
  if (control === "inset" && isObject) {
    return <InsetSides value={shown as any} label={label} onChange={onChange} />;
  }
  if (control === "place" && isObject) {
    const point = shown as { x: number; y: number };
    if (setting.show === "percent") return <FreePlacePad value={point} label={label} onChange={onChange} />;
    // «Сдвиг» is whole pixels: shown rounded, an edit writes an integer, the
    // other axis keeps what was saved (#43fneev6).
    const whole = isShiftPath(setting.path);
    const visible = whole ? shownShift(point) : point;
    const edit = (axis: "x" | "y", typed: number) => onChange(whole ? editShift(point, axis, typed) : { ...point, [axis]: typed });
    return (
      <span className="v2-field-unit">
        <NumberField label={`${label} X`} value={visible.x ?? 0} min={setting.min ?? -10000} max={setting.max ?? 10000} step={1} onChange={(x) => edit("x", x)} />
        <NumberField label={`${label} Y`} value={visible.y ?? 0} min={setting.min ?? -10000} max={setting.max ?? 10000} step={1} onChange={(y) => edit("y", y)} />
        {unit && <em>{unit}</em>}
      </span>
    );
  }
  return <input className="v2-field" aria-label={label} value={String(shown ?? "")} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

const JOIN_LABELS: Record<string, [string, string]> = {
  border: ["Border", "Рамка"],
  outline: ["Outline", "Обводка"],
  underline: ["Line under the words", "Линия под словами"],
  padding: ["Space inside", "Поля внутри"],
  position: ["Place", "Место"],
  positioning: ["Place", "Место"],
  button_position: ["Place", "Место"],
  offset: ["Shift", "Сдвиг"],
  shadow: ["Shadow", "Тень"],
  slice: ["Edges kept", "Края картинки"],
  frame: ["Frame", "Рамка"],
};

function rowLabel(rowSettings: Setting[], ru: boolean): string {
  const first = rowSettings[0];
  const joined = rowSettings.length > 1 ? first.join : undefined;
  if (joined) {
    const last = joined.split(".").pop() ?? "";
    if (JOIN_LABELS[last]) return ru ? JOIN_LABELS[last][1] : JOIN_LABELS[last][0];
    const label = settingLabel(first, ru);
    return label.replace(/[,\s]+(left|top|right|bottom|слева|сверху|справа|снизу|color|colour|x|y|width|height).*$/i, "").trim() || label;
  }
  const path = first.path;
  if (path === "dialogue.box.image") return ru ? "Картинка" : "Picture";
  if (path.endsWith(".layer")) return ru ? "Слой" : "Layer";
  if (path === "dialogue.name.text.color") return ru ? "Цвет имени" : "Name colour";
  if (path === "dialogue.text.font") return ru ? "Шрифт" : "Font";
  if (path === "dialogue.text.size") return ru ? "Размер букв" : "Letter size";
  if (path === "dialogue.text.color") return ru ? "Цвет текста" : "Text colour";
  const label = settingLabel(first, ru);
  if (path.includes(".hover.")) {
    if (/^(colour|color|цвет)$/i.test(label)) return ru ? "Цвет при наведении" : "Colour when pointed at";
    if (/see-through|прозрачность/i.test(label)) return ru ? "Прозрачность при наведении" : "See-through when pointed at";
  }
  if (path.includes(".pressed.") && /^(colour|color|цвет)$/i.test(label)) return ru ? "Цвет при нажатии" : "Colour when pressed";
  if (path.includes(".disabled.") && /^(colour|color|цвет)$/i.test(label)) return ru ? "Цвет, когда недоступно" : "Colour when unavailable";
  return label;
}

function rowHint(rowSettings: Setting[], ru: boolean): string {
  const first = rowSettings[0];
  const joined = rowSettings.length > 1 ? first.join : undefined;
  if (joined && first.control === "inset") {
    if (joined.startsWith("dialogue.box.padding")) {
      return ru ? "Расстояние от края окна до слов" : "Gap between the edge of the box and the words";
    }
    return ru ? "Расстояние от края до содержимого" : "Gap between the edge and what is inside";
  }
  return settingHint(first, ru);
}

function rowPart(row: InspectorRow, owner: string, ru: boolean): string {
  if (owner === "game.dialogue.box") {
    if (row.key === "dialogue.text.font" || row.key === "dialogue.text.size" || row.key === "dialogue.text.color" || row.key === "dialogue.name.text.color") {
      return ru ? "Буквы" : "Letters";
    }
    if (row.key.startsWith("dialogue.box.layout") || row.key === "dialogue.box.padding") return ru ? "Место" : "Place";
    return ru ? "Вид" : "Look";
  }
  const part = row.settings[0]?.part;
  return part ? (ru ? part.ru : part.en) : moreLabel(ru);
}

/** The heading of settings that belong to no named part. */
function moreLabel(ru: boolean): string {
  return ru ? "Ещё" : "More";
}

function openScreensContentField(field: string) {
  useEditor.setState({ requestedScreensField: field, requestedThemeField: null });
  window.dispatchEvent(new CustomEvent("vn-open-screens-content", { detail: { field } }));
}

const NO_ISSUES: Issue[] = [];

/** An error at this setting: such a row shows even when hidden or folded. */
function settingHasError(
  setting: Setting,
  document: Doc,
  issues: Issue[],
  owner: string | null | undefined,
  pathHint: string | null | undefined,
): boolean {
  if (issues.length === 0) return false;
  const path = materializePath(setting.path, document, owner, pathHint);
  return rowIssues(issues, [path], setting.file === "screens" ? "screens" : "theme").some(
    (issue) => issue.severity === "error",
  );
}

/** A settings row's own problems: plain message + closed Details fold at the field. */
/** Unit text the row's control shows (same rule as `SettingControl`). */
function settingUnit(setting: Setting, ru: boolean): string {
  if (setting.unit) return ru ? setting.unit.ru : setting.unit.en;
  if (setting.show === "percent" || setting.show === "see_through") return "%";
  if (setting.show === "seconds") return ru ? "с" : "s";
  return "";
}

function SettingRowIssues({
  list,
  kind,
  shapeFor,
}: {
  list: Issue[];
  kind: "theme" | "screens";
  shapeFor: (issue: Issue) => RowNumberShape | null;
}) {
  if (list.length === 0) return null;
  const locale = getLocale();
  return (
    <div className={`v2-setting-issues ${kind}-issues`} data-testid="setting-issues">
      {list.map((issue, index) => {
        const presented = presentIssue(issue, locale);
        const fieldAttr = kind === "screens" ? { "data-screens-issue-field": issue.field } : { "data-theme-issue-field": issue.field };
        return (
          <div key={`${issue.field}-${issue.message}-${index}`} className="v2-setting-issue">
            <p
              className={issue.severity === "error" ? `error-text ${kind}-issue` : `muted ${kind}-warning ${kind}-issue`}
              role={issue.severity === "error" ? "alert" : undefined}
              {...fieldAttr}
            >
              {rowIssueMessage(issue, shapeFor(issue), locale, presentIssue)}
            </p>
            <DetailsFold details={presented.details} className="inline-details" />
          </div>
        );
      })}
    </div>
  );
}

function borderDefaults(_join: string) {
  return { color: "#000000", width: 0 };
}

export function SettingRow({
  rowSettings,
  document,
  isScreens,
  theme,
  assets,
  ru,
  sample,
  owner,
  onEdit,
  onReset,
  showHint,
  onFocusPath,
  testId,
  highlighted,
  pathHint,
}: {
  rowSettings: Setting[];
  document: Doc;
  isScreens: boolean;
  theme: Theme;
  assets: AssetEntry[];
  ru: boolean;
  sample: string;
  owner?: string | null;
  /** `change` gets the document as it is now in the store, not this render's
   * (#ywu3cd6a): a key right after Undo must not undo the Undo. */
  onEdit: (change: (now: Doc) => Doc) => void;
  onReset: (paths: string[]) => void;
  showHint?: boolean;
  onFocusPath?: (path: string | null, kind: "theme" | "screens") => void;
  testId?: string;
  highlighted?: boolean;
  pathHint?: string | null;
}) {
  const first = rowSettings[0];
  const kind = first.file === "screens" ? "screens" : "theme";
  const joined = rowSettings.length > 1 ? first.join : undefined;
  const joinedPath = joined ? materializePath(joined, document, owner, pathHint) : null;
  const joinedValue = joinedPath ? getValueAtPath(document, joinedPath) : undefined;
  const rowKey = joined ?? first.path;
  const optionsTabWord = !joined && !isScreens
    ? optionsTabWordPath(materializePath(first.path, document, owner, pathHint))
    : null;
  const optionsTabWordValue = optionsTabWord ? getValueAtPath(document, optionsTabWord.path) : undefined;
  const optionsTabWordBuiltin = Boolean(optionsTabWord && isBuiltinOptionsTabKey(optionsTabWordValue));
  const changed = optionsTabWord
    ? !optionsTabWordBuiltin
    : rowSettings.some((setting) => settingChanged(document, setting, owner, pathHint));
  const rowFocusPath = joinedPath ?? materializePath(first.path, document, owner, pathHint);
  const snapshotIssues = useEditor((state) => state.snapshot?.issues ?? NO_ISSUES);
  const issues = useMemo(
    () =>
      rowIssues(
        snapshotIssues,
        joinedPath ? [joinedPath] : rowSettings.map((setting) => materializePath(setting.path, document, owner, pathHint)),
        kind,
      ),
    [snapshotIssues, joinedPath, rowSettings, document, owner, pathHint, kind],
  );
  const hint = {
    title: rowLabel(rowSettings, ru),
    text: rowHint(rowSettings, ru),
    range: settingHintRange(first, ru),
  };
  const controls: ReactNode = (() => {
    if (joined && joinedPath && rowSettings.every((s) => s.control === "border")) {
      const fieldOf = (path: string): "color" | "width" => {
        const last = path.split(".").pop() ?? "";
        return last === "color" || last.endsWith("_color") ? "color" : "width";
      };
      const flatJoin = rowSettings.every((setting) => /_(?:color|width)$/.test(setting.path.split(".").pop() ?? ""));
      const objectJoin = !flatJoin;
      const borderOf = (doc: Doc) => {
        const value = getValueAtPath(doc, joinedPath);
        const base =
          objectJoin
            ? (value && typeof value === "object"
                ? (value as { color?: string; width?: number })
                : borderDefaults(joined))
            : Object.fromEntries(rowSettings.map((setting) => [
                fieldOf(setting.path),
                getValueAtPath(doc, materializePath(setting.path, doc, owner, pathHint)),
              ]));
        return {
          color: typeof base.color === "string" ? base.color : "#000000",
          width: typeof base.width === "number" ? base.width : 0,
        };
      };
      const normalized = borderOf(document);
      return rowSettings.map((setting) => {
        const field = fieldOf(setting.path);
        return (
          <SettingControl
            key={setting.path}
            setting={setting}
            shown={normalized[field]}
            assets={assets}
            ru={ru}
            sample={sample}
            theme={theme}
            onChange={(next) => {
              if (!objectJoin) {
                onEdit((now) => updateSettingDocument(now, setting, next, isScreens, owner, pathHint));
                return;
              }
              onEdit((now) => {
                const border = borderOf(now);
                const merged = { ...border, [field]: next };
                if (field === "color" && border.width <= 0) merged.width = 2;
                return updateSettingDocument(
                  now,
                  { ...setting, path: joinedPath, join: undefined, show: undefined },
                  merged,
                  isScreens,
                  owner,
                  pathHint,
                );
              });
            }}
          />
        );
      });
    }
    if (joined && joinedValue && typeof joinedValue === "object" && rowSettings.every((s) => s.control === "inset")) {
      const setting = { ...first, control: "inset" as const, path: joinedPath!, show: undefined, unit: first.unit };
      return (
        <SettingControl
          setting={setting}
          shown={joinedValue}
          assets={assets}
          ru={ru}
          sample={sample}
          theme={theme}
          onChange={(next) => onEdit((now) => updateSettingDocument(now, setting, next, isScreens, owner, pathHint))}
        />
      );
    }
    if (joined && joinedValue && typeof joinedValue === "object" && rowSettings.every((s) => s.control === "place")) {
      const setting = { ...first, control: "place" as const, path: joinedPath!, show: first.show, unit: first.unit, min: first.min, max: first.max };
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
          theme={theme}
          onChange={(next) => onEdit((now) => updateSettingDocument(now, setting, next, isScreens, owner, pathHint))}
        />
      );
    }
    return rowSettings.map((setting) => {
      const actualPath = materializePath(setting.path, document, owner, pathHint);
      if (setting.control === "condition") {
        return (
          <button
            key={setting.path}
            type="button"
            className="small"
            data-testid="open-condition-editor"
            onClick={() => openScreensContentField(actualPath)}
          >
            {ru ? "Настроить условие…" : "Set condition…"}
          </button>
        );
      }
      const current = getValueAtPath(document, actualPath);
      const value = current === undefined ? absentSettingValue(document, setting, actualPath) : current;
      const resolvedShown = typeof value === "number" ? shownValue(setting.show, value) : value;
      if (optionsTabWord) {
        // Built-in tab keys stay invisible: an empty field shows the word the
        // player draws for it; a typed word replaces the key (#6usxsx45).
        const placeholder = optionsTabWordBuiltin ? optionsTabKeyWord(theme, resolvedShown) ?? "" : undefined;
        return (
          <input
            key={setting.path}
            className="v2-field"
            aria-label={ru ? setting.label.ru : setting.label.en}
            value={optionsTabWordBuiltin ? "" : String(resolvedShown ?? "")}
            placeholder={placeholder}
            onChange={(event) => onEdit((now) => updateSettingDocument(now, setting, event.target.value, false, owner, pathHint))}
          />
        );
      }
      if (!isScreens && actualPath === QUICK_BAR_POSITION) {
        const doc = document as Record<string, unknown>;
        const shownSetting = { ...setting, options: quickBarPlaceOptions(doc, setting.options ?? {}) };
        return (
          <SettingControl
            key={setting.path}
            setting={shownSetting}
            shown={quickBarPlaceShown(doc, resolvedShown)}
            assets={assets}
            ru={ru}
            sample={sample}
            theme={theme}
            onChange={(next) => {
              if (next === DRAGGED) return;
              onEdit((now) => removeThemePaths(updateSettingDocument(now, setting, next, isScreens, owner, pathHint) as Theme, [FREE_PLACE_PATH]));
            }}
          />
        );
      }
      return (
        <SettingControl
          key={setting.path}
          setting={setting}
          shown={resolvedShown}
          placeholder={defaultWordFor(theme, actualPath) ?? undefined}
          assets={assets}
          ru={ru}
          sample={sample}
          theme={theme}
          onChange={(next) => onEdit((now) => {
            const edited = updateSettingDocument(now, setting, next, isScreens, owner, pathHint);
            // A font brings its licence along, when it is known.
            const licence = !isScreens && setting.control === "font" && actualPath.endsWith(".path") && typeof next === "string"
              ? knownFontLicence(now as Theme, assets, next)
              : null;
            return licence ? setValueAtPath(edited as Theme, actualPath.replace(/path$/, "license"), licence) as Doc : edited;
          })}
        />
      );
    });
  })();

  return (
    <div
      className={`v2-setting-row${changed ? " changed" : ""}${highlighted ? " issue-focus" : ""}${issues.some((issue) => issue.severity === "error") ? " has-issue" : issues.length > 0 ? " has-warning" : ""}`}
      data-setting-path={rowKey}
      data-testid={testId}
      onPointerDownCapture={() => useEditor.getState().beginHistoryGroup()}
      onPointerUpCapture={() => useEditor.getState().endHistoryGroup()}
      onPointerCancelCapture={() => useEditor.getState().endHistoryGroup()}
      onPointerEnter={() => onFocusPath?.(rowFocusPath, kind)}
      onFocus={() => onFocusPath?.(rowFocusPath, kind)}
      onPointerLeave={() => onFocusPath?.(null, kind)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) useEditor.getState().endHistoryGroup();
      }}
    >
      <ControlRow
        label={rowLabel(rowSettings, ru)}
        changed={changed}
        scope="all"
        onReset={() => {
          if (optionsTabWord) {
            const key = optionsTabDefaultKey(theme, optionsTabWord.tab);
            if (key) {
              onEdit((now) => updateSettingDocument(now, { ...first, path: optionsTabWord.path, show: undefined, join: undefined }, key, false, undefined, undefined));
              return;
            }
          }
          onReset(joined && joinedPath ? [joinedPath] : rowSettings.map((setting) => materializePath(setting.path, document, owner, pathHint)));
        }}
        resetLabel={ru ? "Сбросить" : "Reset"}
        hint={hint}
      >
        {controls}
      </ControlRow>
      <SettingRowIssues
        list={issues}
        kind={kind}
        shapeFor={(issue) => {
          const setting =
            rowSettings.find((item) => matchesIssueField(issue.field, materializePath(item.path, document, owner, pathHint))) ??
            (joinedPath && matchesIssueField(issue.field, joinedPath) ? first : undefined);
          return setting ? { show: setting.show, unit: settingUnit(setting, ru) } : null;
        }}
      />
      {showHint && (
        <p className="v2-setting-hint">
          {hint.text}
          {hint.range && <em>{hint.range}</em>}
        </p>
      )}
    </div>
  );
}

function scrollRowInContainer(node: HTMLElement, container: HTMLElement | null) {
  if (!container) return;
  const row = node.getBoundingClientRect();
  const box = container.getBoundingClientRect();
  const target = container.scrollTop + (row.top - box.top) - Math.max(0, (container.clientHeight - row.height) / 2);
  container.scrollTop = Math.max(0, target);
  revealOnPage(node);
}

function focusFirstControl(node: HTMLElement) {
  const control = node.querySelector<HTMLElement>(
    "input:not([type=checkbox]):not(:disabled), select:not(:disabled), textarea:not(:disabled), input:not(:disabled), button:not(:disabled)",
  );
  (control ?? node).focus({ preventScroll: true });
}

const ASSET_CREDITS_SWITCH = "extras.credits.asset_credits";

/** Under "Show who made the files": the page is on but no file has a credit it lists. */
function AssetCreditsEmptyNote({ theme, project, ru }: { theme: Theme; project: Project | null; ru: boolean }) {
  const on = getValueAtPath(theme, ASSET_CREDITS_SWITCH) === true;
  const projectJson = useMemo(() => JSON.stringify(project ?? null), [project]);
  const themeJson = useMemo(() => JSON.stringify(theme), [theme]);
  const assets = useEditor((state) => state.snapshot?.assets);
  if (!project || !assetCreditsEmpty(projectJson, themeJson, on, assets ?? [])) return null;
  return (
    <p className="v2-setting-hint" data-testid="asset-credits-empty">
      {ru
        ? "Пока пусто: ни у одного файла не указан автор. Укажите его в Библиотеке."
        : "Nothing to show yet: no file has an author. Add one in the Library."}
    </p>
  );
}

/** Numbered heading for the other item lists (tracks, achievements, title
 * buttons, credits, splash), from the same materialized path the fields use. */
function titleButtonFocusPath(theme: Theme, owner: string): string | null {
  const action = /^title\.button\.(.+)$/.exec(owner)?.[1];
  if (!action) return null;
  const buttons = theme.title.buttons ?? [];
  const index = buttons.findIndex((button: { action?: string }) => button.action === action);
  return index >= 0 ? `title.buttons[${index}].label` : null;
}

function itemGroupHeading(
  first: Setting,
  owner: string,
  documents: { theme: unknown; screens: unknown },
  focusPath: string | null | undefined,
  ru: boolean,
): string | null {
  const concrete = materializePath(first.path, first.file === "screens" ? documents.screens : documents.theme, owner, focusPath);
  const heading = (kind: ItemKind, index: number | null, total: number) =>
    index == null ? null : itemGroupTitle(kind, index, total, ru);
  if (first.path.startsWith("credits[].title")) {
    const screens = documents.screens as { credits?: unknown[] } | null;
    const credits = screens?.credits ?? [];
    return heading("part", helpSectionIndex(credits.length, creditsFromPath(concrete)?.part ?? 0), credits.length);
  }
  if (first.path.startsWith("credits[].sections[]")) {
    const screens = documents.screens as { credits?: Array<{ sections?: unknown[] }> } | null;
    const credits = screens?.credits ?? [];
    const picked = creditsFromPath(concrete);
    const part = helpSectionIndex(credits.length, picked?.part ?? 0);
    const total = creditsEntryCount(screens, part);
    return heading("entry", helpRowIndex(total, picked?.entry ?? 0), total);
  }
  if (first.path.startsWith("splash[]")) {
    const screens = documents.screens as { splash?: unknown[] } | null;
    const total = screens?.splash?.length ?? 0;
    return heading("entry", helpRowIndex(total, splashFromPath(concrete) ?? 0), total);
  }
  if (first.path.startsWith("jukebox.tracks[]")) {
    const tracks = (documents.screens as { jukebox?: { tracks?: unknown[] } } | null)?.jukebox?.tracks ?? [];
    return heading("track", helpRowIndex(tracks.length, Number(/jukebox\.tracks\[(\d+)\]/.exec(concrete)?.[1] ?? 0)), tracks.length);
  }
  if (first.path.startsWith("achievements[]")) {
    const total = (documents.screens as { achievements?: unknown[] } | null)?.achievements?.length ?? 0;
    return heading("achievement", helpRowIndex(total, Number(/achievements\[(\d+)\]/.exec(concrete)?.[1] ?? 0)), total);
  }
  if (first.path.startsWith("quick_bar.buttons[]")) {
    return quickButtonGroupTitle(documents.theme as Parameters<typeof quickButtonGroupTitle>[0], owner, ru);
  }
  if (first.path.startsWith("title.buttons[]")) {
    const buttons = (documents.theme as { title?: { buttons?: unknown[] } } | null)?.title?.buttons ?? [];
    const id = /^title\.button\.(.+)$/.exec(owner)?.[1];
    let index = id ? buttons.findIndex((button) => (button as { action?: string }).action === id) : -1;
    if (index < 0) index = helpRowIndex(buttons.length, 0) ?? 0;
    return heading("button", index, buttons.length);
  }
  return null;
}

function groupInspectorRows(
  owner: string,
  rows: InspectorRow[],
  ru: boolean,
  documents: { theme: unknown; screens: unknown },
  focusPath: string | null | undefined,
) {
  const groups: { label: string; rows: InspectorRow[] }[] = [];
  for (const row of rows) {
    const first = row.settings[0];
    let label = first
      ? numberedPart(rowPart(row, owner, ru), first.path, first.file === "screens" ? documents.screens : documents.theme, owner, focusPath)
      : rowPart(row, owner, ru);
    const itemHeading = first ? itemGroupHeading(first, owner, documents, focusPath, ru) : null;
    if (itemHeading) label = itemHeading;
    if (owner === "options.tabs" && first && (first.path.startsWith("options.tabs.items[]") || first.path.startsWith("strings.settings."))) {
      const concrete = materializePath(first.path, documents.theme, owner, focusPath);
      const theme = documents.theme as Parameters<typeof optionsTabFromPath>[1];
      const tab = optionsTabFromPath(concrete, theme) ?? optionsTabFromPath(focusPath, theme) ?? 0;
      label = optionsTabGroupTitle(tab, optionsTabCount(theme), ru);
    }
    if (first?.file === "screens" && first.path.startsWith("help[].rows[]")) {
      const concrete = materializePath(first.path, documents.screens, owner, focusPath);
      const picked = helpRowFromPath(concrete);
      const sections = (documents.screens as { help?: Array<{ rows?: unknown[] }> } | null)?.help ?? [];
      const section = helpSectionIndex(sections.length, picked?.section ?? 0);
      const total = sections[section]?.rows?.length ?? 0;
      const rowIndex = helpRowIndex(total, picked?.row ?? 0);
      if (rowIndex != null) label = helpRowGroupTitle(rowIndex, total, ru);
    } else if (owner === "help.tabs" && first?.file === "screens" && first.path.startsWith("help[]")) {
      const sections = (documents.screens as { help?: Array<{ rows?: unknown[] }> } | null)?.help ?? [];
      const tab = helpSectionIndex(sections.length, helpTabFromPath(materializePath(first.path, documents.screens, owner, focusPath)) ?? 0);
      label = helpTabGroupTitle(tab, sections.length, ru);
    }
    let last = groups[groups.length - 1];
    if (!last || last.label !== label) {
      last = { label, rows: [] };
      groups.push(last);
    }
    last.rows.push(row);
  }
  // "More" makes sense only after other groups. Alone it heads the element's
  // whole look; a settings group has its own items above the rows.
  if (groups.length === 1 && groups[0].label === moreLabel(ru) && !owner.startsWith("options.group.")) {
    groups[0].label = owner === "title.music" ? (ru ? "Звук" : "Sound") : (ru ? "Вид" : "Look");
  }
  return groups;
}

/** Under "Arranged as" while pages are on: they always show cards. */
function SlotPagesNote({ settings, theme }: { settings: Setting[]; theme: Theme }) {
  if (!settings.some((setting) => setting.path === SLOT_LAYOUT_PATH) || !slotsHavePages(theme)) return null;
  return <p className="v2-inactive-note" data-testid="slot-pages-note">{t("save.slots.pagesNote")}</p>;
}

/** The rows of a save list are drawn as menu buttons: the way to their look. */
function SlotButtonsLink({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="v2-inspector-group" data-testid="slot-buttons">
      <button type="button" className="small v2-link-button" data-testid="slot-buttons-link" onClick={onOpen}>
        {t("save.slots.buttonsLink")}
      </button>
      <p className="v2-inactive-note">{t("save.slots.buttonsNote")}</p>
    </section>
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
  onOpenAllSettings,
  focusPath,
  head = true,
  screen = null,
}: {
  theme: Theme;
  screens: Screens | null;
  assets: AssetEntry[];
  project: Project | null;
  owner: string;
  onTheme: (next: Theme) => void;
  onScreens: (next: Screens) => void;
  onOpenAllSettings: () => void;
  focusPath?: string | null;
  /** False when the stage's panel draws the header itself. */
  head?: boolean;
  /** The previewed screen: a shared element (the menus' heading) lists that screen's word first. */
  screen?: string | null;
}) {
  const ru = getLocale() === "ru";
  const sample = useMemo(() => firstStoryLine(project), [project]);
  const currentScreens = screens ?? emptyScreens();
  const edit = settingsEditor(theme, currentScreens, onTheme, onScreens, STORED);
  const snapshotIssues = useEditor((state) => state.snapshot?.issues ?? NO_ISSUES);
  const visualHelpRow = useEditor((state) => state.visualHelpRow);
  const visualHelpTab = useEditor((state) => state.visualHelpTab);
  const visualCredits = useEditor((state) => state.visualCredits);
  const visualSplashEntry = useEditor((state) => state.visualSplashEntry);
  const visualOptionsTab = useEditor((state) => state.visualOptionsTab);
  const setVisualSelectedId = useEditor((state) => state.setVisualSelectedId);
  const setVisualSplashEntry = useEditor((state) => state.setVisualSplashEntry);
  const selectedHelpPath = owner === "help.rows" ? helpRowFocusPath(currentScreens, visualHelpRow) : null;
  const helpSections = currentScreens.help ?? [];
  const selectedHelpTabPath = owner === "help.tabs" && helpSections.length > 0
    ? `help[${helpSectionIndex(helpSections.length, visualHelpTab)}].title`
    : null;
  const selectedOptionsPath = owner === "options.tabs" ? optionsTabFocusPath(theme, visualOptionsTab) : null;
  const creditsOwnerPart = creditsPartOfOwner(currentScreens, owner);
  const creditsPart = creditsOwnerPart ?? (owner === "extras.credits" ? visualCredits?.part ?? 0 : null);
  const creditsEntry = visualCredits && visualCredits.part === creditsPart ? visualCredits.entry : 0;
  const desiredCreditsPath = owner.startsWith("extras.credits") && creditsPart != null && (currentScreens.credits?.length ?? 0) > 0
    ? creditsFocusPath(currentScreens, { part: creditsPart, entry: creditsEntry })
    : null;
  const incomingCredits = creditsFromPath(focusPath);
  const selectedCreditsPath = desiredCreditsPath && incomingCredits && incomingCredits.part === creditsPart &&
    (incomingCredits.entry ?? 0) === creditsEntry
    ? focusPath
    : desiredCreditsPath;
  const selectedSplashPath = owner === "splash.text" || owner.startsWith("splash.text.")
    ? splashFocusPath(currentScreens, visualSplashEntry)
    : null;
  const selectedTitleButtonPath = titleButtonFocusPath(theme, owner);
  const selectedQuickButtonPath = quickButtonFocusPath(theme, owner);
  const activeFocusPath = selectedHelpPath ?? selectedHelpTabPath ?? selectedOptionsPath ?? selectedCreditsPath ?? selectedSplashPath ?? selectedTitleButtonPath ?? selectedQuickButtonPath ?? focusPath ?? null;
  const hideHelpRows = owner === "help.rows" && !selectedHelpPath;
  const hideCreditsEntries = owner.startsWith("extras.credits") && creditsPart != null && creditsEntryCount(currentScreens, creditsPart) === 0;
  // As in All settings: the field a problem points at, or one with an error,
  // shows even with its switch off.
  // A caption without a frame shows only "No frame · Add frame", not the fields of a frame it hasn't got.
  const captionFrame = captionFrameOwner(owner, theme);
  // A save list shows only what acts on its rows; a field a problem points at stays.
  const slotList = isSlotOwner(owner) && slotsShowList(theme);
  const ownerRows = inspectorRows(owner, screen);
  const rows = (slotList ? withListRows(ownerRows) : ownerRows).filter((row) =>
    (!slotList || row.settings.some((setting) =>
      LIST_SLOT_PATHS.includes(setting.path) || setting.path === activeFocusPath || settingHasError(setting, theme, snapshotIssues, owner, activeFocusPath))) &&
    !row.settings.some((setting) => LIST_BLOCK_PATHS.has(setting.path)) &&
    !row.settings.some((setting) => hideHelpRows && setting.path.startsWith("help[].rows[]")) &&
    !row.settings.some((setting) => hideCreditsEntries && setting.path.startsWith("credits[].sections[]")) &&
    !(captionFrame && !captionFrame.framed && row.settings.some((setting) => isCaptionFramePath(setting.path))) &&
    row.settings.every((setting) => {
      const doc = setting.file === "screens" ? currentScreens : theme;
      return settingShownOrFocused(setting, doc, activeFocusPath) || settingHasError(setting, doc, snapshotIssues, owner, activeFocusPath);
    }),
  );
  const groups = groupInspectorRows(owner, rows, ru, { theme, screens: currentScreens }, activeFocusPath);
  const focus = useFocusPathSender(owner);
  const screensOwner = rows.some((row) => row.settings[0]?.file === "screens");
  const focusKey = useMemo(
    () =>
      inspectorFocusKey(
        owner,
        activeFocusPath,
        screensOwner ? currentScreens : theme,
        screensOwner ? "screens" : "theme",
      ),
    [activeFocusPath, theme, owner, screensOwner, currentScreens],
  );
  useEffect(() => {
    if (!focusKey) return;
    const node = Array.from(document.querySelectorAll<HTMLElement>(".v2-inspector [data-setting-path]")).find(
      (element) => element.dataset.settingPath === focusKey,
    );
    if (!node) return;
    scrollRowInContainer(node, node.closest<HTMLElement>(".v2-inspector-scroll"));
    focusFirstControl(node);
  }, [focusKey, owner]);
  // A settings group's own items come first; the group's look ("More")
  // follows. Every other owner keeps its lists below the rows.
  const listsFirst = owner.startsWith("options.group.");
  const bottomLists = (
    <ThemeListBlocks
      owner={owner}
      theme={theme}
      onTheme={onTheme}
      where="inspector"
      part="bottom"
      focusPath={activeFocusPath}
      renderIssues={(list) => <SettingRowIssues list={list} kind="theme" shapeFor={() => null} />}
    />
  );
  return (
    <section className="v2-inspector" data-testid="v2-inspector" data-owner={owner}>
      {head && (
        <header className="v2-panel-head">
          <h3>{inspectorOwnerLabel(slotList ? "save.slots" : owner, ru)}</h3>
        </header>
      )}
      <div className="v2-scope-band" data-testid="v2-scope-band" data-scope={settingScope(owner) ?? "all"}>
        {settingScopeLabel(owner, ru)}
      </div>
      <div className="v2-inspector-scroll">
        <ThemeListBlocks
          owner={owner}
          theme={theme}
          onTheme={onTheme}
          where="inspector"
          part="top"
          focusPath={activeFocusPath}
          renderIssues={(list) => <SettingRowIssues list={list} kind="theme" shapeFor={() => null} />}
        />
        {listsFirst && bottomLists}
        {rows.length === 0 ? (
          hasThemeListBlocks(owner, theme, "inspector", activeFocusPath) ? null : (
            <p className="muted">{ru ? "У этого элемента нет основных настроек." : "This element has no main settings."}</p>
          )
        ) : (
          groups.map((group, index) => {
            const firstPath = group.rows[0]?.settings[0]?.path ?? "";
            const splashGroup = firstPath.startsWith("splash[]");
            const splashTotal = currentScreens.splash?.length ?? 0;
            const splashAt = splashEntryIndex(currentScreens, visualSplashEntry);
            const moveSplash = (next: number) => {
              const item = currentScreens.splash?.[next];
              if (!item) return;
              setVisualSplashEntry(next);
              setVisualSelectedId(`splash.text.${item.id}`);
            };
            return (
            // Keyed by the first row, not the localized label: an en↔ru switch
            // keeps the rows (and their open Details folds) mounted.
            <section className="v2-inspector-group" key={`${index}:${group.rows[0]?.key ?? ""}`}>
              <h4 className={splashGroup ? "v2-group-heading" : undefined}>
                <span>{group.label}</span>
                {splashGroup && splashTotal > 0 && (
                  <span className="v2-group-nav">
                    <button type="button" className="small v2-icon" data-testid="splash-entry-prev" aria-label={ru ? "Предыдущая запись" : "Previous entry"} title={ru ? "Предыдущая запись" : "Previous entry"} disabled={splashAt <= 0} aria-disabled={splashAt <= 0} onClick={() => moveSplash(splashAt - 1)}>‹</button>
                    <button type="button" className="small v2-icon" data-testid="splash-entry-next" aria-label={ru ? "Следующая запись" : "Next entry"} title={ru ? "Следующая запись" : "Next entry"} disabled={splashAt >= splashTotal - 1} aria-disabled={splashAt >= splashTotal - 1} onClick={() => moveSplash(splashAt + 1)}>›</button>
                  </span>
                )}
              </h4>
              {group.rows.map((row) => {
                const isScreens = row.settings[0].file === "screens";
                const authorsNote = !isScreens && row.settings.some((setting) => setting.path === ASSET_CREDITS_SWITCH) && (
                  <AssetCreditsEmptyNote key={`${row.key}:empty`} theme={theme} project={project} ru={ru} />
                );
                return [
                  <SettingRow
                    key={row.key}
                    testId={`inspector-setting-${row.key}`}
                    rowSettings={row.settings}
                    document={isScreens ? currentScreens : theme}
                    isScreens={isScreens}
                    theme={theme}
                    assets={assets}
                    ru={ru}
                    sample={sample}
                    owner={owner}
                    pathHint={activeFocusPath}
                    onEdit={(change) => edit(isScreens, change)}
                    onReset={(paths) => edit(isScreens, (now) => resetPaths({ paths, setting: row.settings[0], document: now, isScreens, owner }))}
                    onFocusPath={focus}
                    highlighted={row.key === focusKey}
                  />,
                  <SlotPagesNote key={`${row.key}:pages`} settings={row.settings} theme={theme} />,
                  authorsNote,
                ];
              })}
              {captionFrame?.framed && group.rows.every((row) => row.settings.some((setting) => isCaptionFramePath(setting.path))) && (
                <CaptionFrameControl theme={theme} id={captionFrame.id} onTheme={onTheme} />
              )}
            </section>
            );
          })
        )}
        {captionFrame && !captionFrame.framed && (
          <section className="v2-inspector-group">
            <h4>{ru ? CAPTION_FRAME_TITLE.ru : CAPTION_FRAME_TITLE.en}</h4>
            <CaptionFrameControl theme={theme} id={captionFrame.id} onTheme={onTheme} />
          </section>
        )}
        {!listsFirst && bottomLists}
        {slotList && <SlotButtonsLink onOpen={() => setVisualSelectedId("menus.button.0")} />}
      </div>
      <footer className="v2-inspector-foot">
        <button type="button" className="small v2-link-button" data-testid="open-all-settings" onClick={onOpenAllSettings}>
          {ru ? "Все настройки…" : "All settings…"}
        </button>
        <HintLine />
      </footer>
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
  onClose,
  onResetAll,
  search,
  focusPath,
}: {
  theme: Theme;
  screens: Screens | null;
  assets: AssetEntry[];
  project: Project | null;
  owner: string;
  onTheme: (next: Theme) => void;
  onScreens: (next: Screens) => void;
  onClose?: () => void;
  onResetAll?: () => void;
  search?: string;
  focusPath?: string | null;
}) {
  const ru = getLocale() === "ru";
  const sample = useMemo(() => firstStoryLine(project), [project]);
  const [query, setQuery] = useState(search ?? "");
  useEffect(() => setQuery(search ?? ""), [search]);
  useEffect(() => {
    if (focusPath) setQuery("");
  }, [focusPath]);
  const currentScreens = screens ?? emptyScreens();
  const edit = settingsEditor(theme, currentScreens, onTheme, onScreens, STORED);
  const snapshotIssues = useEditor((state) => state.snapshot?.issues ?? NO_ISSUES);
  const visualHelpRow = useEditor((state) => state.visualHelpRow);
  const visualHelpTab = useEditor((state) => state.visualHelpTab);
  const visualCredits = useEditor((state) => state.visualCredits);
  const visualSplashEntry = useEditor((state) => state.visualSplashEntry);
  const visualOptionsTab = useEditor((state) => state.visualOptionsTab);
  const setVisualSelectedId = useEditor((state) => state.setVisualSelectedId);
  const setVisualSplashEntry = useEditor((state) => state.setVisualSplashEntry);
  const selectedHelpPath = owner === "help.rows" ? helpRowFocusPath(currentScreens, visualHelpRow) : null;
  const helpSections = currentScreens.help ?? [];
  const selectedHelpTabPath = owner === "help.tabs" && helpSections.length > 0
    ? `help[${helpSectionIndex(helpSections.length, visualHelpTab)}].title`
    : null;
  const selectedOptionsPath = owner === "options.tabs" ? optionsTabFocusPath(theme, visualOptionsTab) : null;
  const creditsOwnerPart = creditsPartOfOwner(currentScreens, owner);
  const creditsPart = creditsOwnerPart ?? (owner === "extras.credits" ? visualCredits?.part ?? 0 : null);
  const creditsEntry = visualCredits && visualCredits.part === creditsPart ? visualCredits.entry : 0;
  const desiredCreditsPath = owner.startsWith("extras.credits") && creditsPart != null && (currentScreens.credits?.length ?? 0) > 0
    ? creditsFocusPath(currentScreens, { part: creditsPart, entry: creditsEntry })
    : null;
  const incomingCredits = creditsFromPath(focusPath);
  const selectedCreditsPath = desiredCreditsPath && incomingCredits && incomingCredits.part === creditsPart &&
    (incomingCredits.entry ?? 0) === creditsEntry
    ? focusPath
    : desiredCreditsPath;
  const selectedSplashPath = owner === "splash.text" || owner.startsWith("splash.text.")
    ? splashFocusPath(currentScreens, visualSplashEntry)
    : null;
  const selectedTitleButtonPath = titleButtonFocusPath(theme, owner);
  const selectedQuickButtonPath = quickButtonFocusPath(theme, owner);
  const activeFocusPath = selectedHelpPath ?? selectedHelpTabPath ?? selectedOptionsPath ?? selectedCreditsPath ?? selectedSplashPath ?? selectedTitleButtonPath ?? selectedQuickButtonPath ?? focusPath ?? null;
  const hideHelpRows = owner === "help.rows" && !selectedHelpPath;
  const hideCreditsEntries = owner.startsWith("extras.credits") && creditsPart != null && creditsEntryCount(currentScreens, creditsPart) === 0;
  const grouped = useMemo(() => {
    const found = query.trim() ? searchSettings(query, ru, owner) : allSettingsForFocus(owner, activeFocusPath);
    // A field the editor was asked to open, or one with an error, shows even
    // when its switch is off.
    const unframed = captionFrameOwner(owner, theme)?.framed === false;
    const list = found.filter((setting) => {
      if (LIST_BLOCK_PATHS.has(setting.path) && !query.trim()) return false;
      if (hideHelpRows && setting.path.startsWith("help[].rows[]")) return false;
      if (hideCreditsEntries && setting.path.startsWith("credits[].sections[]")) return false;
      if (unframed && ownerPatternMatches(setting.owner, owner) && isCaptionFramePath(setting.path)) return false;
      const doc = setting.file === "screens" ? currentScreens : theme;
      const settingOwner = ownerPatternMatches(setting.owner, owner) ? owner : undefined;
      return settingShownOrFocused(setting, doc, activeFocusPath) || settingHasError(setting, doc, snapshotIssues, settingOwner, activeFocusPath);
    });
    const groups: { key: string; settings: Setting[]; part: string }[] = [];
    const byKey = new Map<string, (typeof groups)[number]>();
    for (const setting of list) {
      const key = `${setting.owner ?? ""}:${setting.join ?? setting.path}`;
      let group = byKey.get(key);
      if (!group) {
        group = { key, settings: [], part: setting.part ? (ru ? setting.part.ru : setting.part.en) : "" };
        byKey.set(key, group);
        groups.push(group);
      }
      group.settings.push(setting);
    }
    return groups;
  }, [activeFocusPath, currentScreens, hideHelpRows, query, owner, ru, theme, snapshotIssues]);
  const focus = useFocusPathSender(owner);
  const focusKey = useMemo(() => {
    if (!activeFocusPath) return null;
    for (const group of grouped) {
      for (const setting of group.settings) {
        const target = settingFor(activeFocusPath, setting.file);
        if (
          target
            ? setting.path === target.path || (target.join && setting.join === target.join)
            : setting.path === activeFocusPath
        ) {
          return setting.join ?? setting.path;
        }
      }
    }
    return null;
  }, [activeFocusPath, grouped]);
  const splitRows = useMemo(
    () => foldInactiveSettingRows(grouped, Boolean(query.trim())),
    [grouped, query],
  );
  const inactiveKeys = useMemo(
    () =>
      new Set(
        splitRows.inactive.map(
          (group) => group.settings[0]?.join ?? group.settings[0]?.path ?? "",
        ),
      ),
    [splitRows.inactive],
  );
  // An error can't hide in the folded "Not used by the game yet" group.
  const errorInInactive = useMemo(
    () =>
      splitRows.inactive.some((group) =>
        group.settings.some((setting) => {
          const doc = setting.file === "screens" ? currentScreens : theme;
          const settingOwner = ownerPatternMatches(setting.owner, owner) ? owner : undefined;
          return settingHasError(setting, doc, snapshotIssues, settingOwner, activeFocusPath);
        }),
      ),
    [splitRows.inactive, currentScreens, theme, snapshotIssues, owner, activeFocusPath],
  );
  const focusInInactive = Boolean(focusKey && inactiveKeys.has(focusKey));
  const lastFocusKeyRef = useRef<string | null>(null);
  const [inactiveOpen, setInactiveOpen] = useState(false);
  useEffect(() => {
    setInactiveOpen(false);
    lastFocusKeyRef.current = null;
  }, [owner]);
  useEffect(() => {
    if (focusInInactive || errorInInactive) setInactiveOpen(true);
  }, [focusInInactive, errorInInactive]);
  useEffect(() => {
    if (!focusKey) {
      lastFocusKeyRef.current = null;
      return;
    }
    if (lastFocusKeyRef.current === focusKey) return;
    if (focusInInactive && !inactiveOpen) {
      setInactiveOpen(true);
      return;
    }
    const node = Array.from(document.querySelectorAll<HTMLElement>(".v2-all-settings [data-setting-path]")).find(
      (element) => element.dataset.settingPath === focusKey,
    );
    if (!node) return;
    lastFocusKeyRef.current = focusKey;
    scrollRowInContainer(node, node.closest<HTMLElement>(".v2-all-list"));
    focusFirstControl(node);
  }, [focusKey, owner, inactiveOpen, focusInInactive]);
  const targetSetting =
    activeFocusPath && !query.trim()
      ? settingFor(activeFocusPath) ?? settingFor(activeFocusPath, "screens")
      : undefined;
  const focusOutsideOwner = Boolean(
    targetSetting &&
      !query.trim() &&
      !allSettingsForOwner(owner).some((setting) => setting.path === targetSetting.path),
  );
  const captionFrame = query.trim() ? null : captionFrameOwner(owner, theme);
  const lastFrameKey = captionFrame?.framed
    ? [...splitRows.active].reverse().find((group) => isCaptionFramePath(group.settings[0]?.path ?? ""))?.key
    : undefined;
  const renderGroups = (list: typeof grouped) => {
    let lastPart = "";
    return list.map((group) => {
      const first = group.settings[0];
      const isScreens = first.file === "screens";
      const concreteOwner = ownerPatternMatches(first.owner, owner) ? owner : undefined;
      const selectedScreensOwner = /^(splash\.text|help\.section|extras\.credits|extras\.achievement|extras\.jukebox\.track)\./.test(owner)
        ? owner
        : undefined;
      const materialOwner = concreteOwner ?? (isScreens ? selectedScreensOwner : undefined);
      let part = group.part
        ? numberedPart(group.part, first.path, isScreens ? currentScreens : theme, materialOwner, activeFocusPath)
        : "";
      const itemHeading = itemGroupHeading(first, materialOwner ?? owner, { theme, screens: currentScreens }, activeFocusPath, ru);
      if (itemHeading) part = itemHeading;
      if (owner === "options.tabs" && (first.path.startsWith("options.tabs.items[]") || first.path.startsWith("strings.settings."))) {
        const concrete = materializePath(first.path, theme, materialOwner, activeFocusPath);
        const tab = optionsTabFromPath(concrete, theme) ?? optionsTabFromPath(activeFocusPath, theme) ?? 0;
        part = optionsTabGroupTitle(tab, optionsTabCount(theme), ru);
      }
      if (first.file === "screens" && first.path.startsWith("help[].rows[]")) {
        const concrete = materializePath(first.path, currentScreens, materialOwner, activeFocusPath);
        const picked = helpRowFromPath(concrete);
        const sections = currentScreens.help ?? [];
        const section = helpSectionIndex(sections.length, picked?.section ?? 0);
        const total = sections[section]?.rows?.length ?? 0;
        const rowIndex = helpRowIndex(total, picked?.row ?? 0);
        if (rowIndex != null) part = helpRowGroupTitle(rowIndex, total, ru);
      } else if (owner === "help.tabs" && first.file === "screens" && first.path.startsWith("help[]")) {
        const sections = currentScreens.help ?? [];
        const concrete = materializePath(first.path, currentScreens, materialOwner, activeFocusPath);
        const tab = helpSectionIndex(sections.length, helpTabFromPath(concrete) ?? 0);
        part = helpTabGroupTitle(tab, sections.length, ru);
      }
      // Cards have no centred label: the setting waits for a list.
      const listOnly = first.path === EMPTY_ALIGN_PATH && !slotsShowList(theme);
      const showPart = !query.trim() && part && part !== lastPart;
      if (showPart) lastPart = part;
      return (
        <div key={`${group.key}:${first.path}`} className="v2-all-row-wrap">
          {showPart && <h4 className="v2-all-part">{part}</h4>}
          <div
            className={`v2-all-row${first.inactive || listOnly ? " v2-inactive" : ""}`}
            data-testid={`all-setting-${first.path}`}
            data-all-owner={first.owner ?? ""}
          >
            {(query.trim() || focusOutsideOwner) && <span className="v2-all-owner">{settingOwnerText(first, ru)}</span>}
            <SettingRow
              rowSettings={group.settings}
              document={isScreens ? currentScreens : theme}
              isScreens={isScreens}
              theme={theme}
              assets={assets}
              ru={ru}
              sample={sample}
              owner={materialOwner}
              pathHint={activeFocusPath}
              showHint
              onEdit={(change) => edit(isScreens, change)}
              onReset={(paths) => edit(isScreens, (now) => resetPaths({ paths, setting: first, document: now, isScreens, owner: materialOwner }))}
              onFocusPath={focus}
              highlighted={focusKey === (first.join ?? first.path)}
            />
            <SlotPagesNote settings={group.settings} theme={theme} />
            {listOnly && <p className="v2-inactive-note" data-testid="slot-list-only-note">{t("save.slots.listOnlyNote")}</p>}
            {first.inactive && <p className="v2-inactive-note">{ru ? first.inactive.ru : first.inactive.en}</p>}
          </div>
          {captionFrame && group.key === lastFrameKey && <CaptionFrameControl theme={theme} id={captionFrame.id} onTheme={onTheme} />}
        </div>
      );
    });
  };
  return (
    <section className="v2-all-settings" data-testid="v2-all-settings">
      <header className="v2-panel-head">
        <h3>{ru ? "Все настройки" : "All settings"}</h3>
        <span className="v2-all-head-right">
          {!query.trim() && !focusOutsideOwner && <span className="v2-scope-note">{ru ? "Только выбранный элемент" : "Selected element only"}</span>}
          {onResetAll && (
            <button
              type="button"
              className="small v2-all-reset"
              data-testid="reset-all-theme"
              data-theme-reset="true"
              onClick={async () => {
                const agreed = await askConfirm({
                  title: ru ? "Сбросить вид всей игры?" : "Reset the look of the whole game?",
                  message: t("theme.resetLook.text"),
                  action: t("theme.resetLook"),
                  danger: true,
                });
                if (agreed) onResetAll();
              }}
            >
              {t("theme.resetLook")}
            </button>
          )}
          {onClose && (
            <button type="button" className="v2-all-close" data-testid="close-all-settings" aria-label={ru ? "Закрыть" : "Close"} title={ru ? "Закрыть" : "Close"} onClick={onClose}>×</button>
          )}
        </span>
      </header>
      <input
        className="v2-field v2-all-search"
        data-testid="all-settings-search"
        type="search"
        placeholder={ru ? "Поиск: поля, прозрачность…" : "Search: margin, transparency…"}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {query.trim() && grouped.length === 0 && (
        <p className="muted" data-testid="all-settings-empty">{ru ? "Ничего не найдено" : "Nothing found"}</p>
      )}
      <div className="v2-all-list">
        {!query.trim() && (
          <ThemeListBlocks
            owner={owner}
            theme={theme}
            onTheme={onTheme}
            where="all"
            focusPath={activeFocusPath}
            renderIssues={(list) => <SettingRowIssues list={list} kind="theme" shapeFor={() => null} />}
          />
        )}
        {renderGroups(splitRows.active)}
        {captionFrame && !captionFrame.framed && (
          <div className="v2-all-row-wrap">
            <h4 className="v2-all-part">{ru ? CAPTION_FRAME_TITLE.ru : CAPTION_FRAME_TITLE.en}</h4>
            <CaptionFrameControl theme={theme} id={captionFrame.id} onTheme={onTheme} />
          </div>
        )}
        {!query.trim() && splitRows.inactive.length > 0 && (
          <details
            className="v2-all-inactive-group"
            data-testid="all-settings-inactive"
            open={inactiveOpen}
            onToggle={(event) => setInactiveOpen(event.currentTarget.open)}
          >
            <summary>
              {ru
                ? `Пока не работает в игре: ${splitRows.inactive.length}`
                : `Not used by the game yet: ${splitRows.inactive.length}`}
            </summary>
            {renderGroups(splitRows.inactive)}
          </details>
        )}
      </div>
      <footer className="v2-all-foot">
        <HintLine />
      </footer>
    </section>
  );
}
