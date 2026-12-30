import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { presentError } from "../problems/present";
import { useEditor } from "../store";

/** The project has outgrown the recovery copy (#qf5f34m2): a warning, shown
 * once each time the project is opened, until the artist closes it. */
export function RecoveryTooBigNote() {
  const { locale } = useI18n();
  const tooBig = useEditor((state) => state.recoveryTooBig);
  if (!tooBig) return null;
  return (
    <div className="stage-warning window-restarted" role="status" data-testid="recovery-too-big">
      <span>{presentError({ code: "recovery.too_large", params: tooBig }, locale).message}</span>
      <button type="button" aria-label={t("common.close")} title={t("common.close")} onClick={() => useEditor.setState({ recoveryTooBig: null })}>
        ×
      </button>
    </div>
  );
}
