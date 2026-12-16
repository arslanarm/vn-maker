import type { ReactNode } from "react";
import { previewErrorInfo } from "../errors";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { presentError, toAppError, type AppError } from "../problems/present";
import type { FixTarget } from "../gen/FixTarget";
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
  const { locale } = useI18n();
  const setTab = useEditor((state) => state.setTab);
  const hasSnapshot = useEditor((state) => state.snapshot !== null);
  const info = previewErrorInfo(error);
  const app = toAppError(error);
  const structured = app.code !== "app.unknown" && app.code !== "validation" && app.code.includes(".");
  const presented = structured ? presentError(app, locale) : null;
  const showProblems = hasSnapshot && (info.openProblems || forceProblems);
  const text = presented
    ? presented.message
    : prefixKey
      ? t(prefixKey, { message: info.message })
      : info.message;
  function navigate(target: FixTarget) {
    const state = useEditor.getState();
    switch (target.kind) {
      case "project_field":
        setTab("project");
        break;
      case "export_target":
        setTab("export");
        break;
      case "story_field":
        state.selectScene(target.sceneId);
        state.setTab("scenes");
        state.setSceneView("editor");
        break;
      case "story_scene":
        state.selectScene(target.sceneId);
        state.setTab("scenes");
        break;
      case "theme_field":
        setTab("theme");
        break;
      case "asset":
        setTab("assets");
        break;
      case "screens_field":
      case "screens_element":
        setTab("theme");
        break;
      default:
        break;
    }
  }
  const action = presented?.action;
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
      {!showProblems && action && (
        <>
          {" "}
          <button
            type="button"
            className="link"
            onClick={() => navigate(action.target)}
          >
            {action.label}
          </button>
        </>
      )}
      {presented && presented.details.raw && (
        <details className="error-details">
          <summary>
            {locale === "ru" ? "Подробности для сообщения об ошибке" : "Details for bug reports"}
          </summary>
          <code>{presented.details.code}</code>
          <pre>{presented.details.raw}</pre>
        </details>
      )}
      {children}
    </div>
  );
}
