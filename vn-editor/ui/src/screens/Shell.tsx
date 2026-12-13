import type { Tab } from "../state/editor";
import { useEditor } from "../store";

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
    sceneId,
    dirty,
    saving,
    error,
    notice,
    setTab,
    selectScene,
    save,
    clearNotices,
    infoMock,
  } = useEditor();
  if (!snapshot) return null;
  const project = snapshot.project;
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  const selected = sceneId ? project.scenes[sceneId] : undefined;
  const problems = snapshot.issues.length;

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
            <div className="scenes">
              <section className="list">
                <h2>Scenes</h2>
                <ul>
                  {scenes.map((scene) => (
                    <li key={scene.id}>
                      <button
                        className={scene.id === sceneId ? "scene active" : "scene"}
                        onClick={() => selectScene(scene.id)}
                      >
                        <span>{scene.title}</span>
                        <span className="muted">{scene.id}</span>
                        {scene.id === project.meta.start_scene && (
                          <span className="badge">start</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="panel grow">
                {selected ? (
                  <>
                    <h2>{selected.title}</h2>
                    <p className="muted">
                      {selected.steps.length} step{selected.steps.length === 1 ? "" : "s"} · exit:{" "}
                      {selected.exit.type}
                    </p>
                    <p className="placeholder">
                      The step forms and exit editor arrive in W5-3. The scene is selected and ready.
                    </p>
                  </>
                ) : (
                  <p className="muted">Select a scene.</p>
                )}
              </section>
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
          {tab === "problems" && (
            <section className="panel grow">
              <h2>Problems</h2>
              {snapshot.issues.length === 0 ? (
                <p className="muted">No problems — your story is ready.</p>
              ) : (
                <ul className="issues">
                  {snapshot.issues.map((issue, index) => (
                    <li key={`${issue.field}-${index}`} className={issue.severity}>
                      <span className="badge">{issue.severity}</span>
                      {issue.message}
                      <span className="muted"> {issue.field}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {tab === "export" && (
            <Placeholder title="Export" text="The export dialog arrives in W5-6." />
          )}
        </main>
      </div>

      <footer className="status">
        <span>{snapshot.issues.length} problem(s)</span>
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
