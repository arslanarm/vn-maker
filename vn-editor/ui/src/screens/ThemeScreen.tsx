import { useEffect, useMemo, useRef, useState } from "react";
import type { Theme } from "../api/types";
import { t } from "../i18n";
import { useEditor } from "../store";
import { ScreenPreview } from "./ScreenPreview";
import { useGameWindow } from "../visual/gameWindow";
import { StagePortal, useThemeGameState, useThemeScreen, useThemeStylePreview } from "../v2/stage";
import { ScreensContentScreen } from "./ScreensContentScreen";
import { StyleGallery } from "../styles/StyleGallery";
import { AllSettingsPanel, InspectorPanel } from "../v2/SettingsPanels";
import { defaultOwnerForScreen, focusPathIsCurrent, inspectorFocusKey } from "../theme/inspector";
import { AddElementPalette } from "../visual/AddElementPalette";
import { PREVIEW_SCREENS, screenForGroup, type PreviewGameState, type PreviewScreenId } from "./preview-intent";
import { resetLook, themeForEditing } from "../theme/defaults";
import { settingFor, shownValue, storedValue } from "../theme/settingsCatalog";
import { elementForScreensPath, elementForThemePath, screenFamiliesForPreview, selectionExistsInRegistry, selectionValidForScreen } from "../visual/protocol";
import { loadVisualElements } from "../visual/registry";
import type { VisualElementInfo } from "../visual/types";
import { emptyScreens } from "../project/screens";
import { themeNow } from "../theme/editNow";
import { storedTheme } from "../v2/storedNow";
import { creditsFromPath, creditsPartOfOwner, helpRowFromPath, splashEntryIndex, splashEntryOfOwner, splashFromPath } from "../scene/helpRow";
import { optionsTabFromPath } from "../scene/optionsTabs";

function previewScreenForElement(element: VisualElementInfo, current: PreviewScreenId): PreviewScreenId {
  const screen = element.screen === "options" ? "settings" : element.screen;
  if (screen === "menus") return screenFamiliesForPreview(current).includes("menus") ? current : "settings";
  if (PREVIEW_SCREENS.includes(screen as PreviewScreenId)) return screen as PreviewScreenId;
  return current;
}

/** Edits closer together than this are one stream to the preview. */
const PREVIEW_QUIET_MS = 120;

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
  const visualCredits = useEditor((state) => state.visualCredits);
  const setVisualSelectedId = useEditor((state) => state.setVisualSelectedId);
  const setVisualHelpRow = useEditor((state) => state.setVisualHelpRow);
  const setVisualHelpTab = useEditor((state) => state.setVisualHelpTab);
  const setVisualCredits = useEditor((state) => state.setVisualCredits);
  const setVisualSplashEntry = useEditor((state) => state.setVisualSplashEntry);
  const setVisualOptionsTab = useEditor((state) => state.setVisualOptionsTab);
  const [theme, setTheme] = useState<Theme>(() => themeForEditing(snapshot?.theme ?? null));
  const themeRef = useRef<Theme>(theme);
  const [previewTheme, setPreviewTheme] = useState<Theme>(theme);
  const [visualRegistry, setVisualRegistry] = useState<{
    revision: number;
    theme: Theme | null;
    screens: ReturnType<typeof emptyScreens> | null;
    elements: VisualElementInfo[];
  } | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<"design" | "content" | "styles">("design");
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
    const fromAdvanced = workspaceMode === "content";
    let cancelled = false;
    void loadVisualElements(snapshot?.theme ?? null, screens, JSON.stringify(snapshot?.project ?? null))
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
    void loadVisualElements(snapshot?.theme ?? null, screens, JSON.stringify(snapshot?.project ?? null))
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
  const hintCredits = creditsFromPath(highlightPath?.path);
  const creditsHintStale = Boolean(
    hintCredits &&
      (!visualCredits ||
        visualCredits.part !== hintCredits.part ||
        (hintCredits.entry ?? 0) !== visualCredits.entry),
  );
  const activeHintPath =
    highlightPath &&
    visualSelectedId === highlightPath.owner &&
    !creditsHintStale &&
    (focusPathIsCurrent(themeRef.current, highlightPath.path) ||
      focusPathIsCurrent(screensDocument, highlightPath.path))
      ? highlightPath.path
      : null;
  // A help row opened from Problems / Add element / All settings also selects
  // that row for the inspector and the preview tab; a preview click sets it
  // directly in the overlay.
  useEffect(() => {
    const row = helpRowFromPath(activeHintPath) ?? helpRowFromPath(requestedScreensField);
    if (!row) return;
    const current = useEditor.getState().visualHelpRow;
    if (!current || current.section !== row.section || current.row !== row.row) setVisualHelpRow(row);
    setVisualHelpTab(row.section);
  }, [activeHintPath, requestedScreensField, setVisualHelpRow, setVisualHelpTab]);
  // The settings tab opened from Problems / Add element / All settings selects
  // that tab for the inspector and the preview.
  useEffect(() => {
    const tab = optionsTabFromPath(activeHintPath ?? requestedThemeField, themeRef.current);
    if (tab == null) return;
    if (useEditor.getState().visualOptionsTab !== tab) setVisualOptionsTab(tab);
    setPreviewScreen("settings");
  }, [activeHintPath, requestedThemeField, setVisualOptionsTab, setPreviewScreen]);
  // The help tab lives while the Help screen is open; leaving it returns to the first.
  useEffect(() => {
    if (previewScreen !== "help") setVisualHelpTab(0);
    if (previewScreen !== "extras") setVisualCredits(null);
    if (previewScreen !== "splash") setVisualSplashEntry(0);
    if (previewScreen !== "settings") setVisualOptionsTab(0);
  }, [previewScreen, setVisualHelpTab, setVisualCredits, setVisualSplashEntry, setVisualOptionsTab]);
  // Credits blocks and splash entries opened from Problems / Add / All settings.
  useEffect(() => {
    const credits = creditsFromPath(activeHintPath) ?? creditsFromPath(requestedScreensField);
    if (credits) {
      const current = useEditor.getState().visualCredits;
      const entry = credits.entry ?? 0;
      if (!current || current.part !== credits.part || current.entry !== entry) {
        setVisualCredits({ part: credits.part, entry });
      }
    }
    const splash = splashFromPath(activeHintPath) ?? splashFromPath(requestedScreensField);
    if (splash != null && useEditor.getState().visualSplashEntry !== splash) setVisualSplashEntry(splash);
  }, [activeHintPath, requestedScreensField, setVisualCredits, setVisualSplashEntry]);
  // Clicking a credits part or a splash text in the preview selects its id.
  useEffect(() => {
    if (visualSelectedId?.startsWith("extras.credits") && screens) {
      const part = creditsPartOfOwner(screens, visualSelectedId);
      if (part != null) {
        const current = useEditor.getState().visualCredits;
        if (!current || current.part !== part) setVisualCredits({ part, entry: 0 });
      }
    }
    if (visualSelectedId?.startsWith("splash.text.") && screens) {
      const entry = splashEntryOfOwner(screens, visualSelectedId);
      if (entry != null && useEditor.getState().visualSplashEntry !== entry) setVisualSplashEntry(entry);
    }
  }, [visualSelectedId, screens, setVisualCredits, setVisualSplashEntry]);
  useEffect(() => {
    if (previewScreen === "splash" && screens) {
      const entry = splashEntryIndex(screens, useEditor.getState().visualSplashEntry);
      if (useEditor.getState().visualSplashEntry !== entry) setVisualSplashEntry(entry);
    }
  }, [previewScreen, screens, setVisualSplashEntry]);
  useEffect(() => {
    const themeNow = snapshot?.theme ?? null;
    const screensNow = screens ?? null;
    let cancelled = false;
    void loadVisualElements(themeNow, screensNow, JSON.stringify(snapshot?.project ?? null))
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
  }, [snapshot?.theme, snapshot?.project, screens, historyRevision]);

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

  // One edit goes to the preview at once; of edits on each other's heels (a
  // slider, a held key) the first and, once it is quiet, the last: a loaded
  // player takes only so many looks.
  const themeJson = useMemo(() => JSON.stringify(theme), [theme]);
  const editedAt = useRef(-Infinity);
  const editedJson = useRef(themeJson);
  useEffect(() => {
    if (editedJson.current === themeJson) return;
    editedJson.current = themeJson;
    const quiet = performance.now() - editedAt.current;
    editedAt.current = performance.now();
    if (timer.current) clearTimeout(timer.current);
    const show = () => setPreviewTheme(themeRef.current);
    if (quiet >= PREVIEW_QUIET_MS) show();
    else timer.current = setTimeout(show, PREVIEW_QUIET_MS);
  }, [themeJson]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);


  const gameWindow = useGameWindow((state) => state.size);

  function replaceTheme(next: Theme) {
    themeRef.current = next;
    setTheme(next);
    updateTheme(next);
  }


  function switchWorkspace(mode: "design" | "content" | "styles") {
    if (mode !== "styles") setStylePreviewTheme(null);
    if (mode === "styles") setPreviewScreen("title");
    setWorkspaceMode(mode);
  }

  function applyStyle(merged: Theme) {
    // The theme in the store now: after an Undo the effect may not have run yet (#ywu3cd6a).
    const before = themeNow(storedTheme(), themeRef.current);
    void recordTutorialStyle(before, merged);
    themeRef.current = merged;
    setTheme(merged);
    setStylePreviewTheme(null);
    updateTheme(merged);
  }

  useEffect(() => {
    if (!requestedThemeReset) return;
    if (workspaceMode !== "design") { setWorkspaceMode("design"); return; }
    if (!showAllSettings) { setShowAllSettings(true); return; }
    const frame = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>("[data-theme-reset]");
      if (el) {
        el.scrollIntoView({ block: "center" });
        el.focus();
        el.classList.add("issue-focus");
        window.setTimeout(() => el.classList.remove("issue-focus"), 1600);
      }
      useEditor.setState({ requestedThemeReset: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [requestedThemeReset, workspaceMode, showAllSettings]);
  // One row for the three tabs, the same on each of them.
  const tab = (mode: "design" | "content" | "styles", label: string) => (
    <button className={workspaceMode === mode ? "active" : ""} onClick={() => switchWorkspace(mode)}>{label}</button>
  );
  const tabs = (
    <div className="v2-design-top">
      <div className="view-toggle" role="tablist" aria-label={t("shell.tab.theme")}>
        {tab("design", t("preview.mode.design"))}
        {tab("content", t("preview.mode.content"))}
        {tab("styles", t("visual.styles"))}
      </div>
    </div>
  );
  if (workspaceMode === "content") {
    return (
      <div className="theme-layout">
        <div className="theme-content-column">
          {tabs}
          <AddElementPalette screen={previewScreen} />
          <ScreensContentScreen />
        </div>
        <StagePortal><div className="theme-preview-column">
          <ScreenPreview
            theme={previewTheme}
            newest={theme}
            screen={previewScreen}
            gameState={gameState}
            onScreen={setPreviewScreen}
            onGameState={setGameState}
            hidePickers
            gameWindow={gameWindow}
          />
        </div></StagePortal>
      </div>
    );
  }

  if (workspaceMode === "styles") {
    return (
      <div className="theme-layout">
        <section className="panel style-panel">
          {tabs}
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
            gameWindow={gameWindow}
          />
        </div></StagePortal>
      </div>
    );
  }

  return (
    <div className="theme-layout v2-design-layout">
      <section className="panel v2-design-panel" data-testid="v2-design-panel">
        {tabs}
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
              const defaults = resetLook(themeRef.current);
              themeRef.current = defaults;
              setTheme(defaults);
              updateTheme(defaults);
            }}
            focusPath={allFocusPath ?? activeHintPath}
          />
        ) : hasSelection ? (
          <InspectorPanel
            key={selectedOwner}
            screen={previewScreen}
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
            {/* Nothing selected: the panel names the screen on view (QA P2-4). */}
            <h2 className="v2-empty-screen" data-testid="v2-empty-screen" data-screen={previewScreen}>{t(("preview.screen." + previewScreen) as Parameters<typeof t>[0])}</h2>
            <AddElementPalette screen={previewScreen} />
            <div className="v2-empty-hint">
              <b>{t("visual.editMode")}</b>
              <p className="muted">{t("visual.editModeTitle")}</p>
              <button type="button" className="small" data-testid="open-all-settings" onClick={() => { setAllFocusPath(null); setShowAllSettings(true); }}>
                {t("visual.allSettings")}
              </button>
            </div>
          </div>
        )}
      </section>
      <StagePortal><div className="theme-preview-column">
        <ScreenPreview
          theme={previewTheme}
          newest={theme}
          screen={previewScreen}
          gameState={gameState}
          onScreen={setPreviewScreen}
          onGameState={setGameState}
          hidePickers
          gameWindow={gameWindow}
        />
      </div></StagePortal>
    </div>
  );
}

