import { errorMessage, errorPresentation } from "../errors";
import { navigateToTarget, targetIsFixable } from "../problems/navigate";
import { useI18n } from "../I18nProvider";
import { DetailsFold } from "./DetailsFold";

export function ErrorNotice({ error, testId, className = "error" }: { error: unknown; testId?: string; className?: string }) {
  useI18n();
  if (error === null || error === undefined || error === "") return null;
  const presented = errorPresentation(error);
  const message = presented?.message ?? errorMessage(error);
  const target = presented?.action?.target;
  return (
    <div className={className} role="alert" data-testid={testId}>
      <span className="error-notice-message">{message}</span>
      {presented?.action && target && targetIsFixable(target) && (
        <button type="button" className="link" onClick={() => navigateToTarget(target, {})}>{presented.action.label}</button>
      )}
      {/* A different error starts with its fold closed; en↔ru keeps it. */}
      {presented && <DetailsFold key={`${presented.details.code}|${presented.details.path ?? ""}|${presented.details.raw ?? ""}`} details={presented.details} />}
    </div>
  );
}
