import { useEffect } from "react";
import type { Tab } from "../state/editor";
import { isSaveShortcut, saveDisabled } from "../save";
import { useEditor } from "../store";
import { AssetsScreen } from "./AssetsScreen";
import { CharactersScreen } from "./CharactersScreen";
import { ExportScreen } from "./ExportScreen";
import { GraphView } from "./GraphView";
import { ProblemsPanel } from "./ProblemsPanel";
import { ProjectScreen } from "./ProjectScreen";
import { SceneEditor } from "./SceneEditor";
import { ThemeScreen } from "./ThemeScreen";

const TABS: { id: Tab; label: string }[] = [
  { id: "scenes", label: "Scenes" },
  { id: "project", label: "Project" },
  { id: "characters", label: "Characters" },
  { id: "assets", label: "Assets" },
  { id: "theme", label: "Theme" },
  { id: "problems", label: "Problems" },
  { id: "export", label: "Export" },
];

export function Shell() {
  const {
    snapshot,
    tab,
    sceneView,
    sceneId,
    dirty,
    saving,
    error,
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

  if (!snapshot) return null;
  const project = snapshot.project;
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  const allIssues = [...snapshot.issues, ...runtimeIssues];
  const problems = allIssues.length;

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <strong>{project.meta.title}</strong>
          {dirty && <span className="dirty" title="Unsaved changes"> ●</span>}
          {infoMock && <span className="badge">mock</span>}
        </div>
        <div className="actions">
          <button
            className="primary"
            disabled={saveDisabled(saving, dirty)}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save"}
          </button>
          <button
            disabled={saving}
            title="Save and play from this scene"
            onClick={() => void startPreview()}
          >
            Play from here
          </button>
        </div>
      </header>

      {(error || notice) && (
        <div className={error ? "error" : "notice"} role="status">
          {error ?? notice}{" "}
          <button onClick={clearNotices}>Dismiss</button>
        </div>
      )}

      <div className="body">
        <nav className="rail">
          {TABS.map((item) => (
            <button
              key={item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              {item.label}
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
                  Scene editor
                </button>
                <button
                  className={sceneView === "graph" ? "active" : ""}
                  onClick={() => setSceneView("graph")}
                >
                  Branching graph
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

      <footer className="status">
        <span>{allIssues.length} problem(s)</span>
        <span>{saving ? "Saving…" : dirty ? "Unsaved changes" : "Saved"}</span>
      </footer>
    </div>
  );
}
