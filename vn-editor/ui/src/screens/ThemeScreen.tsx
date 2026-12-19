import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { AssetEntry, Theme } from "../api/types";
import type { Issue } from "../gen/Issue";
import { t } from "../i18n";
import { themePathLabel, themeWord } from "../theme/labels";
import { useEditor } from "../store";
import { AssetPicker } from "../components/AssetPicker";
import { FontsEditor } from "../components/FontsEditor";
import { OptionsEditor } from "../components/OptionsEditor";
import { SaveSlotsEditor } from "../components/SaveSlotsEditor";
import { InsertStylesEditor } from "../components/InsertStylesEditor";
import type { PickerKind } from "../assets/filter";
import { ScreenPreview } from "./ScreenPreview";
import { StagePortal, useThemeGameState, useThemeScreen, useThemeStylePreview } from "../v2/stage";
import { ThemeIssues } from "../components/ThemeIssues";
import { ArtExtras, ButtonStyleEditor, ChromeOptionButtons, DecorationList, OptionalColorField, OptionalImageField, OptionalStateStyles } from "./DesignBlocks";
import { EXPLICIT_OPTIONAL_PATHS, OPTIONAL_COLOR_PATHS, OPTIONAL_IMAGE_PATHS, buttonRootsFromFields, isColorThemePath, isImageThemePath } from "../theme/blockForms";
import { ScreensContentScreen } from "./ScreensContentScreen";
import { StyleGallery } from "../styles/StyleGallery";
import { AllSettingsPanel, InspectorPanel } from "../v2/SettingsPanels";
import { defaultOwnerForScreen, focusPathIsCurrent, inspectorFocusKey } from "../theme/inspector";
import { AddElementPalette } from "../visual/AddElementPalette";
import { PREVIEW_SCREENS, screenForGroup, type PreviewGameState, type PreviewScreenId } from "./preview-intent";
import { defaultAt, getPath, themeForEditing } from "../theme/defaults";
import { editThemePath, setValueAtPath } from "../theme/themeEdit";
import { compositeFor, paddingLocked, sliderRange, type Composite } from "../theme/controls";
import { THEME_GROUPS, groupForPath, groupedFields, type ThemeGroupId } from "../theme/groups";
import { themeTargetPath } from "../theme/issueFields";
import { settingFor, shownValue, storedValue } from "../theme/settingsCatalog";
import { elementForScreensPath, elementForThemePath, screenFamiliesForPreview, selectionExistsInRegistry, selectionValidForScreen } from "../visual/protocol";
import { loadVisualElements } from "../visual/registry";
import type { VisualElementInfo } from "../visual/types";
import { emptyScreens } from "../project/screens";

function isImagePath(path: string): boolean {
  return isImageThemePath(path);
}

function isAudioPath(path: string): boolean {
  return (
    path === "title.music" ||
    path.includes(".sounds.hover") ||
    path.includes(".sounds.click") ||
    path === "dialogue.typewriter_sound.path"
  );
}


function decorationRoot(group: ThemeGroupId): string | null {
  if (group === "title") return "title.decorations";
  if (group === "menus") return "menus.chrome.decorations";
  return null;
}

function isButtonEditorPath(path: string, roots: string[]): boolean {
  return roots.some((root) => {
    if (!path.startsWith(root + ".")) return false;
    const rest = path.slice(root.length + 1);
    return !rest.startsWith("text.") && !rest.startsWith("sounds.") && rest !== "text" && rest !== "sounds";
  });
}

function fieldsForGroup(fields: string[], group: ThemeGroupId, theme: Record<string, any>): string[] {
  const root = decorationRoot(group);
  const buttonRoots = buttonRootsFromFields(fields, theme);
  return fields.filter((path) => {
    if (root && (path === root || path.startsWith(root + "."))) return false;
    if (EXPLICIT_OPTIONAL_PATHS.has(path) && path !== "dialogue.adv.continue_indicator.image") return false;
    if (group === "menus" && /^(extras|help)\.tabs\.items(\[|\.|$)/.test(path)) return false;
    if (group === "menus" && /^extras\.jukebox\.progress\.(track_image|fill_image|knob_image|knob_hover_image|knob_active_image)$/.test(path)) return false;
    if (group === "controls" && /^menus\.(slider|checkbox)\.(knob_image|track_image|fill_image|knob_hover_image|knob_active_image|off_image|on_image|knob_off_image|knob_on_image)$/.test(path)) return false;
    return !isButtonEditorPath(path, buttonRoots);
  });
}

function previewScreenForElement(element: VisualElementInfo, current: PreviewScreenId): PreviewScreenId {
  const screen = element.screen === "options" ? "settings" : element.screen;
  if (screen === "menus") return screenFamiliesForPreview(current).includes("menus") ? current : "settings";
  if (PREVIEW_SCREENS.includes(screen as PreviewScreenId)) return screen as PreviewScreenId;
  return current;
}

export function ThemeScreen() {
  const snapshot = useEditor((state) => state.snapshot);
  const path = useEditor((state) => state.path);
  const updateTheme = useEditor((state) => state.updateTheme);
  const historyRevision = useEditor((state) => state.historyRevision);
  const requestedThemeField = useEditor((state) => state.requestedThemeField);
  const requestedThemeWorkspace = useEditor((state) => state.requestedThemeWorkspace);
  const requestedPreviewScreen = useEditor((state) => state.requestedPreviewScreen);
  const clearThemeViewRequest = useEditor((state) => state.clearThemeViewRequest);
  const requestedThemeReset = useEditor((state) => state.requestedThemeReset ?? false);
  const recordTutorialStyle = useEditor((state) => state.recordTutorialStyle);
  const clearRequestedThemeField = useEditor((state) => state.clearRequestedThemeField);
  const assets = snapshot?.assets ?? [];
  const screens = snapshot?.screens ?? null;
  const setScreens = useEditor((state) => state.setScreens);
  const visualSelectedId = useEditor((state) => state.visualSelectedId);
  const setVisualSelectedId = useEditor((state) => state.setVisualSelectedId);
  const [theme, setTheme] = useState<Theme>(() => themeForEditing(snapshot?.theme ?? null));
  const themeRef = useRef<Theme>(theme);
  const [previewTheme, setPreviewTheme] = useState<Theme>(theme);
  const [visualRegistry, setVisualRegistry] = useState<{
    revision: number;
    theme: Theme | null;
    screens: ReturnType<typeof emptyScreens> | null;
    elements: VisualElementInfo[];
  } | null>(null);
  const [search, setSearch] = useState("");
  const [previewMode, setPreviewMode] = useState<ThemeGroupId | "dialogue">("dialogue");
  const [workspaceMode, setWorkspaceMode] = useState<"design" | "content" | "styles" | "fields">("design");
  const [showAllSettings, setShowAllSettings] = useState(false);
  const [allFocusPath, setAllFocusPath] = useState<string | null>(null);
  const [highlightPath, setHighlightPath] = useState<{ path: string; owner: string } | null>(null);
  const openContentFieldRef = useRef<string | null>(null);
  const pendingHintOwnerRef = useRef<string | null>(null);
  const allForSelectedRef = useRef<string | null>(null);
  const [stylePreviewTheme, setStylePreviewTheme] = useThemeStylePreview<Theme | null>();
  const [previewScreen, setPreviewScreen] = useThemeScreen<PreviewScreenId>();
  const selectedOwner = visualSelectedId ?? defaultOwnerForScreen(previewScreen);
  const hasSelection = Boolean(visualSelectedId);
  useEffect(() => {
    if (!visualSelectedId) return;
    if (allForSelectedRef.current === visualSelectedId) {
      allForSelectedRef.current = null;
    } else {
      allForSelectedRef.current = null;
      setShowAllSettings(false);
      setAllFocusPath(null);
    }
    const content = document.querySelector<HTMLElement>(".v2-panel .content");
    content?.scrollTo({ top: 0 });
    const scroller = document.querySelector<HTMLElement>(".v2-inspector-scroll");
    scroller?.scrollTo({ top: 0 });
  }, [visualSelectedId]);
  useEffect(() => {
    const openAll = (event: Event) => {
      // `focus`: open on that setting with its row highlighted (the stage's
      // "Answer buttons in All settings"). Other callers just open the list.
      const detail = (event as CustomEvent<{ owner?: string | null; path?: string | null; focus?: boolean } | null>).detail;
      if (detail?.focus && detail.path) {
        if (detail.owner) allForSelectedRef.current = detail.owner;
        setAllFocusPath(detail.path);
      }
      setShowAllSettings(true);
    };
    window.addEventListener("vn-open-all-settings", openAll);
    return () => window.removeEventListener("vn-open-all-settings", openAll);
  }, []);
  const [gameState, setGameState] = useThemeGameState<PreviewGameState>();
  const requestedScreensField = useEditor((state) => state.requestedScreensField);
  const clearRequestedScreensField = useEditor((state) => state.clearRequestedScreensField);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(THEME_GROUPS.map((group) => [group.id, group.id !== "texts"])),
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (requestedScreensField == null) return;
    const field = requestedScreensField;
    if (openContentFieldRef.current === field) {
      // Explicit "Set condition…" button: this content field always opens the
      // builder in Content, even though the inspector has a condition row.
      openContentFieldRef.current = null;
      setStylePreviewTheme(null);
      setWorkspaceMode("content");
      return;
    }
    const fromAdvanced = workspaceMode === "fields" || workspaceMode === "content";
    let cancelled = false;
    void loadVisualElements(snapshot?.theme ?? null, screens)
      .then((elements) => {
        if (cancelled) return;
        const element = elementForScreensPath(elements, field, previewScreen);
        if (element) {
          const row = inspectorFocusKey(
            element.id,
            field,
            screens ?? emptyScreens(),
            "screens",
          );
          const hasSetting = Boolean(settingFor(field, "screens"));
          if (!row && hasSetting) {
            // A screens field without an inspector row (e.g. achievement icon
            // or hidden) is shown in All settings with its row highlighted.
            setStylePreviewTheme(null);
            setWorkspaceMode("design");
            setVisualSelectedId(element.id);
            setPreviewScreen(previewScreenForElement(element, previewScreen));
            allForSelectedRef.current = element.id;
            setHighlightPath(null);
            setAllFocusPath(field);
            setShowAllSettings(true);
            clearRequestedScreensField();
            return;
          }
          if (!row && fromAdvanced) {
            // No inspector row: the old Content form is the only place that
            // can focus this field, and only when it was opened from the
            // advanced editors rather than from Design.
            setStylePreviewTheme(null);
            setWorkspaceMode("content");
            return;
          }
          setStylePreviewTheme(null);
          setWorkspaceMode("design");
          pendingHintOwnerRef.current = element.id;
          setVisualSelectedId(element.id);
          setPreviewScreen(previewScreenForElement(element, previewScreen));
          if (row) {
            allForSelectedRef.current = null;
            setShowAllSettings(false);
            setAllFocusPath(null);
            setHighlightPath({ path: field, owner: element.id });
          } else {
            setHighlightPath(null);
            setShowAllSettings(false);
            setAllFocusPath(null);
            allForSelectedRef.current = null;
          }
        } else if (fromAdvanced) {
          setStylePreviewTheme(null);
          setWorkspaceMode("content");
          return;
        } else {
          setStylePreviewTheme(null);
          setWorkspaceMode("design");
          setVisualSelectedId(null);
          setHighlightPath(null);
          allForSelectedRef.current = null;
          setAllFocusPath(field);
          setShowAllSettings(true);
        }
        clearRequestedScreensField();
      })
      .catch(() => {
        if (cancelled) return;
        if (fromAdvanced) {
          setWorkspaceMode("content");
          return;
        }
        setStylePreviewTheme(null);
        setWorkspaceMode("design");
        setHighlightPath(null);
        allForSelectedRef.current = null;
        setAllFocusPath(field);
        setShowAllSettings(true);
        clearRequestedScreensField();
      });
    return () => {
      cancelled = true;
    };
  }, [
    requestedScreensField,
    snapshot?.theme,
    screens,
    previewScreen,
    workspaceMode,
    clearRequestedScreensField,
    setPreviewScreen,
    setVisualSelectedId,
  ]);

  useEffect(() => {
    const open = (event: Event) => {
      const field = (event as CustomEvent<{ field?: string | null } | null>).detail?.field ?? null;
      setStylePreviewTheme(null);
      setShowAllSettings(false);
      setAllFocusPath(null);
      setHighlightPath(null);
      openContentFieldRef.current = field;
      setWorkspaceMode("content");
      if (field?.startsWith("splash")) setPreviewScreen("splash");
      else if (field?.startsWith("help")) setPreviewScreen("help");
      else if (
        field?.startsWith("credits") ||
        field?.startsWith("jukebox") ||
        field?.startsWith("achievements")
      ) {
        setPreviewScreen("extras");
      }
    };
    window.addEventListener("vn-open-screens-content", open);
    return () => window.removeEventListener("vn-open-screens-content", open);
  }, [setPreviewScreen]);

  useEffect(() => {
    if (!requestedThemeWorkspace && !requestedPreviewScreen) return;
    if (requestedThemeWorkspace === "design" || requestedThemeWorkspace === "content" || requestedThemeWorkspace === "styles") {
      setWorkspaceMode(requestedThemeWorkspace);
      if (requestedThemeWorkspace === "styles") setPreviewScreen("title");
    }
    if (requestedPreviewScreen) {
      setPreviewScreen(requestedPreviewScreen as PreviewScreenId);
      if (requestedPreviewScreen === "game") setGameState("normal");
    }
    clearThemeViewRequest();
  }, [requestedThemeWorkspace, requestedPreviewScreen, clearThemeViewRequest]);

  useEffect(() => {
    if (requestedThemeField == null) return;
    const field = requestedThemeField;
    let cancelled = false;
    void loadVisualElements(snapshot?.theme ?? null, screens)
      .then((elements) => {
        if (cancelled) return;
        const element = elementForThemePath(elements, field, previewScreen);
        if (element) {
          setStylePreviewTheme(null);
          setWorkspaceMode("design");
          pendingHintOwnerRef.current = element.id;
          setVisualSelectedId(element.id);
          setPreviewScreen(previewScreenForElement(element, previewScreen));
          if (inspectorFocusKey(element.id, field, themeRef.current) || !settingFor(field)) {
            allForSelectedRef.current = null;
            setShowAllSettings(false);
            setAllFocusPath(null);
            setHighlightPath({ path: field, owner: element.id });
          } else {
            allForSelectedRef.current = element.id;
            setHighlightPath(null);
            setAllFocusPath(field);
            setShowAllSettings(true);
          }
        } else {
          setStylePreviewTheme(null);
          setWorkspaceMode("design");
          setVisualSelectedId(null);
          setHighlightPath(null);
          allForSelectedRef.current = null;
          setAllFocusPath(field);
          setShowAllSettings(true);
        }
        clearRequestedThemeField();
      })
      .catch(() => {
        if (cancelled) return;
        setWorkspaceMode("design");
        setHighlightPath(null);
        allForSelectedRef.current = null;
        setAllFocusPath(field);
        setShowAllSettings(true);
        clearRequestedThemeField();
      });
    return () => {
      cancelled = true;
    };
  }, [requestedThemeField, snapshot?.theme, screens, previewScreen, clearRequestedThemeField]);

  useEffect(() => {
    const pending = pendingHintOwnerRef.current;
    if (pending) {
      if (pending === visualSelectedId) {
        pendingHintOwnerRef.current = null;
        return;
      }
      pendingHintOwnerRef.current = null;
    }
    if (highlightPath && highlightPath.owner !== visualSelectedId) {
      setHighlightPath(null);
    }
  }, [highlightPath, visualSelectedId]);

  const screensDocument = screens ?? emptyScreens();
  const activeHintPath =
    highlightPath &&
    visualSelectedId === highlightPath.owner &&
    (focusPathIsCurrent(themeRef.current, highlightPath.path) ||
      focusPathIsCurrent(screensDocument, highlightPath.path))
      ? highlightPath.path
      : null;
  useEffect(() => {
    const themeNow = snapshot?.theme ?? null;
    const screensNow = screens ?? null;
    let cancelled = false;
    void loadVisualElements(themeNow, screensNow)
      .then((elements) => {
        if (cancelled) return;
        setVisualRegistry({ revision: historyRevision, theme: themeNow, screens: screensNow, elements });
      })
      .catch(() => {
        if (!cancelled) setVisualRegistry(null);
      });
    return () => {
      cancelled = true;
    };
  }, [snapshot?.theme, screens, historyRevision]);

  const registryReady = Boolean(
    visualRegistry &&
      visualRegistry.revision === historyRevision &&
      visualRegistry.theme === (snapshot?.theme ?? null) &&
      visualRegistry.screens === (screens ?? null),
  );
  const lastPreviewScreen = useRef(previewScreen);
  useEffect(() => {
    if (!registryReady || !visualRegistry) return;
    const changed = lastPreviewScreen.current !== previewScreen;
    lastPreviewScreen.current = previewScreen;
    if (!changed || !visualSelectedId) return;
    if (!selectionValidForScreen(visualSelectedId, visualRegistry.elements, previewScreen)) {
      setVisualSelectedId(null);
      setHighlightPath(null);
    }
  }, [
    previewScreen,
    visualSelectedId,
    registryReady,
    visualRegistry,
    setVisualSelectedId,
  ]);
  const lastHistoryRevision = useRef(historyRevision);
  useEffect(() => {
    if (!registryReady || !visualRegistry) return;
    if (lastHistoryRevision.current === historyRevision) return;
    lastHistoryRevision.current = historyRevision;
    if (visualSelectedId && !selectionExistsInRegistry(visualSelectedId, visualRegistry.elements)) {
      setVisualSelectedId(null);
      setHighlightPath(null);
    }
  }, [
    historyRevision,
    visualSelectedId,
    registryReady,
    visualRegistry,
    setVisualSelectedId,
  ]);

  useEffect(() => {
    const next = themeForEditing(useEditor.getState().snapshot?.theme ?? null);
    themeRef.current = next;
    setTheme(next);
  }, [path, historyRevision, snapshot?.theme]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setPreviewTheme(theme), 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [theme]);

  const grouped = useMemo(() => {
    const result = groupedFields(theme);
    const append = (group: ThemeGroupId, paths: string[]) => {
      const list = result.get(group) ?? [];
      for (const path of paths) if (!list.includes(path)) list.push(path);
      result.set(group, list);
    };
    append("menus", [
      "extras.divider.image",
      "extras.achievements.card.image",
      "extras.achievements.card.thumb.frame_image",
    ]);
    append("dialogue", [...OPTIONAL_IMAGE_PATHS].filter((path) => path.startsWith("dialogue.")));
    append(
      "hotspots_captions",
      [...OPTIONAL_IMAGE_PATHS, ...OPTIONAL_COLOR_PATHS].filter((path) => path.startsWith("hotspots.")),
    );
    append("quick_bar", [
      "quick_bar.drawer.frame.slice.left",
      "quick_bar.drawer.frame.slice.right",
      "quick_bar.drawer.frame.slice.top",
      "quick_bar.drawer.frame.slice.bottom",
      "quick_bar.drawer.frame.slice.scale",
    ]);
    return result;
  }, [theme]);

  function change(path: string, value: unknown) {
    const next = editThemePath(themeRef.current, path, value);
    themeRef.current = next;
    setTheme(next);
    updateTheme(next);
  }

  function replaceTheme(next: Theme) {
    themeRef.current = next;
    setTheme(next);
    updateTheme(next);
  }

  function reset(path: string) {
    change(path, defaultAt(path));
  }

  function resetGroup(paths: string[]) {
    let next = themeRef.current;
    let optionsReset = false;
    let savesReset = false;
    for (const field of paths) {
      if (field === "options" || field.startsWith("options.")) {
        if (!optionsReset) next = editThemePath(next, "options", null);
        optionsReset = true;
        continue;
      }
      if (field === "save_slots" || field.startsWith("save_slots.")) {
        if (!savesReset) next = editThemePath(next, "save_slots", defaultAt("save_slots"));
        savesReset = true;
        continue;
      }
      next = setValueAtPath(next, field, defaultAt(field));
    }
    themeRef.current = next;
    setTheme(next);
    updateTheme(next);
  }

  const issues = snapshot?.issues ?? [];
  const query = search.trim().toLowerCase();
  const ctx: RenderContext = { theme, assets, issues, change, reset };

  function switchWorkspace(mode: "design" | "content" | "styles") {
    if (mode !== "styles") setStylePreviewTheme(null);
    if (mode === "styles") setPreviewScreen("title");
    setWorkspaceMode(mode);
  }

  function applyStyle(merged: Theme) {
    const before = themeRef.current;
    void recordTutorialStyle(before, merged);
    themeRef.current = merged;
    setTheme(merged);
    setStylePreviewTheme(null);
    updateTheme(merged);
  }

  useEffect(() => {
    if (!requestedThemeReset) return;
    if (workspaceMode !== "fields") { setWorkspaceMode("fields"); return; }
    const el = document.querySelector<HTMLElement>("[data-theme-reset]");
    if (el) {
      el.scrollIntoView({ block: "center" });
      el.focus();
      el.classList.add("issue-focus");
      window.setTimeout(() => el.classList.remove("issue-focus"), 1600);
    }
    useEditor.setState({ requestedThemeReset: false });
  }, [requestedThemeReset, workspaceMode]);
  if (workspaceMode === "fields") {
  return (
    <div className="theme-layout">
      <section
        className="panel theme-forms"
        onFocusCapture={(event) => {
          const node = (event.target as HTMLElement).closest<HTMLElement>("[data-theme-path]");
          const path = node?.dataset.themePath;
          if (path) {
            window.dispatchEvent(new CustomEvent("vn-visual-focus-path", { detail: { kind: "theme", path } }));
          }
        }}
        onBlurCapture={(event) => {
          const next = event.relatedTarget as HTMLElement | null;
          if (next && event.currentTarget.contains(next)) return;
          window.dispatchEvent(new CustomEvent("vn-visual-focus-path", { detail: null }));
        }}
      >
        <div className="row spread">
          <div className="view-toggle" style={{ marginBottom: 8 }}>
            <button className={workspaceMode === ("design" as string) ? "active" : ""} onClick={() => switchWorkspace("design")}>{t("preview.mode.design")}</button>
            <button onClick={() => switchWorkspace("content")}>{t("preview.mode.content")}</button>
            <button onClick={() => switchWorkspace("styles")}>{t("visual.styles")}</button>
          </div>
          <h2>{t("shell.tab.theme")}</h2>
          <h3 style={{ marginTop: 0 }}>{t("theme.title")}</h3>
          <button
            className="small"
            data-theme-reset="true"
            onClick={() => {
              const defaults = themeForEditing(null);
              themeRef.current = defaults;
              setTheme(defaults);
              updateTheme(defaults);
            }}
          >
            {t("common.resetAll")}
          </button>
        </div>
        <AddElementPalette screen={previewScreen} />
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
              data-theme-group={group.id}
              open={open}
              onToggle={(event) => {
                const isOpen = event.currentTarget.open;
                setOpenSections((current) =>
                  current[group.id] === isOpen ? current : { ...current, [group.id]: isOpen },
                );
              }}
            >
              <summary
                onClick={() => {
                  setPreviewMode(group.id);
                  const screen = screenForGroup(group.id);
                  if (screen) setPreviewScreen(screen);
                }}
              >
                {t(group.titleKey as Parameters<typeof t>[0])}
              </summary>
              <div className="theme-section-body">
                {group.id === "fonts" ? (
                  <FontsEditor
                    fonts={theme.fonts}
                    assets={assets}
                    issues={issues}
                    onChange={(fonts) => change("fonts", fonts)}
                  />
                ) : group.id === "controls" ? (
                  <>
                    <OptionsEditor
                      theme={theme}
                      issues={issues}
                      onChange={change}
                      onPreview={() => setPreviewScreen("settings")}
                    />
                    {fields.some((field) => field.startsWith("inserts.")) && (
                      <InsertStylesEditor
                        inserts={theme.inserts}
                        assets={assets}
                        onChange={(inserts) => change("inserts", inserts)}
                      />
                    )}
                    {fields.some(
                      (field) =>
                        !field.startsWith("inserts.") &&
                        field !== "options" &&
                        !field.startsWith("options."),
                    ) && (
                      <GroupFields
                        paths={fieldsForGroup(fields, group.id, theme).filter(
                          (field) =>
                            !field.startsWith("inserts.") &&
                            field !== "options" &&
                            !field.startsWith("options."),
                        )}
                        ctx={ctx}
                      />
                    )}
                  </>
                ) : group.id === "saves" ? (
                  <>
                    <SaveSlotsEditor
                      theme={theme}
                      assets={assets}
                      issues={issues}
                      onChange={change}
                      onPreview={() => setPreviewScreen("load")}
                    />
                    {fields.some((field) =>
                      /^save_slots\.card\.(title_style|preview_style|time_style)\./.test(field),
                    ) && (
                      <GroupFields
                        paths={fields.filter((field) =>
                          /^save_slots\.card\.(title_style|preview_style|time_style)\./.test(field),
                        )}
                        ctx={ctx}
                      />
                    )}
                  </>
                ) : group.id === "hotspots_captions" ? (
                  <>
                    <HotspotThemeExtras theme={theme} assets={assets} onChange={change} />
                    <OptionalImageField
                      path="hotspots.highlight.image"
                      labelKey="design.hotspotHighlightImage"
                      value={(getPath(theme, "hotspots.highlight.image") as string | null) ?? null}
                      assets={assets}
                      onChange={(next) => change("hotspots.highlight.image", next)}
                    />
                    <OptionalColorField
                      path="hotspots.highlight.fill"
                      labelKey="design.hotspotHighlightFill"
                      value={(getPath(theme, "hotspots.highlight.fill") as string | null) ?? null}
                      onChange={(next) => change("hotspots.highlight.fill", next)}
                    />
                    <OptionalColorField
                      path="hotspots.highlight.outline"
                      labelKey="design.hotspotHighlightOutline"
                      value={(getPath(theme, "hotspots.highlight.outline") as string | null) ?? null}
                      onChange={(next) => change("hotspots.highlight.outline", next)}
                    />
                    <OptionalColorField
                      path="hotspots.highlight.glow"
                      labelKey="design.hotspotHighlightGlow"
                      value={(getPath(theme, "hotspots.highlight.glow") as string | null) ?? null}
                      onChange={(next) => change("hotspots.highlight.glow", next)}
                    />
                    <OptionalImageField
                      path="hotspots.focus.image"
                      labelKey="design.hotspotFocusImage"
                      value={(getPath(theme, "hotspots.focus.image") as string | null) ?? null}
                      assets={assets}
                      onChange={(next) => change("hotspots.focus.image", next)}
                    />
                    <OptionalColorField
                      path="hotspots.focus.fill"
                      labelKey="design.hotspotFocusFill"
                      value={(getPath(theme, "hotspots.focus.fill") as string | null) ?? null}
                      onChange={(next) => change("hotspots.focus.fill", next)}
                    />
                    <OptionalColorField
                      path="hotspots.focus.outline"
                      labelKey="design.hotspotFocusOutline"
                      value={(getPath(theme, "hotspots.focus.outline") as string | null) ?? null}
                      onChange={(next) => change("hotspots.focus.outline", next)}
                    />
                    <OptionalColorField
                      path="hotspots.focus.glow"
                      labelKey="design.hotspotFocusGlow"
                      value={(getPath(theme, "hotspots.focus.glow") as string | null) ?? null}
                      onChange={(next) => change("hotspots.focus.glow", next)}
                    />
                    <OptionalImageField
                      path="hotspots.hover_image"
                      labelKey="design.hotspotHoverImage"
                      value={(getPath(theme, "hotspots.hover_image") as string | null) ?? null}
                      assets={assets}
                      onChange={(next) => change("hotspots.hover_image", next)}
                    />
                    <OptionalImageField
                      path="hotspots.visited.mark"
                      labelKey="design.hotspotVisitedMark"
                      value={(getPath(theme, "hotspots.visited.mark") as string | null) ?? null}
                      assets={assets}
                      onChange={(next) => change("hotspots.visited.mark", next)}
                    />
                    <OptionalColorField
                      path="hotspots.visited.tint"
                      labelKey="design.hotspotVisitedTint"
                      value={(getPath(theme, "hotspots.visited.tint") as string | null) ?? null}
                      onChange={(next) => change("hotspots.visited.tint", next)}
                    />
                    <OptionalImageField
                      path="hotspots.hint_button.image"
                      labelKey="design.hintButtonImage"
                      value={(getPath(theme, "hotspots.hint_button.image") as string | null) ?? null}
                      assets={assets}
                      onChange={(next) => change("hotspots.hint_button.image", next)}
                    />
                    <OptionalImageField
                      path="hotspots.hint_button.hover_image"
                      labelKey="design.hintButtonHoverImage"
                      value={(getPath(theme, "hotspots.hint_button.hover_image") as string | null) ?? null}
                      assets={assets}
                      onChange={(next) => change("hotspots.hint_button.hover_image", next)}
                    />
                    <OptionalColorField
                      path="hotspots.outline.fill"
                      labelKey="design.hotspotOutlineFill"
                      value={(getPath(theme, "hotspots.outline.fill") as string | null) ?? null}
                      onChange={(next) => change("hotspots.outline.fill", next)}
                    />
                    <OptionalColorField
                      path="hotspots.progress.background"
                      labelKey="design.hotspotProgressBackground"
                      value={(getPath(theme, "hotspots.progress.background") as string | null) ?? null}
                      onChange={(next) => change("hotspots.progress.background", next)}
                    />
                    <GroupFields paths={fieldsForGroup(fields, group.id, theme)} ctx={ctx} />
                  </>
                ) : (
                  <GroupFields paths={fieldsForGroup(fields, group.id, theme)} ctx={ctx} />
                )}
                {group.id === "hotspots_captions" && (
                  <OptionalStateStyles parent="hotspots.hint_button" theme={theme} onTheme={replaceTheme} />
                )}
                {group.id === "quick_bar" && (
                  <OptionalImageField
                    path="quick_bar.drawer.frame.image"
                    labelKey="design.drawerFrameImage"
                    value={(getPath(theme, "quick_bar.drawer.frame.image") as string | null) ?? null}
                    assets={assets}
                    onChange={(next) => change("quick_bar.drawer.frame.image", next)}
                  />
                )}
                {group.id === "controls" && (
                  <>
                    <ArtExtras kind="slider" value={(theme.menus?.slider as Record<string, any> | undefined) ?? {}} assets={assets} onChange={(next) => change("menus.slider", next)} />
                    <ArtExtras kind="checkbox" value={(theme.menus?.checkbox as Record<string, any> | undefined) ?? {}} assets={assets} onChange={(next) => change("menus.checkbox", next)} />
                  </>
                )}
                {buttonRootsFromFields(fields, theme).map((root) =>
                  getPath(theme, root) ? (
                    <ButtonStyleEditor
                      key={root}
                      path={root}
                      button={getPath(theme, root) as Record<string, any>}
                      assets={assets}
                      issues={issues}
                      onChange={(next) => change(root, next)}
                      onReset={() => reset(root)}
                    />
                  ) : null,
                )}
                {decorationRoot(group.id) && (
                  <DecorationList
                    path={decorationRoot(group.id)!}
                    items={(getPath(theme, decorationRoot(group.id)!) as any[] | undefined) ?? []}
                    assets={assets}
                    issues={issues}
                    onChange={(next) => change(decorationRoot(group.id)!, next)}
                    onReset={() => reset(decorationRoot(group.id)!)}
                  />
                )}
                {group.id === "menus" && (
                  <ChromeOptionButtons
                    chrome={(theme.menus?.chrome as Record<string, any> | undefined) ?? {}}
                    buttonBase={theme.menus.button}
                    onChange={(next) => change("menus.chrome", next)}
                  />
                )}
                {group.id === "menus" && (
                  <>
                    <OptionalImageField
                      path="extras.achievements.card.image"
                      labelKey="design.achievementCardImage"
                      value={(getPath(theme, "extras.achievements.card.image") as string | null) ?? null}
                      assets={assets}
                      onChange={(next) => change("extras.achievements.card.image", next)}
                    />
                    <OptionalImageField
                      path="extras.achievements.card.thumb.frame_image"
                      labelKey="design.achievementThumbFrame"
                      value={(getPath(theme, "extras.achievements.card.thumb.frame_image") as string | null) ?? null}
                      assets={assets}
                      onChange={(next) => change("extras.achievements.card.thumb.frame_image", next)}
                    />
                  </>
                )}
                {group.id === "menus" && (
                  <ArtExtras
                    kind="slider"
                    path="extras.jukebox.progress"
                    value={(theme.extras?.jukebox?.progress as Record<string, any> | undefined) ?? {}}
                    assets={assets}
                    onChange={(next) => change("extras.jukebox.progress", next)}
                  />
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
      <StagePortal><div className="theme-preview-column">
        <ScreenPreview
          theme={previewTheme}
          screen={previewScreen}
          gameState={gameState}
          onScreen={setPreviewScreen}
          onGameState={setGameState}
          hideScreenPicker
          revealOnClick
        />
      </div></StagePortal>
    </div>
  );
  }

  if (workspaceMode === "content") {
    return (
      <div className="theme-layout">
        <div className="theme-content-column">
          <div className="view-toggle" style={{ marginBottom: 8 }}>
            <button onClick={() => switchWorkspace("design")}>{t("preview.mode.design")}</button>
            <button className="active" onClick={() => switchWorkspace("content")}>{t("preview.mode.content")}</button>
            <button onClick={() => switchWorkspace("styles")}>{t("visual.styles")}</button>
          </div>
          <AddElementPalette screen={previewScreen} />
          <ScreensContentScreen />
        </div>
        <StagePortal><div className="theme-preview-column">
          <ScreenPreview
            theme={previewTheme}
            screen={previewScreen}
            gameState={gameState}
            onScreen={setPreviewScreen}
            onGameState={setGameState}
            hidePickers
          />
        </div></StagePortal>
      </div>
    );
  }

  if (workspaceMode === "styles") {
    return (
      <div className="theme-layout">
        <section className="panel theme-forms style-panel">
          <div className="row spread" style={{ flexWrap: "wrap", gap: 8 }}>
            <div className="view-toggle" style={{ marginBottom: 0 }}>
              <button onClick={() => switchWorkspace("design")}>{t("preview.mode.design")}</button>
              <button onClick={() => switchWorkspace("content")}>{t("preview.mode.content")}</button>
              <button className="active" onClick={() => switchWorkspace("styles")}>{t("visual.styles")}</button>
            </div>
          </div>
          <StyleGallery
            theme={theme}
            assets={assets}
            onPreview={setStylePreviewTheme}
            onApply={applyStyle}
          />
        </section>
        <StagePortal><div className="theme-preview-column">
          <ScreenPreview
            theme={theme}
            tryOn={stylePreviewTheme}
            screen={previewScreen}
            gameState={gameState}
            onScreen={setPreviewScreen}
            onGameState={setGameState}
            hidePickers
          />
        </div></StagePortal>
      </div>
    );
  }

  return (
    <div className="theme-layout v2-design-layout">
      <section className="panel v2-design-panel" data-testid="v2-design-panel">
        <div className="v2-design-top">
          <div className="view-toggle" role="tablist" aria-label={t("shell.tab.theme")}>
            <button className={workspaceMode === ("design" as string) ? "active" : ""} onClick={() => switchWorkspace("design")}>{t("preview.mode.design")}</button>
            <button onClick={() => switchWorkspace("content")}>{t("preview.mode.content")}</button>
            <button onClick={() => switchWorkspace("styles")}>{t("visual.styles")}</button>
          </div>
        </div>
        {showAllSettings ? (
          <AllSettingsPanel
            key={selectedOwner}
            theme={theme}
            screens={screens}
            assets={assets}
            project={snapshot?.project ?? null}
            owner={selectedOwner}
            onTheme={replaceTheme}
            onScreens={(next) => setScreens(next)}
            onClose={() => {
              setShowAllSettings(false);
              setAllFocusPath(null);
            }}
            onResetAll={() => {
              const defaults = themeForEditing(null);
              themeRef.current = defaults;
              setTheme(defaults);
              updateTheme(defaults);
            }}
            focusPath={allFocusPath ?? activeHintPath}
          />
        ) : hasSelection ? (
          <InspectorPanel
            key={selectedOwner}
            theme={theme}
            screens={screens}
            assets={assets}
            project={snapshot?.project ?? null}
            owner={selectedOwner}
            onTheme={replaceTheme}
            onScreens={(next) => setScreens(next)}
            onOpenAllSettings={() => {
              setAllFocusPath(null);
              setShowAllSettings(true);
            }}
            focusPath={activeHintPath}
          />
        ) : (
          <div className="v2-empty-design" data-testid="v2-empty-design">
            <AddElementPalette screen={previewScreen} />
            <div className="v2-empty-hint">
              <b>{t("visual.editMode")}</b>
              <p className="muted">{t("visual.editModeTitle")}</p>
              <button type="button" className="small" data-testid="open-all-settings" onClick={() => { setAllFocusPath(null); setShowAllSettings(true); }}>
                {t("visual.allSettings")}
              </button>
              <button type="button" className="small" data-testid="open-legacy-fields" onClick={() => setWorkspaceMode("fields")}>
                {t("visual.legacyFields")}
              </button>
            </div>
          </div>
        )}
      </section>
      <StagePortal><div className="theme-preview-column">
        <ScreenPreview
          theme={previewTheme}
          screen={previewScreen}
          gameState={gameState}
          onScreen={setPreviewScreen}
          onGameState={setGameState}
          hidePickers
        />
      </div></StagePortal>
    </div>
  );
}

interface RenderContext {
  theme: Theme;
  assets: AssetEntry[];
  issues: Issue[];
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
  if (path.startsWith("extras.divider.")) return t("theme.section.divider");
  if (path.startsWith("dialogue.adv.")) return t("theme.section.adv");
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

        if (path === "dialogue.adv.continue_indicator.image") {
          handled.add(path);
          return (
            <Fragment key={path}>
              {heading}
              <OptionalImageField
                path={path}
                labelKey="design.advContinueImage"
                value={(value as string | null) ?? null}
                assets={ctx.assets}
                onChange={(next) => ctx.change(path, next)}
              />
            </Fragment>
          );
        }
        if (path === "dialogue.typewriter_sound") {
          handled.add(path);
          return (
            <Fragment key={path}>
              {heading}
              <TypewriterEditor
                value={value}
                assets={ctx.assets}
                issues={ctx.issues}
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
      <>
        <div className="theme-field theme-composite" data-theme-path={composite.root}>
          <span>{rootLabel}</span>
          <div className="theme-composite-row">
            {["X", "Y"].map((label, index) => (
              <label key={label} className="theme-axis">
                <span>{label}</span>
                <input
                  type="number"
                  data-theme-subfield={composite.paths[index]}
                  value={Number(values[index] ?? 0)}
                  step={0.01}
                  onChange={(event) => set(index, Number(event.target.value))}
                />
              </label>
            ))}
          </div>
        </div>
        <ThemeIssues issues={ctx.issues} field={composite.root} />
      </>
    );
  }

  if (composite.kind === "padding") {
    const setPadding = (index: number, value: unknown, linked: boolean) => {
      if (!linked) {
        set(index, value);
        return;
      }
      const current = (getPath(ctx.theme, composite.root) ?? {}) as Record<string, unknown>;
      ctx.change(composite.root, {
        ...current,
        left: value,
        top: value,
        right: value,
        bottom: value,
      });
    };
    return <PaddingControl composite={composite} values={values} issues={ctx.issues} onChange={setPadding} />;
  }

  if (composite.kind === "colorOpacity") {
    const opacitySetting = settingFor(composite.paths[1], "theme");
    const storedOpacity = Number(values[1] ?? 1);
    const shownOpacity = opacitySetting ? shownValue(opacitySetting.show, storedOpacity) : storedOpacity;
    const opacityMax = opacitySetting?.show === "percent" || opacitySetting?.show === "see_through" ? 100 : 1;
    const opacityStep = 0.01;
    const setOpacity = (shown: number) =>
      set(1, opacitySetting ? storedValue(opacitySetting.show, shown) : shown);
    return (
      <>
        <div className="theme-field theme-composite" data-theme-path={composite.root}>
          <span>{rootLabel}</span>
          <div className="theme-composite-row">
            <ColorControl value={values[0] as string | null} onChange={(next) => set(0, next)} />
            <label className="theme-axis">
              <span>{t("theme.opacity")}</span>
              <input
                type="range"
                min={0}
                max={opacityMax}
                step={opacityStep}
                value={shownOpacity}
                onChange={(event) => setOpacity(Number(event.target.value))}
              />
              <input
                type="number"
                data-theme-subfield={composite.paths[1]}
                min={0}
                max={opacityMax}
                step={opacityStep}
                value={shownOpacity}
                onChange={(event) => setOpacity(Number(event.target.value))}
              />
            </label>
          </div>
        </div>
        <ThemeIssues issues={ctx.issues} field={composite.root} />
      </>
    );
  }

  return (
    <>
      <div className="theme-composite theme-image-slice" data-theme-path={composite.root}>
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
                data-theme-subfield={composite.paths[index + 1]}
                min={0}
                value={Number(values[index + 1] ?? 0)}
                onChange={(event) => set(index + 1, Number(event.target.value))}
              />
            </label>
          ))}
        </div>
      </div>
      <ThemeIssues issues={ctx.issues} field={composite.root} />
    </>
  );
}

function PaddingControl({
  composite,
  values,
  issues,
  onChange,
}: {
  composite: Composite;
  values: unknown[];
  issues: Issue[];
  onChange: (index: number, value: unknown, linked: boolean) => void;
}) {
  const [locked, setLocked] = useState(() => paddingLocked(values));
  const sides = ["left", "top", "right", "bottom"];
  return (
    <>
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
                data-theme-subfield={composite.paths[index]}
                value={Number(values[index] ?? 0)}
                onChange={(event) => onChange(index, Number(event.target.value), locked)}
              />
            </label>
          ))}
        </div>
      </div>
      <ThemeIssues issues={issues} field={composite.root} />
    </>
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
  const setting = settingFor(path);
  const set = (next: unknown) =>
    ctx.change(path, typeof next === "number" && setting ? storedValue(setting.show, next) : next);
  const numericValue = typeof value === "number" ? (setting ? shownValue(setting.show, value) : value) : 0;
  const baseRange = typeof value === "number" ? sliderRange(path, numericValue) : null;
  const range: [number, number, number] | null = baseRange
    ? (() => {
        if (!setting) return baseRange;
        const a = shownValue(setting.show, baseRange[0]);
        const b = shownValue(setting.show, baseRange[1]);
        const step = setting.show === "percent" || setting.show === "see_through" ? 1 : setting.show === "seconds" ? 0.01 : baseRange[2];
        return [Math.min(a, b), Math.max(a, b), step];
      })()
    : null;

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
  } else if (isColorThemePath(path)) {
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
    <>
      <label className="theme-field" data-theme-path={path}>
        <span>{label}</span>
        <div className="theme-control">
          {control}
          <button type="button" className="icon" title={t("theme.resetField", { label })} onClick={() => ctx.reset(path)}>
            ↺
          </button>
        </div>
      </label>
      <ThemeIssues issues={ctx.issues} field={path} />
    </>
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
  if (path.endsWith(".variant")) return ["box", "text", "image"];
  if (path === "extras.tabs.orientation" || path === "help.tabs.orientation") return ["horizontal", "vertical"];
  if (path === "dialogue.mode") return ["box", "adv"];
  if (path === "quick_bar.mode") return ["inline", "drawer", "hidden"];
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
              {present ? "✓ " : "+ "}{t(`hotspots.nav_${side}` as Parameters<typeof t>[0])}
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
  issues,
  onChange,
  onReset,
}: {
  value: any;
  assets: AssetEntry[];
  issues: Issue[];
  onChange: (next: any) => void;
  onReset: () => void;
}) {
  return (
    <div className="theme-subgroup">
      <ThemeIssues issues={issues} field="dialogue.typewriter_sound" />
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
          <div data-theme-path="dialogue.typewriter_sound.path">
            <AssetControl
              label={t("theme.soundFile")}
              kind="audio"
              value={value.path || null}
              assets={assets}
              onChange={(path) => onChange({ ...value, path: path ?? "" })}
              onReset={() => onChange({ ...value, path: "" })}
            />
          </div>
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
      <ThemeIssues issues={ctx.issues} field={path} />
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

