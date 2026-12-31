import { useEffect, useRef } from "react";
import { t } from "../i18n";
import { presentError } from "../problems/present";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";

/** Always the date and the time ("31 December, 10:42"): two copies are easy to compare. */
function copyTime(ms: number, locale: string): string {
  const of = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "en-GB", options).format(new Date(ms));
  return `${of({ day: "numeric", month: "long" })}, ${of({ hour: "2-digit", minute: "2-digit" })}`;
}

export function RecoveryPrompt() {
  const { locale } = useI18n();
  const prompt = useEditor((state) => state.recoveryPrompt);
  const restoreRecovery = useEditor((state) => state.restoreRecovery);
  const discardRecovery = useEditor((state) => state.discardRecovery);
  const setRecoveryAside = useEditor((state) => state.setRecoveryAside);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!prompt) return;
    const previous = document.activeElement as HTMLElement | null;
    const background = Array.from(document.querySelectorAll<HTMLElement>(".shell, .welcome"));
    background.forEach((element) => element.setAttribute("inert", ""));
    const panel = panelRef.current;
    const buttons = () =>
      Array.from(panel?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    buttons()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key !== "Tab") return;
      const list = buttons();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel?.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      background.forEach((element) => element.removeAttribute("inert"));
      previous?.focus?.();
    };
  }, [prompt]);

  if (!prompt) return null;
  const time = copyTime(prompt.savedAtMs, locale);
  const aside = prompt.aside !== null;

  return (
    <div
      className="modal confirm-modal recovery-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-title"
      data-testid="recovery-prompt"
    >
      <div className="panel confirm-dialog recovery-panel" ref={panelRef}>
        <h3 id="recovery-title">{t(aside ? "recovery.aside.title" : "recovery.title")}</h3>
        <p>{aside ? t("recovery.aside.foundAt", { time }) : t("recovery.foundAt", { time, title: prompt.projectTitle })}</p>
        {prompt.earlierMs !== null && (
          <p data-testid="recovery-earlier">{t("recovery.earlier", { time: copyTime(prompt.earlierMs, locale) })}</p>
        )}
        {prompt.diskChanged && (
          <div className="recovery-warning" data-testid="recovery-disk-changed">
            <strong>{t("recovery.diskChanged", { time })}</strong>
            <span>{t("recovery.diskChangedWarning")}</span>
          </div>
        )}
        {prompt.otherInstanceAlive && (
          <p className="recovery-warning" data-testid="recovery-other-window">
            {presentError(
              {
                code: "recovery.other_window",
                params: prompt.otherPid != null ? { pid: String(prompt.otherPid) } : {},
                details:
                  prompt.otherPid != null ? `pid ${prompt.otherPid}` : undefined,
              },
              locale,
            ).message}
          </p>
        )}
        <div className="confirm-actions">
          <button
            type="button"
            className="primary"
            data-testid="recovery-restore"
            onClick={() => restoreRecovery()}
          >
            {prompt.diskChanged ? t("recovery.restoreOverwrite") : t("recovery.restore")}
          </button>
          <button type="button" data-testid="recovery-open-saved" aria-describedby="recovery-open-saved-hint" onClick={() => void setRecoveryAside()}>
            {t("recovery.openSaved")}
          </button>
          {/* The copy of another open window is not ours to remove. */}
          {!prompt.otherInstanceAlive && (
            <button type="button" data-testid="recovery-discard" onClick={() => void discardRecovery()}>
              {t(aside ? "recovery.aside.discard" : "recovery.discard")}
            </button>
          )}
        </div>
        <p className="recovery-hint" id="recovery-open-saved-hint">{t("recovery.openSavedHint")}</p>
        {prompt.notKept && <p className="broken-bad" role="alert">{presentError({ code: "recovery.write_failed" }, locale).message}</p>}
      </div>
    </div>
  );
}
