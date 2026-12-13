import { useState } from "react";
import { useEditor } from "../store";

const RESOLUTIONS = [
  { label: "1280 × 720 (16:9)", width: 1280, height: 720 },
  { label: "1920 × 1080 (16:9)", width: 1920, height: 1080 },
  { label: "1024 × 768 (4:3)", width: 1024, height: 768 },
];

export function Welcome() {
  const { recent, infoMock, saving, error, openDemo, openPath, create, clearNotices } =
    useEditor();
  const [title, setTitle] = useState("");
  const [parent, setParent] = useState("/tmp/vn-editor-project");
  const [resolution, setResolution] = useState(0);
  const [creating, setCreating] = useState(false);
  const picked = RESOLUTIONS[resolution];

  async function pickParent() {
    const folder = await useEditor.getState().api.pickFolder("Choose a folder for the project");
    if (folder) setParent(folder);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await create({
      parent_dir: parent,
      title,
      base_width: picked.width,
      base_height: picked.height,
    });
  }

  return (
    <main className="welcome">
      <header>
        <h1>VN-Maker</h1>
        <p className="muted">Visual novels for artists — no code.</p>
      </header>

      {error && (
        <div className="error" role="alert">
          {error} <button onClick={clearNotices}>Dismiss</button>
        </div>
      )}

      <section className="panel">
        <h2>Open</h2>
        <div className="row">
          <button
            disabled={saving}
            onClick={async () => {
              const folder = await useEditor
                .getState()
                .api.pickFolder("Open a VN-Maker project folder");
              if (folder) await openPath(folder);
            }}
          >
            Open folder…
          </button>
          {infoMock && (
            <button className="primary" disabled={saving} onClick={() => void openDemo()}>
              Open demo project
            </button>
          )}
        </div>
        {recent.length > 0 && (
          <ul className="recent">
            {recent.map((entry) => (
              <li key={entry.path}>
                <button className="link" onClick={() => void openPath(entry.path)}>
                  <strong>{entry.title}</strong>
                  <span className="muted">{entry.path}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>New project</h2>
        {!creating ? (
          <button onClick={() => setCreating(true)}>Create a new project…</button>
        ) : (
          <form onSubmit={submit} className="form">
            <label>
              Title
              <input value={title} onChange={(event) => setTitle(event.target.value)} required />
            </label>
            <label>
              Parent folder
              <div className="row">
                <input value={parent} onChange={(event) => setParent(event.target.value)} required />
                <button type="button" onClick={() => void pickParent()}>
                  Choose…
                </button>
              </div>
            </label>
            <label>
              Base resolution
              <select
                value={resolution}
                onChange={(event) => setResolution(Number(event.target.value))}
              >
                {RESOLUTIONS.map((option, index) => (
                  <option key={option.label} value={index}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="row">
              <button className="primary" type="submit" disabled={saving || !title.trim()}>
                Create
              </button>
              <button type="button" onClick={() => setCreating(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
