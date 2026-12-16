import type { Issue } from "../gen/Issue";
import { getLocale } from "../i18n";
import { presentIssue } from "./present";

/// Thin wrapper kept for existing call sites (P3 replaces them with the
/// presenter's action/details); both locales now come from one catalog.
export function issueText(issue: Issue): string {
  return presentIssue(issue, getLocale()).message;
}

export function issueDetail(_issue: Issue): string | null {
  // The details fold data lives on PresentedError.details (P3).
  return null;
}
