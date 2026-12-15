import type { ReactNode } from "react";
import { previewErrorInfo } from "../errors";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";

/// One rendering path for preview failures: extracts a plain message from
/// host/bridge error objects and offers the Problems action for validation.
export function PreviewErrorNotice({
  error,
  prefixKey = "preview.error",
  testId,
  role = "alert",
  className = "error",
  forceProblems = false,
  children,
}: {
  error: unknown;
  prefixKey?: "preview.error" | "mock.failed" | "error.previewFailed" | null;
  testId?: string;
  role?: "alert" | "status";
  className?: string;
  forceProblems?: boolean;
  children?: ReactNode;
}) {
  useI18n();
  const setTab = useEditor((state) => state.setTab);
  const hasSnapshot = useEditor((state) => state.snapshot !== null);
  const info = previewErrorInfo(error);
  const showProblems = hasSnapshot && (info.openProblems || forceProblems);
  const text = prefixKey ? t(prefixKey, { message: info.message }) : info.message;
  return (
    <div className={className} role={role} data-testid={testId}>
      <span>{text}</span>
      {showProblems && (
        <>
          {" "}
          <a
            href="#problems"
            className="link"
            onClick={(event) => {
              event.preventDefault();
              setTab("problems");
            }}
          >
            {t("preview.openProblems")}
          </a>
        </>
      )}
      {children}
    </div>
  );
}
