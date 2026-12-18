import { errorMessage, errorPresentation } from "../errors";
import { t, type MessageKey } from "../i18n";
import type { PresentedError } from "../problems/present";

/// What the editor-wide error banner (Shell, Welcome) shows. The store keeps the
/// source, not a ready-made string, so switching en↔ru re-renders the banner
/// (plain-errors §3, lesson F3).
export type StoreErrorSource =
  /// A command/host error, presented through the shared presenter at render time.
  /// `wrap` puts the presented message into a translated sentence (`{message}`).
  /// `fallback` is the text shown when the error has no catalog entry.
  | { kind: "api"; error: unknown; wrap?: MessageKey; fallback?: string }
  /// An editor-side message from the i18n catalog.
  | { kind: "text"; key: MessageKey; params?: Record<string, string> };

export interface StoreErrorView {
  message: string;
  action?: PresentedError["action"];
  details?: PresentedError["details"];
}

/// The banner fields for a store `set()`: `error` stays a plain string snapshot
/// (tests, legacy readers); the banner renders `errorSource` in the current locale.
export function apiErrorFields(
  error: unknown,
  options: { wrap?: MessageKey; fallback?: string } = {},
): { error: string; errorSource: StoreErrorSource } {
  const errorSource: StoreErrorSource = { kind: "api", error, ...options };
  return { error: presentStoreError(errorSource).message, errorSource };
}

export function textErrorFields(
  key: MessageKey,
  params?: Record<string, string>,
): { error: string; errorSource: StoreErrorSource } {
  const errorSource: StoreErrorSource = { kind: "text", key, ...(params ? { params } : {}) };
  return { error: presentStoreError(errorSource).message, errorSource };
}

export function presentStoreError(source: StoreErrorSource): StoreErrorView {
  if (source.kind === "text") {
    return { message: t(source.key, source.params) };
  }
  const presented = errorPresentation(source.error);
  const inner = presented?.message ?? source.fallback ?? errorMessage(source.error);
  const message = source.wrap ? t(source.wrap, { message: inner }) : inner;
  if (!presented) return { message };
  const hasDetails = Boolean(presented.details.raw || presented.details.path || presented.details.code);
  return {
    message,
    ...(presented.action ? { action: presented.action } : {}),
    ...(hasDetails ? { details: presented.details } : {}),
  };
}
