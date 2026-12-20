import { useState } from "react";
import { useI18n } from "../I18nProvider";

export type ErrorDetails = { code: string; path?: string; raw?: string; line?: number; column?: number; details?: string; message?: string };

/** Bug-report details belong to an error (Problems, a red banner), never to an
 * ordinary zone or settings panel. */
export function showErrorDetails(context: "error" | "panel", hasDetails: boolean): boolean {
  return context === "error" && hasDetails;
}

export function DetailsFold({ details, className = "", context = "error" }: { details: ErrorDetails; className?: string; context?: "error" | "panel" }) {
  const { locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const ru = locale === "ru";
  if (!showErrorDetails(context, true)) return null;
  const lines = [
    `code: ${details.code}`,
    details.path ? `path: ${details.path}` : "",
    details.line ? `line: ${details.line}${details.column ? `:${details.column}` : ""}` : "",
    details.raw ? `raw: ${details.raw}` : "",
    details.details ? details.details : "",
    !details.raw && details.message ? details.message : "",
  ].filter(Boolean);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { setCopied(false); }
  };
  return (
    <details className={`v2-details ${className}`} data-testid="details-fold">
      <summary>{ru ? "Подробности для сообщения об ошибке" : "Details for bug reports"}</summary>
      <div className="v2-details-body">
        <pre data-testid="details-text">{lines.join("\n")}</pre>
        <button type="button" className="small" data-testid="details-copy" onClick={() => void copy()}>{copied ? (ru ? "Скопировано" : "Copied") : (ru ? "Скопировать" : "Copy")}</button>
      </div>
    </details>
  );
}
