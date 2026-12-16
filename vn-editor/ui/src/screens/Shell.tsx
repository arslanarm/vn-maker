import { useEffect, useState } from "react";
import { t, tp } from "../i18n";
import { useI18n } from "../I18nProvider";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { targetActionLabel } from "../problems/present";
import type { FixTarget } from "../gen/FixTarget";
import { HelpMenu, TutorialPanel } from "../tutorial/TutorialUI";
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

const TABS: { id: Tab; labelKey: Parameters<typeof t>[0] }[] = [
  { id: "scenes", labelKey: "shell.tab.scenes" },
  { id: "project", labelKey: "shell.tab.project" },
  { id: "characters", labelKey: "shell.tab.characters" },
  { id: "assets", labelKey: "shell.tab.assets" },
  { id: "theme", labelKey: "shell.tab.theme" },
  { id: "problems", labelKey: "shell.tab.problems" },
  { id: "export", labelKey: "shell.tab.export" },
];

export function Shell() {
  useI18n();
  const { locale } = useI18n();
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
    errorTarget,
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
  function applyErrorTarget(target: FixTarget) {
    const state = useEditor.getState();
    switch (target.kind) {
      case "project_field":
        state.setTab("project");
        break;
      case "export_target":
        state.setTab("export");
        break;
      case "story_field":
        state.selectScene(target.sceneId);
        state.setTab("scenes");
        state.setSceneView("editor");
        break;
      case "story_scene":
        state.selectScene(target.sceneId);
        state.setTab("scenes");
        break;
      case "theme_field":
        state.setTab("theme");
        break;
      case "asset":
        state.setTab("assets");
        break;
      case "screens_field":
      case "screens_element":
        state.setTab("theme");
        break;
      default:
        break;
    }
  }
  const project = snapshot.project;
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  const allIssues = [...snapshot.issues, ...runtimeIssues];
  const problems = allIssues.length;

  return (
    <div className={`shell${tutorialDocked ? " with-tutorial-panel" : ""}`}>
      <header className="topbar">
        <div>
          <strong>{project.meta.title}</strong>
          {dirty && <span className="dirty" title={t("shell.unsavedTitle")}> ●</span>}
          {infoMock && <span className="badge">{t("app.mock")}</span>}
        </div>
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
          {!errorProblems && errorTarget && (
            <>
              <button
                type="button"
                className="link"
                onClick={() => applyErrorTarget(errorTarget)}
              >
                {targetActionLabel(errorTarget, locale)}
              </button>{" "}
            </>
          )}
          <button onClick={clearNotices}>{t("common.dismiss")}</button>
        </div>
      ) : notice ? (
        <div className="notice" role="status">
          {notice}{" "}
          <button onClick={clearNotices}>{t("common.dismiss")}</button>
        </div>
      ) : null}

      <div className="body">
        <nav className="rail">
          {TABS.map((item) => (
            <button
              key={item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              {t(item.labelKey)}
              {item.id === "problems" && problems > 0 && (
                <span className="count">{problems}</span>
              )}
            </button>
          ))}
        </nav>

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
              {sceneView === "graph" ? <GraphView /> : <SceneEditor />}
            </div>
          )}

          {tab === "project" && <ProjectScreen />}
          {tab === "characters" && <CharactersScreen />}
          {tab === "assets" && <AssetsScreen />}
          {tab === "theme" && <ThemeScreen />}
          {tab === "problems" && <ProblemsPanel />}
          {tab === "export" && <ExportScreen />}
        </main>
      </div>
      <TutorialPanel />

      <footer className="status">
        <span>{tp("problems.count", allIssues.length)}</span>
        <span>{saving ? t("common.saving") : dirty ? t("common.unsaved") : t("common.saved")}</span>
      </footer>
    </div>
  );
}
