import type { Issue } from "../gen/Issue";
import type { IssueKind } from "../gen/IssueKind";
import { getLocale, hasMessageKey, t, type MessageKey } from "../i18n";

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
  animation_invalid: "issue.animation_invalid",
  animation_frames: "issue.animation_frames",
  animated_gif_raw: "issue.animated_gif_raw",
  screens_invalid: "issue.screens_invalid",
  scene_effect_value: "issue.scene_effect_value",
  insert_invalid_id: "issue.insert_invalid_id",
  insert_missing_asset: "issue.insert_missing_asset",
  insert_invalid_asset_path: "issue.insert_invalid_asset_path",
  insert_unknown_style: "issue.insert_unknown_style",
  insert_value: "issue.insert_value",
  insert_empty_show: "issue.insert_empty_show",
  caption_unknown_style: "issue.caption_unknown_style",
  caption_style_ignored: "issue.caption_style_ignored",
  caption_speaker_forbidden: "issue.caption_speaker_forbidden",
  transition_invalid: "issue.transition_invalid",
  character_placement: "issue.character_placement",
  hotspot_invalid: "issue.hotspot_invalid",
  rich_text_syntax: "issue.rich_text_syntax",
  rich_text_unknown_tag: "issue.rich_text_unknown_tag",
  rich_text_bad_value: "issue.rich_text_bad_value",
  text_control_in_choice: "issue.text_control_in_choice",
  font_fallback: "issue.font_fallback",
  theme_value: "issue.theme_value",
  theme_missing_asset: "issue.theme_missing_asset",
  theme_invalid_asset_path: "issue.theme_invalid_asset_path",
  theme_missing_font_license: "issue.theme_missing_font_license",
};

function phrase(issue: Issue): { key: MessageKey; params: Record<string, string> } | null {
  const key = ISSUE_KEYS[issue.kind as IssueKind];
  if (!key) return null;
  const raw = issue.params ?? {};
  const scene = raw.scene_title ?? raw.scene ?? "";
  const step = raw.step ?? "";
  const whereMap = { scene, step };
  const where =
    scene && step
      ? t("issue.where.scene_step", whereMap)
      : scene
        ? t("issue.where.scene", whereMap)
        : step
          ? t("issue.where.step", whereMap)
          : "";
  const asset = raw.asset ?? raw.value ?? raw.detail ?? "";
  const reason = raw.reason;
  const specific = reason ? `${key}.${reason}` : null;
  const chosen = specific && hasMessageKey(specific) ? specific : `${key}.detail`;
  return {
    key: chosen as MessageKey,
    params: {
      ...raw,
      asset,
      value: asset,
      scene,
      step,
      field: raw.field ?? issue.field,
      where,
      chars: raw.chars ?? "",
      character_name: raw.character_name ?? raw.character ?? "",
      expression: raw.expression ?? "",
      variable: raw.variable ?? "",
      id: raw.id ?? "",
      target: raw.target ?? "",
      expected: raw.expected ?? "",
      actual: raw.actual ?? "",
      allowed: raw.allowed ?? "",
      detail: raw.detail ?? "",
      zoom: raw.zoom ?? "",
      path: raw.path ?? "",
      reason: raw.reason ?? "",
      style:
        raw.style && hasMessageKey(`issue.font_style.${raw.style}`)
          ? t(`issue.font_style.${raw.style}` as MessageKey)
          : raw.style ?? "",
    },
  };
}

const THEME_VALUE_REQUIRED: Record<string, string[]> = {
  range: ["field", "value", "min", "max"],
  color: ["field", "value", "allowed"],
  aspect: ["field", "value", "allowed"],
  too_long: ["field", "length", "max"],
  control_chars: ["field"],
  empty: ["field"],
  duplicate: ["field", "value"],
  extension: ["field", "value", "allowed"],
  count: ["field", "value", "max"],
  min: ["field", "value", "min"],
  enum: ["field", "value", "allowed"],
  not_allowed: ["field", "value", "allowed"],
  max_slots: ["field", "value", "max"],
  storage: ["field", "value", "max"],
  unused_tab: ["field", "value"],
  omitted: ["field", "value"],
  placeholder: ["field", "value"],
  parse: ["field", "detail"],
};

/** Template text for a structured theme_value issue, or null when the reason
 * is unknown or a needed param is missing (caller falls back to the core
 * message; never render a template with an empty «»). */
export function themeValueText(issue: Issue): string | null {
  if (issue.kind !== "theme_value") return null;
  const raw = issue.params ?? {};
  const reason = raw.reason;
  if (!reason) return null;
  const key = `issue.theme_value.${reason}.detail`;
  if (!hasMessageKey(key)) return null;
  const required = THEME_VALUE_REQUIRED[reason];
  if (!required) return null;
  for (const name of required) {
    if (raw[name] === undefined || raw[name] === null) return null;
  }
  return t(key as MessageKey, { ...raw, field: raw.field ?? issue.field });
}

export function issueText(issue: Issue): string {
  if (issue.kind === "theme_value") {
    const text = themeValueText(issue);
    return text !== null ? text : issue.message;
  }
  if (getLocale() === "en") return issue.message;
  const phraseData = phrase(issue);
  return phraseData ? t(phraseData.key, phraseData.params) : issue.message;
}

export function issueDetail(_issue: Issue): string | null {
  // Every known kind is translated from structured params; the English message
  // is only a fallback in issueText for unknown kinds.
  return null;
}
