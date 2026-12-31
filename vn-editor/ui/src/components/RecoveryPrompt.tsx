import { useEffect, useRef } from "react";
import { t } from "../i18n";
import { presentError } from "../problems/present";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";

export function RecoveryPrompt() {
  const { locale } = useI18n();
  const prompt = useEditor((state) => state.recoveryPrompt);
  const restoreRecovery = useEditor((state) => state.restoreRecovery);
  const discardRecovery = useEditor((state) => state.discardRecovery);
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
  const time = new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(prompt.savedAtMs));

  return (
    <div
      className="modal confirm-modal recovery-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-title"
      data-testid="recovery-prompt"
    >
      <div className="panel confirm-dialog recovery-panel" ref={panelRef}>
        <h3 id="recovery-title">{t("recovery.title")}</h3>
        <p>{t("recovery.foundAt", { time, title: prompt.projectTitle })}</p>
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
          <button
            type="button"
            data-testid="recovery-discard"
            onClick={() => void discardRecovery()}
          >
            {t("recovery.discard")}
          </button>
        </div>
      </div>
    </div>
  );
}
