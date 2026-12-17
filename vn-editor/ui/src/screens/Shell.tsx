import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { t, tp } from "../i18n";
import { useI18n } from "../I18nProvider";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { HelpMenu, TutorialPanel } from "../components/TutorialUI";
import { isTutorialProjectPath } from "../tutorial/types";
import type { Tab } from "../state/editor";
import { isSaveShortcut, saveDisabled } from "../save";
import { historyShortcutAction, isEditableTarget } from "../historyShortcuts";
import { useEditor } from "../store";
import { AssetsScreen } from "./AssetsScreen";
import { CharactersScreen } from "./CharactersScreen";
import { ExportScreen } from "./ExportScreen";
import { GraphView } from "./GraphView";
import { ProblemsPanel } from "./ProblemsPanel";
import { ProjectScreen } from "./ProjectScreen";
import { SceneEditor } from "./SceneEditor";
import { ThemeScreen } from "./ThemeScreen";
import { ScreenPreview } from "./ScreenPreview";
import type { PreviewGameState, PreviewScreenId } from "./preview-intent";
import { StageContext } from "../v2/stage";
import { setSceneStepIndex, useSceneStepIndex, useThemeGameState, useThemeScreen, useThemeStylePreview } from "../v2/stage";
import { stepKindKey, stepSummary } from "../scene/model";
import { PREVIEW_SCREENS, type PreviewScreenId as PScreen } from "./preview-intent";
import { themeForEditing } from "../theme/defaults";

const TAB_ICONS: Record<string, string> = { scenes: "clapperboard", theme: "layout-template", assets: "images", characters: "user-round", project: "settings" };
const TABS: { id: Tab; labelKey: Parameters<typeof t>[0] }[] = [
  { id: "scenes", labelKey: "shell.tab.scenes" },
  { id: "theme", labelKey: "shell.tab.theme" },
  { id: "assets", labelKey: "shell.tab.assets" },
  { id: "characters", labelKey: "shell.tab.characters" },
  { id: "project", labelKey: "shell.tab.project" },
];


function stripPreviewColors(screen: PreviewScreenId, theme: Record<string, any>) {
  const color = (value: unknown, fallback: string) => (typeof value === "string" && value ? value : fallback);
  if (screen === "game") {
    return {
      bg: color(theme?.dialogue?.box?.color ?? theme?.title?.background_color, "#080a12"),
      fg: color(theme?.dialogue?.text?.color, "#f6e7cf"),
      accent: color(theme?.dialogue?.box?.border?.color ?? theme?.dialogue?.box?.color, "#7896d2"),
    };
  }
  if (screen === "title" || screen === "splash") {
    return {
      bg: color(theme?.title?.background_color, "#1d2433"),
      fg: color(theme?.title?.text?.color ?? theme?.title?.button?.normal?.text?.color, "#f6e7cf"),
      accent: color(theme?.title?.button?.normal?.color ?? theme?.dialogue?.box?.color, "#3a2618"),
    };
  }
  return {
    bg: color(theme?.menus?.chrome?.background ?? theme?.save_slots?.card?.background ?? theme?.title?.background_color, "#1d2433"),
    fg: color(theme?.menus?.button?.normal?.text?.color ?? theme?.dialogue?.text?.color, "#f6e7cf"),
    accent: color(theme?.menus?.button?.normal?.color ?? theme?.save_slots?.card?.background, "#3a2618"),
  };
}

export function Shell() {
  useI18n();
  const { locale } = useI18n();
  const screenPrefix = locale === "ru" ? "Экран предпросмотра" : "Preview screen";
  const [prevTab, setPrevTab] = useState<Tab>("scenes");
  const [pendingDrop, setPendingDrop] = useState<File[] | null>(null);
  const {
    snapshot,
    tab,
    sceneView,
    sceneId,
    dirty,
    canUndo,
    canRedo,
    saving,
    editingBlocked,
    error,
    errorAction,
    errorProblems,
    errorPreviewSource,
    notice,
    setTab,
    setSceneView,
    selectScene,
    save,
    clearNotices,
    infoMock,
    startPreview,
    runtimeIssues,
  } = useEditor();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const state = useEditor.getState();
      if (state.tab === "scenes" && state.sceneView === "graph") { state.setSceneView("editor"); return; }
      if (state.tab !== "problems" && state.tab !== "export") return;
      setTab(prevTab === "problems" || prevTab === "export" ? "scenes" : prevTab);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setTab, prevTab]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSaveShortcut(event)) return;
      event.preventDefault();
      const state = useEditor.getState();
      if (!saveDisabled(state.saving, state.dirty)) void state.save();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (isEditableTarget(event.target)) return;
      const action = historyShortcutAction(event);
      if (!action) return;
      const state = useEditor.getState();
      if (!state.snapshot || state.saving || state.editingBlocked) return;
      event.preventDefault();
      if (action === "undo") state.undo();
      else state.redo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    document.querySelector<HTMLElement>(".v2-panel .content")?.scrollTo({ top: 0 });
  }, [tab]);

  useEffect(() => {
    const begin = () => {
      const state = useEditor.getState();
      if (!state.snapshot || state.saving || state.editingBlocked) return;
      state.beginHistoryGroup();
    };
    const end = () => useEditor.getState().endHistoryGroup();
    window.addEventListener("focusout", end, true);
    window.addEventListener("pointerdown", begin, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
    return () => {
      window.removeEventListener("focusout", end, true);
      window.removeEventListener("pointerdown", begin, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
    };
  }, []);

  useEffect(() => {
    const over = (event: DragEvent) => event.preventDefault();
    const drop = (event: DragEvent) => {
      event.preventDefault();
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      setPendingDrop(files);
      setTab("assets");
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [setTab]);

  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const [sceneStep] = useSceneStepIndex();
  const [themeScreen, setThemeScreen] = useThemeScreen<PreviewScreenId>();
  const [themeGameState, setThemeGameState] = useThemeGameState<PreviewGameState>();
  const [stylePreviewTheme] = useThemeStylePreview<Record<string, any> | null>();
  const stripTheme = stylePreviewTheme ?? themeForEditing(snapshot?.theme ?? null);

  const [fallbackScreen, setFallbackScreen] = useState<PreviewScreenId>("title");
  const [fallbackState, setFallbackState] = useState<PreviewGameState>("normal");
  const fallbackTheme = useMemo(() => themeForEditing(snapshot?.theme ?? null), [snapshot?.theme]);

  useEffect(() => {
    if (tab !== "assets" || !pendingDrop) return;
    const files = pendingDrop;
    setPendingDrop(null);
    window.dispatchEvent(new CustomEvent("vn-assets-drop", { detail: files }));
  }, [tab, pendingDrop]);

  const tutorialInfo = useEditor((state) => state.tutorialInfo);
  const tutorialPath = useEditor((state) => state.path);
  const tutorialPanelOpen = useEditor((state) => state.tutorialPanelOpen);
  const tutorialDocked = Boolean(
    tutorialPanelOpen && tutorialInfo?.available && isTutorialProjectPath(tutorialPath, tutorialInfo),
  );
  if (!snapshot) return null;
  function runHistory(action: "undo" | "redo") {
    const active = document.activeElement;
    if (active instanceof HTMLElement && isEditableTarget(active)) active.blur();
    const state = useEditor.getState();
    if (action === "undo") state.undo();
    else state.redo();
  }
  const errorText = errorPreviewSource
    ? t(`preview.validation.${errorPreviewSource}` as Parameters<typeof t>[0])
    : error;
  const project = snapshot.project;
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  const allIssues = [...snapshot.issues, ...runtimeIssues];
  const problems = allIssues.length;

  const activeScene = sceneId ? project.scenes[sceneId] : undefined;
  function openOverlay(next: Tab) {
    if (tab !== "problems" && tab !== "export") setPrevTab(tab);
    setTab(next);
  }
  function closeOverlay() {
    if (tab === "scenes" && sceneView === "graph") setSceneView("editor");
    else setTab(prevTab === "problems" || prevTab === "export" ? "scenes" : prevTab);
  }
  const previewInTab = tab === "scenes" || tab === "theme";
  return (
    <div className={`shell v2-shell${tutorialDocked ? " with-tutorial-panel" : ""}`}>
      <header className="topbar">
        <div>
          <strong>{project.meta.title}</strong>
          {dirty && <span className="dirty" title={t("shell.unsavedTitle")}> ●</span>}
          {infoMock && <span className="badge">{t("app.mock")}</span>}
        </div>
        <label className="v2-scene-switch">
          <span className="v2-sr">{t("scene.title")}</span>
          <select aria-label={t("scene.title")} value={sceneId ?? ""} onChange={(e) => selectScene(e.target.value)}>
            {scenes.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <div className="actions">
          <HelpMenu />
          <LanguageSwitch />
          <button
            data-testid="history-undo"
            disabled={!canUndo || saving || editingBlocked}
            title={t("shell.undoTitle")}
            onClick={() => runHistory("undo")}
          >
            {t("shell.undo")}
          </button>
          <button
            data-testid="history-redo"
            disabled={!canRedo || saving || editingBlocked}
            title={t("shell.redoTitle")}
            onClick={() => runHistory("redo")}
          >
            {t("shell.redo")}
          </button>
          <button
            className="primary"
            disabled={saveDisabled(saving, dirty) || editingBlocked}
            onClick={() => void save()}
          >
            {saving ? t("common.saving") : t("common.save")}
          </button>
          <button
            disabled={saving}
            title={t("shell.savePlayTitle")}
            onClick={() => void startPreview()}
          >
            {t("shell.playFromHere")}
          </button>
          <button
            className={tab === "problems" ? "active" : ""}
            aria-label={t("shell.tab.problems")}
            onClick={() => openOverlay("problems")}
          >
            {t("shell.tab.problems")}{problems > 0 ? ` (${problems})` : ""}
          </button>
          <button
            className={tab === "export" ? "active" : ""}
            aria-label={t("shell.tab.export")}
            onClick={() => openOverlay("export")}
          >
            {t("shell.tab.export")}
          </button>
        </div>
      </header>

      {error ? (
        <div className="error" role="status">
          {errorText}
          {errorAction && <span className="error-action"> — {errorAction}</span>}
          {errorProblems && (
            <>
              {" "}
              <a
                href="#problems"
                className="link"
                onClick={(event) => {
                  event.preventDefault();
                  setTab("problems");
                }}
              >
                {t("preview.openProblems")}
              </a>
            </>
          )}{" "}
          <button onClick={clearNotices}>{t("common.dismiss")}</button>
        </div>
      ) : notice ? (
        <div className="notice" role="status">
          {notice}{" "}
          <button onClick={clearNotices}>{t("common.dismiss")}</button>
        </div>
      ) : null}

      <StageContext.Provider value={stageEl}>
        <div className="body">
          <nav className="rail" aria-label={t("shell.tab.scenes")}>
            {TABS.map((item) => (
              <button
                key={item.id}
                className={tab === item.id ? "active" : ""}
                aria-label={t(item.labelKey)}
                title={t(item.labelKey)}
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => setTab(item.id)}
              >
                <img src={`/icons/v2/${TAB_ICONS[item.id]}.svg`} alt="" aria-hidden="true" />
                <span>{t(item.labelKey)}</span>
              </button>
            ))}
          </nav>

          <section className="v2-center">
            <div className={`v2-stage${previewInTab ? "" : " v2-stage-fallback"}`} ref={setStageEl} data-testid="v2-stage">
              {tab === "scenes" && sceneView === "graph" && (
                <div className="v2-window v2-graph-window"><div className="v2-window-head"><strong>{t("shell.branchingGraph")}</strong><button type="button" aria-label={t("common.close")} data-testid="v2-window-close" onClick={closeOverlay}>✕</button></div><GraphView /></div>
              )}
              {tab === "problems" && <div className="v2-window" data-testid="v2-window"><div className="v2-window-head"><strong>{t("shell.tab.problems")}</strong><button type="button" aria-label={t("common.close")} data-testid="v2-window-close" onClick={closeOverlay}>✕</button></div><ProblemsPanel /></div>}
              {tab === "export" && <div className="v2-window" data-testid="v2-window"><div className="v2-window-head"><strong>{t("shell.tab.export")}</strong><button type="button" aria-label={t("common.close")} data-testid="v2-window-close" onClick={closeOverlay}>✕</button></div><ExportScreen /></div>}
              {!previewInTab && snapshot && (
                <ScreenPreview
                  theme={fallbackTheme}
                  screen={fallbackScreen}
                  gameState={fallbackState}
                  onScreen={setFallbackScreen}
                  onGameState={setFallbackState}
                />
              )}
            </div>
            <div className="v2-strip" data-testid="v2-strip" aria-label={t("scene.steps")}>
              {tab === "scenes" && activeScene ? activeScene.steps.map((step, index) => (
                <button
                  key={step.id}
                  type="button"
                  aria-label={`${t("scene.step")} ${index + 1}: ${t(stepKindKey(step.type))}`}
                  className={index === sceneStep ? "v2-strip-card active" : "v2-strip-card"}
                  onClick={() => setSceneStepIndex(index)}
                >
                  <span>{index + 1}</span>
                  <b>{t(stepKindKey(step.type))}</b>
                  <em>{stepSummary(step, snapshot.project.meta.variables)}</em>
                </button>
              )) : tab === "theme" || tab === "scenes" ? PREVIEW_SCREENS.map((id) => {
                const palette = stripPreviewColors(id, stripTheme);
                const style = { "--thumb-bg": palette.bg, "--thumb-fg": palette.fg, "--thumb-accent": palette.accent } as CSSProperties;
                return (
                <button key={id} type="button" aria-label={`${screenPrefix}: ${t(("preview.screen." + id) as Parameters<typeof t>[0])}`} className={`v2-strip-card with-thumb${themeScreen === id ? " active" : ""}`} data-testid={`strip-card-${id}`} data-style-preview={stylePreviewTheme ? "1" : "0"} style={style} onClick={() => setThemeScreen(id as PreviewScreenId)}>
                  <i className="v2-strip-thumb" aria-hidden="true"><span /></i>
                  <b>{t(("preview.screen." + id) as Parameters<typeof t>[0])}</b>
                </button>
                );
              }) : PREVIEW_SCREENS.map((id) => (
                <button key={id} type="button" aria-label={`${screenPrefix}: ${t(("preview.screen." + id) as Parameters<typeof t>[0])}`} className={fallbackScreen === id ? "v2-strip-card active" : "v2-strip-card"} onClick={() => setFallbackScreen(id as PreviewScreenId)}>
                  <b>{t(("preview.screen." + id) as Parameters<typeof t>[0])}</b>
                </button>
              ))}
              {tab === "theme" && themeScreen === "game" && (
                <div className="v2-strip-with" data-testid="show-it-with">
                  <span>{locale === "ru" ? "Показать с" : "Show it with"}</span>
                  {(["normal", "choice", "end", "no_quicksave", "empty_backlog", "nothing_to_skip", "toast"] as PreviewGameState[]).map((state) => (
                    <button
                      key={state}
                      type="button"
                      className={themeGameState === state ? "v2-strip-card active" : "v2-strip-card"}
                      data-testid={`show-with-${state}`}
                      onClick={() => setThemeGameState(state)}
                    >
                      <b>{t(("preview.state." + state) as Parameters<typeof t>[0])}</b>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <aside className="v2-panel" data-testid="v2-panel">
            <main className="content">
              {tab === "scenes" && (
                <div className="scene-workspace">
                  <div className="view-toggle">
                    <button
                      className={sceneView === "editor" ? "active" : ""}
                      onClick={() => setSceneView("editor")}
                    >
                      {t("shell.sceneEditor")}
                    </button>
                    <button
                      className={sceneView === "graph" ? "active" : ""}
                      onClick={() => setSceneView("graph")}
                    >
                      {t("shell.branchingGraph")}
                    </button>
                  </div>
                  {sceneView === "graph" ? null : <SceneEditor />}
                </div>
              )}

              {tab === "project" && <ProjectScreen />}
              {tab === "characters" && <CharactersScreen />}
              {tab === "assets" && <AssetsScreen />}
              {tab === "theme" && <ThemeScreen />}

            </main>
            <TutorialPanel />
          </aside>
        </div>
      </StageContext.Provider>

      <footer className="status">
        <span>{tp("problems.count", allIssues.length)}</span>
        <span>{saving ? t("common.saving") : dirty ? t("common.unsaved") : t("common.saved")}</span>
      </footer>
    </div>
  );
}
