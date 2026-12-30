import { useEffect, useRef } from "react";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";
import { createNoticeTimer, type NoticeTimer } from "./noticeTimer";

export const RESTARTED_NOTE_MS = 15_000;

/** The page's process died and the page is here again (#sjvrjnkk): says so,
 * and that the unsaved changes are back when they are. Closes itself; the
 * pointer or the focus on its button holds it. */
export function WindowRestartedNote() {
  useI18n();
  // A question about the unsaved changes comes first.
  const restarted = useEditor((state) => (state.recoveryPrompt ? null : state.windowRestarted));
  const timer = useRef<NoticeTimer | null>(null);
  useEffect(() => {
    if (!restarted) return;
    const created = createNoticeTimer(close, RESTARTED_NOTE_MS);
    timer.current = created;
    return () => created.dispose();
  }, [restarted]);
  if (!restarted) return null;
  return (
    <div className="stage-warning window-restarted" role="status" data-testid="window-restarted">
      <span>{t("shell.restarted")}{restarted.restored && ` ${t("shell.restarted.kept")}`}</span>
      <button
        type="button"
        aria-label={t("common.close")}
        title={t("common.close")}
        onClick={close}
        onPointerEnter={() => timer.current?.pause("pointer")}
        onPointerLeave={() => timer.current?.resume("pointer")}
        onFocus={() => timer.current?.pause("focus")}
        onBlur={() => timer.current?.resume("focus")}
      >
        ×
      </button>
    </div>
  );
}

function close() {
  useEditor.setState({ windowRestarted: null });
}
