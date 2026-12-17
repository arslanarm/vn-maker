import { t } from "../i18n";
import { errorPresentation } from "../errors";

export interface LocalizedTutorialError {
  code: string;
  message: string;
}

/** Plain localized errors for tutorial/example host or mock failures. */
export function localizeTutorialError(error: unknown): LocalizedTutorialError {
  const presented = errorPresentation(error);
  if (presented) return { code: presented.code, message: presented.message };
  const record = typeof error === "object" && error !== null ? (error as Record<string, unknown>) : null;
  const code = typeof record?.code === "string" ? record.code : "internal";
  switch (code) {
    case "not_found":
      return { code, message: t("tutorial.error.missingResource") };
    case "io":
      return { code, message: t("tutorial.error.io") };
    case "validation":
      return { code, message: t("tutorial.error.validation") };
    default:
      return {
        code,
        message: typeof record?.message === "string" && record.message ? record.message : t("error.unknown"),
      };
  }
}
