function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/// Tauri commands reject with `CommandError { code, message }`, not an Error.
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (isRecord(error)) {
    if (typeof error.message === "string" && error.message.trim() !== "") {
      return error.message;
    }
    if (typeof error.error === "string" && error.error.trim() !== "") {
      return error.error;
    }
    try {
      const json = JSON.stringify(error);
      if (json && json !== "{}") return json;
    } catch {
      /* fall through */
    }
  }
  return String(error);
}
