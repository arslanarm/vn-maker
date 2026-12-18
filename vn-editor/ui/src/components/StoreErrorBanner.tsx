import type { ReactNode } from "react";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { navigateToTarget, targetIsFixable } from "../problems/navigate";
import { presentStoreError, type StoreErrorSource } from "../state/storeError";
import { DetailsFold } from "./DetailsFold";

/// The editor-wide error banner (Shell, Welcome). Renders the store's error
/// source in the current locale, so en↔ru re-renders the text, the repair
/// button and the fold. Order: text · action · Details · Dismiss.
export function StoreErrorBanner({
  source,
  text,
  action,
  onDismiss,
  role = "status",
}: {
  source: StoreErrorSource | null;
  /// Shown when there is no source (legacy plain strings) or to override the message.
  text?: string | null;
  /// Replaces the source's repair button (e.g. the preview "Open Problems" link).
  action?: ReactNode;
  onDismiss: () => void;
  role?: "status" | "alert";
}) {
  useI18n();
  const view = source ? presentStoreError(source) : null;
  const message = text ?? view?.message ?? "";
  const target = view?.action?.target;
  return (
    <div className="error" role={role} data-testid="error-banner">
      <span className="error-notice-message">{message}</span>
      {action ??
        (view?.action && target && targetIsFixable(target) && (
          <>
            {" "}
            <button
              type="button"
              className="small export-error-action"
              data-testid="error-banner-action"
              onClick={() => navigateToTarget(target, {})}
            >
              {view.action.label}
            </button>
          </>
        ))}
      {view?.details && <DetailsFold details={view.details} />}{" "}
      <button type="button" onClick={onDismiss}>{t("common.dismiss")}</button>
    </div>
  );
}
