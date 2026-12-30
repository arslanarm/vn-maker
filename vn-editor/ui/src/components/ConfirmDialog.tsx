import { useEffect, useRef } from "react";
import { useConfirm } from "../confirm";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";

/** The editor's only window for "are you sure?"; `askConfirm` opens it. */
export function ConfirmDialog() {
  useI18n();
  const question = useConfirm((state) => state.question);
  const answer = useConfirm((state) => state.answer);
  const path = useEditor((state) => state.path);
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // Added once, before the shell's own listeners, and first in line for keys:
  // an open question must not let Ctrl+Z, Ctrl+S or Esc through to the editor.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!useConfirm.getState().question) return;
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        useConfirm.getState().answer(false);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        event.preventDefault();
        return;
      }
      if (event.key !== "Tab") return;
      event.preventDefault();
      // The usual listener for this (inputModality) does not get the key.
      document.documentElement.classList.remove("pointer-input");
      const buttons = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = at < 0 ? 0 : (at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // The question is about this project: it goes away with it.
  useEffect(() => () => useConfirm.getState().answer(false), [path]);

  useEffect(() => {
    if (!question) return;
    const previous = document.activeElement as HTMLElement | null;
    const background = Array.from(document.querySelectorAll<HTMLElement>(".shell, .welcome"));
    background.forEach((element) => element.setAttribute("inert", ""));
    cancelRef.current?.focus();
    return () => {
      background.forEach((element) => element.removeAttribute("inert"));
      if (previous?.isConnected) previous.focus();
    };
  }, [question]);

  if (!question) return null;
  return (
    <div className="modal confirm-modal" role="presentation">
      <div
        ref={panelRef}
        className="panel confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        data-testid="confirm-dialog"
      >
        <h3 id="confirm-title">{question.title}</h3>
        <p id="confirm-message">{question.message}</p>
        <div className="confirm-actions">
          <button
            type="button"
            className={question.danger ? "danger strong" : "primary"}
            data-testid="confirm-accept"
            onClick={() => answer(true)}
          >
            {question.action}
          </button>
          {question.other && (
            <button type="button" data-testid="confirm-other" onClick={() => answer("other")}>
              {question.other}
            </button>
          )}
          <button ref={cancelRef} type="button" data-testid="confirm-cancel" onClick={() => answer(false)}>
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
