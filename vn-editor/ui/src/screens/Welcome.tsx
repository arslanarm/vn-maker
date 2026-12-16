import { useState } from "react";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { HelpMenu } from "../components/TutorialUI";
import { useEditor } from "../store";

const RESOLUTIONS = [
  { label: "1280 × 720 (16:9)", width: 1280, height: 720 },
  { label: "1920 × 1080 (16:9)", width: 1920, height: 1080 },
  { label: "1024 × 768 (4:3)", width: 1024, height: 768 },
];

export function Welcome() {
  useI18n();
  const { recent, infoMock, saving, error, openPath, create, startTutorial, openExample, clearNotices } =
    useEditor();
  const [title, setTitle] = useState("");
  const [parent, setParent] = useState("/tmp/vn-editor-project");
  const [resolution, setResolution] = useState(0);
  const [creating, setCreating] = useState(false);
  const picked = RESOLUTIONS[resolution];

  async function pickParent() {
    const folder = await useEditor.getState().api.pickFolder(t("welcome.pickParentFolder"));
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
        <div className="row spread">
          <h1>{t("app.title")}</h1>
          <div className="row">
            <HelpMenu />
            <LanguageSwitch />
          </div>
        </div>
        <p className="muted">{t("app.tagline")}</p>
      </header>

      {error && (
        <div className="error" role="alert">
          {error} <button onClick={clearNotices}>{t("common.dismiss")}</button>
        </div>
      )}

      <section className="panel welcome-actions">
        <div className="welcome-cards">
          <article className="welcome-card primary-card" data-testid="welcome-tutorial-card">
            <h2>{t("welcome.startTutorial")}</h2>
            <p className="muted">{t("welcome.startTutorialHint")}</p>
            <button
              className="primary"
              data-testid="welcome-start-tutorial"
              disabled={saving}
              onClick={() => void startTutorial()}
            >
              {t("welcome.startTutorial")}
            </button>
          </article>
          <article className="welcome-card" data-testid="welcome-example-card">
            <h2>{t("welcome.openExample")}</h2>
            <p className="muted">{t("welcome.openExampleHint")}</p>
            <button
              data-testid="welcome-open-example"
              disabled={saving}
              onClick={() => void openExample()}
            >
              {infoMock ? t("welcome.openDemo") : t("welcome.openExample")}
            </button>
          </article>
          <article className="welcome-card" data-testid="welcome-new-card">
            <h2>{t("welcome.newEmpty")}</h2>
            <p className="muted">{t("welcome.newEmptyHint")}</p>
            <button data-testid="welcome-new-empty" onClick={() => setCreating(true)}>
              {t("welcome.newEmpty")}
            </button>
          </article>
        </div>
      </section>

      <section className="panel">
        <h2>{t("welcome.open")}</h2>
        <div className="row">
          <button
            disabled={saving}
            onClick={async () => {
              const folder = await useEditor
                .getState()
                .api.pickFolder(t("welcome.pickProjectFolder"));
              if (folder) await openPath(folder);
            }}
          >
            {t("welcome.openFolder")}
          </button>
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
        <h2>{t("welcome.newProject")}</h2>
        {!creating ? (
          <button onClick={() => setCreating(true)}>{t("welcome.createProject")}</button>
        ) : (
          <form onSubmit={submit} className="form">
            <label>
              {t("welcome.title")}
              <input value={title} onChange={(event) => setTitle(event.target.value)} required />
            </label>
            <label>
              {t("welcome.parent")}
              <div className="row">
                <input value={parent} onChange={(event) => setParent(event.target.value)} required />
                <button type="button" onClick={() => void pickParent()}>
                  {t("common.choose")}
                </button>
              </div>
            </label>
            <label>
              {t("welcome.resolution")}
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
                {t("welcome.create")}
              </button>
              <button type="button" onClick={() => setCreating(false)}>
                {t("common.cancel")}
              </button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
