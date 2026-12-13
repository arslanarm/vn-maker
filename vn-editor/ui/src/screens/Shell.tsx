import type { Tab } from "../state/editor";
import { useEditor } from "../store";
import { ExportScreen } from "./ExportScreen";
import { GraphView } from "./GraphView";
import { ProblemsPanel } from "./ProblemsPanel";
import { SceneEditor } from "./SceneEditor";

const TABS: { id: Tab; label: string }[] = [
  { id: "scenes", label: "Scenes" },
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
    runtimeIssues,
  } = useEditor();
  if (!snapshot) return null;
  const project = snapshot.project;
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  const problems = snapshot.issues.length + runtimeIssues.length;

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <strong>{project.meta.title}</strong>
          {dirty && <span className="dirty" title="Unsaved changes"> ●</span>}
          {infoMock && <span className="badge">mock</span>}
        </div>
        <div className="actions">
          <button className="primary" disabled={saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button disabled title="Preview arrives in W5-5">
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

          {tab === "characters" && (
            <Placeholder
              title="Characters"
              text={`${Object.keys(project.characters).length} character(s) in this project. The library arrives in W5-2.`}
            />
          )}
          {tab === "assets" && (
            <Placeholder
              title="Assets"
              text={`${snapshot.assets.length} file(s) under assets/. Import and the grid arrive in W5-2.`}
            />
          )}
          {tab === "theme" && (
            <Placeholder title="Theme" text="Theme forms and live preview arrive in W5-5." />
          )}
          {tab === "problems" && <ProblemsPanel />}
          {tab === "export" && <ExportScreen />}
        </main>
      </div>

      <footer className="status">
        <span>
          {snapshot.issues.length + runtimeIssues.length} problem(s)
        </span>
        <span>{saving ? "Saving…" : dirty ? "Unsaved changes" : "Saved"}</span>
      </footer>
    </div>
  );
}

function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <section className="panel grow">
      <h2>{title}</h2>
      <p className="muted">{text}</p>
    </section>
  );
}
