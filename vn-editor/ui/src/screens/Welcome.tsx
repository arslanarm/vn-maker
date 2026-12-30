import { useEffect, useState } from "react";
import { getLocale, t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { HelpMenu } from "../components/TutorialUI";
import { useEditor } from "../store";
import { StoreErrorBanner } from "../components/StoreErrorBanner";
import { WindowRestartedNote } from "../components/WindowRestartedNote";

const RESOLUTIONS = [
  { label: "1280 × 720 (16:9)", width: 1280, height: 720 },
  { label: "1920 × 1080 (16:9)", width: 1920, height: 1080 },
  { label: "1024 × 768 (4:3)", width: 1024, height: 768 },
];

export function Welcome() {
  useI18n();
  const { recent, infoMock, saving, error, errorSource, openPath, create, startTutorial, openExample, clearNotices } = useEditor();
  const [title, setTitle] = useState("");
  const [parent, setParent] = useState("");
  const [resolution, setResolution] = useState(0);
  const [creating, setCreating] = useState(useEditor.getState().startsNew);
  // Documents/VN-Maker on every system, asked from the app (QA M6).
  useEffect(() => {
    if (!creating) return;
    let live = true;
    void useEditor.getState().api.defaultProjectsDir().then((dir) => { if (live) setParent((now) => now || dir); }, () => undefined);
    return () => { live = false; };
  }, [creating]);
  const picked = RESOLUTIONS[resolution];
  const exampleLabel = infoMock ? t("welcome.openDemo") : t("welcome.openExample");

  async function pickParent() {
    const folder = await useEditor.getState().api.pickFolder(t("welcome.pickParentFolder"));
    if (folder) setParent(folder);
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await create({ parent_dir: parent, title, base_width: picked.width, base_height: picked.height, lang: getLocale() });
  }
  async function openFolder() {
    const folder = await useEditor.getState().api.pickFolder(t("welcome.pickProjectFolder"));
    if (folder) await openPath(folder);
  }

  return (
    <main className="welcome v2-welcome">
      <section className="v2-welcome-left">
        <header className="v2-welcome-head">
          <h1>{t("welcome.makeTitle")}</h1>
          <p className="v2-welcome-tagline">{t("welcome.makeTagline")}</p>
        </header>
        <WindowRestartedNote />
        {error && <StoreErrorBanner source={errorSource} text={errorSource ? null : error} onDismiss={clearNotices} role="alert" />}
        {recent.length > 0 && (
          <section className="v2-welcome-recents" data-testid="welcome-recents">
            <ul className="recent">
              {recent.map((entry) => <li key={entry.path}><button type="button" className="link" onClick={() => void openPath(entry.path)}><strong>{entry.title}</strong><span className="muted">{entry.path}</span></button></li>)}
            </ul>
            <div className="v2-welcome-mini-actions">
              <button type="button" className="primary v2-welcome-mini" data-testid="welcome-start-tutorial" disabled={saving} onClick={() => void startTutorial()}>{t("welcome.startTutorial")}</button>
              <button type="button" className="v2-welcome-mini" data-testid="welcome-open-example" disabled={saving} onClick={() => void openExample()}>{exampleLabel}</button>
              <button type="button" className="v2-welcome-mini" data-testid="welcome-new-empty" onClick={() => setCreating(true)}>{t("welcome.newEmpty")}</button>
            </div>
          </section>
        )}
        {recent.length === 0 && (
          <div className="v2-welcome-rows">
            <article className="v2-welcome-row primary-row" data-testid="welcome-tutorial-card">
              <button type="button" className="primary" data-testid="welcome-start-tutorial" aria-label={t("welcome.startTutorial")} aria-describedby="welcome-hint-tutorial" disabled={saving} onClick={() => void startTutorial()}>
                <strong>{t("welcome.startTutorial")}</strong>
                <small id="welcome-hint-tutorial">{t("welcome.startTutorialHint")}</small>
              </button>
            </article>
            <article className="v2-welcome-row" data-testid="welcome-example-card">
              <button type="button" data-testid="welcome-open-example" aria-label={exampleLabel} aria-describedby="welcome-hint-example" disabled={saving} onClick={() => void openExample()}>
                <strong>{exampleLabel}</strong>
                <small id="welcome-hint-example">{t("welcome.openExampleHint")}</small>
              </button>
            </article>
            <article className="v2-welcome-row" data-testid="welcome-new-card">
              <button type="button" data-testid="welcome-new-empty" aria-label={t("welcome.newEmpty")} aria-describedby="welcome-hint-new" onClick={() => setCreating(true)}>
                <strong>{t("welcome.newEmpty")}</strong>
                <small id="welcome-hint-new">{t("welcome.newEmptyHint")}</small>
              </button>
            </article>
          </div>
        )}
        {creating && (
          <form onSubmit={submit} className="form v2-welcome-form">
            <label>{t("welcome.title")}<input autoFocus data-testid="welcome-title" aria-describedby="welcome-lang-note" value={title} onChange={(event) => setTitle(event.target.value)} required /></label>
            <p className="v2-welcome-lang-note" id="welcome-lang-note" data-testid="welcome-lang-note">{t("welcome.gameLanguage")}</p>
            <label>{t("welcome.parent")}<span className="row"><input data-testid="welcome-parent" value={parent} onChange={(event) => setParent(event.target.value)} required /><button type="button" onClick={() => void pickParent()}>{t("common.choose")}</button></span></label>
            <label>{t("welcome.resolution")}<select value={resolution} onChange={(event) => setResolution(Number(event.target.value))}>{RESOLUTIONS.map((option, index) => <option key={option.label} value={index}>{option.label}</option>)}</select></label>
            <div className="row"><button className="primary" type="submit" disabled={saving || !title.trim()}>{t("welcome.create")}</button><button type="button" onClick={() => setCreating(false)}>{t("common.cancel")}</button></div>
          </form>
        )}
        <div className="v2-welcome-foot">
          <button type="button" className="v2-welcome-open-folder" disabled={saving} onClick={() => void openFolder()}>{t("welcome.openFolder")}</button>
          <div className="v2-welcome-tools"><HelpMenu /><LanguageSwitch /></div>
        </div>
      </section>
      <div className="v2-welcome-art" aria-hidden="true"><img src="/welcome-demo.png" alt="" /></div>
    </main>
  );
}
