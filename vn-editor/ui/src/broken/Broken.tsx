import { Component, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { create } from "zustand";
import { setConfirmBroken } from "../confirm";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";
import { BROKEN_LOG, brokenAgain, errorText, noteRetry } from "./failure";

/** The whole editor is replaced by the screen below: the warning about closing stands there. */
const useBroken = create<{ editor: boolean }>(() => ({ editor: false }));

interface Failure {
  error: unknown;
  at: number;
}

/** What stands in here failed while being drawn (#j8aj5np9): React would take
 * the whole editor away and leave an empty window. The edits live outside
 * React; they are written to the recovery copy at once.
 *
 * `place`: a tab of the editor, or "editor" for all of it. */
export class BrokenBoundary extends Component<{ place: string; children: ReactNode }, { failure: Failure | null; stack: string }> {
  state = { failure: null as Failure | null, stack: "" };

  static getDerivedStateFromError(error: unknown) {
    return { failure: { error, at: Date.now() } };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(BROKEN_LOG, this.props.place, error);
    this.setState({ stack: info.componentStack ?? "" });
  }

  componentDidUpdate(before: { place: string }) {
    // Another tab is another place.
    if (before.place !== this.props.place && this.state.failure) this.reset();
  }

  reset = () => this.setState({ failure: null, stack: "" });

  render() {
    const { failure, stack } = this.state;
    if (!failure) return this.props.children;
    return <BrokenScreen key={failure.at} place={this.props.place} error={failure.error} at={failure.at} stack={stack} onReset={this.reset} />;
  }
}

/** The window of questions: without it nobody can be asked, see `mayClose`. */
export class QuestionBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch(error: unknown) {
    console.error(BROKEN_LOG, "question", error);
    setConfirmBroken(true);
  }

  render() {
    return this.state.broken ? null : this.props.children;
  }
}

function BrokenScreen({ place, error, at, stack, onReset }: { place: string; error: unknown; at: number; stack: string; onReset: () => void }) {
  useI18n();
  const whole = place === "editor";
  const again = brokenAgain(place, at);
  const dirty = useEditor((state) => state.dirty);
  const project = useEditor((state) => state.snapshot !== null);
  const saving = useEditor((state) => state.saving);
  const saveError = useEditor((state) => state.error);
  const closeWarning = useEditor((state) => state.closeWarning);
  const [kept, setKept] = useState<boolean | null>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let here = true;
    void useEditor.getState().keepCopy().then((written) => {
      if (here) setKept(written);
    });
    first.current?.focus();
    return () => { here = false; };
  }, []);
  useEffect(() => {
    if (!whole) return;
    useBroken.setState({ editor: true });
    return () => useBroken.setState({ editor: false });
  }, [whole]);

  const { save, setTab, leaveBroken, closeBroken } = useEditor.getState();
  const retry = () => {
    noteRetry(place);
    onReset();
  };
  const toStart = () => void leaveBroken().then((left) => {
    if (left) onReset();
  });
  const start = { text: t("broken.start"), act: toStart };
  const close = { text: t("broken.close"), act: () => void closeBroken() };
  // After a second failure the way out is another place, not one more try.
  const main = !again ? { text: t("broken.retry"), act: retry }
    : !whole && place !== "scenes" ? { text: t("broken.scenes"), act: () => setTab("scenes") }
      : project ? start : close;

  return (
    <div className={`broken${whole ? " broken-editor" : ""}`} role="alert" data-testid={whole ? "broken-editor" : "broken-area"}>
      <div className="broken-panel">
        <h3>{t(whole ? "broken.title.editor" : "broken.title.area")}</h3>
        <p>{t(again ? "broken.again" : "broken.why")}</p>
        {dirty && kept !== null && <p data-testid="broken-edits">{t(kept ? "broken.kept" : "broken.notKept")}</p>}
        {whole && closeWarning && <p className="broken-bad" data-testid="close-warning">{t("broken.closeWarning")}</p>}
        {whole && saveError && <p className="broken-bad">{saveError}</p>}
        <div className="broken-actions">
          <button ref={first} type="button" className="primary" onClick={main.act}>{main.text}</button>
          {whole && dirty && <button type="button" disabled={saving} onClick={() => void save()}>{t("common.save")}</button>}
          {whole && main !== close && <button type="button" onClick={close.act}>{close.text}</button>}
        </div>
        <Details text={errorText(error, stack)} />
      </div>
    </div>
  );
}

function Details({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard.writeText(text).then(() => {
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }, () => setCopied(false));
  return (
    <details className="broken-details">
      <summary>{t("broken.details")}</summary>
      <pre data-testid="broken-details-text">{text}</pre>
      <button type="button" onClick={copy}>{t(copied ? "broken.copied" : "broken.copy")}</button>
    </details>
  );
}

/** The cross was pressed, the edits are in no copy and no question can be shown. */
export function CloseWarning() {
  useI18n();
  const shown = useEditor((state) => state.closeWarning);
  const elsewhere = useBroken((state) => state.editor);
  if (!shown || elsewhere) return null;
  return (
    <div className="close-warning" role="alert" data-testid="close-warning">
      <span>{t("broken.closeWarning")}</span>
      <button type="button" onClick={() => void useEditor.getState().save()}>{t("common.save")}</button>
    </div>
  );
}
