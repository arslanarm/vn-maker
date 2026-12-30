import { useEffect, useRef } from "react";
import { useConfirm } from "../confirm";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";
import { useModalWindow } from "./modalWindow";

/** The editor's only window for "are you sure?"; `askConfirm` opens it. */
export function ConfirmDialog() {
  useI18n();
  const question = useConfirm((state) => state.question);
  const answer = useConfirm((state) => state.answer);
  const path = useEditor((state) => state.path);
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // An open question must not let Ctrl+Z, Ctrl+S or Esc through to the editor.
  useModalWindow({ open: question, panel: panelRef, first: cancelRef, cancel: () => answer(false) });

  // The question is about this project: it goes away with it.
  useEffect(() => () => useConfirm.getState().answer(false), [path]);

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
