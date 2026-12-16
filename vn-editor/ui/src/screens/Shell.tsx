import { useEffect, useMemo, useState } from "react";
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
import { setSceneStepIndex } from "../v2/stage";
import { themeForEditing } from "../theme/defaults";

const TABS: { id: Tab; labelKey: Parameters<typeof t>[0] }[] = [
  { id: "scenes", labelKey: "shell.tab.scenes" },
  { id: "theme", labelKey: "shell.tab.theme" },
  { id: "assets", labelKey: "shell.tab.assets" },
  { id: "characters", labelKey: "shell.tab.characters" },
  { id: "project", labelKey: "shell.tab.project" },
];

export function Shell() {
  useI18n();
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
      setTab("assets");
      window.dispatchEvent(new CustomEvent("vn-assets-drop", { detail: files }));
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [setTab]);

  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const [fallbackScreen, setFallbackScreen] = useState<PreviewScreenId>("title");
  const [fallbackState, setFallbackState] = useState<PreviewGameState>("normal");
  const fallbackTheme = useMemo(() => themeForEditing(snapshot?.theme ?? null), [snapshot?.theme]);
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
            onClick={() => setTab("problems")}
          >
            {t("shell.tab.problems")}{problems > 0 ? ` (${problems})` : ""}
          </button>
          <button
            className={tab === "export" ? "active" : ""}
            aria-label={t("shell.tab.export")}
            onClick={() => setTab("export")}
          >
            {t("shell.tab.export")}
          </button>
        </div>
      </header>

      {error ? (
        <div className="error" role="status">
          {errorText}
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
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => setTab(item.id)}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </nav>

          <section className="v2-center">
            <div className={`v2-stage${previewInTab ? "" : " v2-stage-fallback"}`} ref={setStageEl} data-testid="v2-stage">
              {tab === "scenes" && sceneView === "graph" && (
                <div className="v2-window v2-graph-window"><GraphView /></div>
              )}
              {tab === "problems" && <div className="v2-window"><ProblemsPanel /></div>}
              {tab === "export" && <div className="v2-window"><ExportScreen /></div>}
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
                  className="v2-strip-card"
                  onClick={() => setSceneStepIndex(index)}
                >
                  <span>{index + 1}</span>
                  <b>{step.id}</b>
                  <em>{step.type}</em>
                </button>
              )) : [
                { id: "title", label: t("preview.screen.title") },
                { id: "game", label: t("preview.screen.game") },
                { id: "pause", label: t("preview.screen.pause") },
                { id: "save", label: t("preview.screen.save") },
              ].map((item) => (
                <button key={item.id} type="button" aria-label={`Preview screen: ${item.label}`} className={fallbackScreen === item.id ? "v2-strip-card active" : "v2-strip-card"} onClick={() => { if (tab !== "theme" && tab !== "scenes") setFallbackScreen(item.id as PreviewScreenId); }}>
                  <b>{item.label}</b>
                </button>
              ))}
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
