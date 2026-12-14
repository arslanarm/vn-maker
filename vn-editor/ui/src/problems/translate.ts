import type { Issue } from "../gen/Issue";
import type { IssueKind } from "../gen/IssueKind";
import { getLocale, t, type MessageKey } from "../i18n";

const ISSUE_KEYS: Record<IssueKind, MessageKey> = {
  missing_start_scene: "issue.missing_start_scene",
  invalid_id: "issue.invalid_id",
  invalid_game_id: "issue.invalid_game_id",
  duplicate_id: "issue.duplicate_id",
  unreachable_scene: "issue.unreachable_scene",
  dead_end: "issue.dead_end",
  cycle: "issue.cycle",
  missing_asset: "issue.missing_asset",
  invalid_asset_path: "issue.invalid_asset_path",
  unknown_character: "issue.unknown_character",
  unknown_expression: "issue.unknown_expression",
  unknown_variable: "issue.unknown_variable",
  type_mismatch: "issue.type_mismatch",
  unrenderable_characters: "issue.unrenderable_characters",
  missing_credits: "issue.missing_credits",
  font_fallback: "issue.font_fallback",
  theme_value: "issue.theme_value",
  theme_missing_asset: "issue.theme_missing_asset",
  theme_invalid_asset_path: "issue.theme_invalid_asset_path",
  theme_missing_font_license: "issue.theme_missing_font_license",
};

export function issueText(issue: Issue): string {
  if (getLocale() === "en") return issue.message;
  const key = ISSUE_KEYS[issue.kind as IssueKind];
  return key ? t(key) : issue.message;
}

/// The original English sentence carries the concrete file/path/id detail that
/// Issue does not expose as structured params yet. In Russian it is shown
/// under the translated summary; in English it is already the main line.
export function issueDetail(issue: Issue): string | null {
  if (getLocale() !== "ru") return null;
  return ISSUE_KEYS[issue.kind as IssueKind] ? issue.message : null;
}
