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

function ruSentence(issue: Issue): string | null {
  const params = issue.params ?? {};
  const value = params.value;
  const scene = params.scene_title ?? params.scene;
  const step = params.step;
  const where =
    (scene ? ` в сцене «${scene}»` : "") + (step ? `, шаг ${step}` : "");
  switch (issue.kind) {
    case "missing_asset":
    case "theme_missing_asset":
      return value ? `Не найден файл \`${value}\`${where}.` : null;
    case "invalid_asset_path":
    case "theme_invalid_asset_path":
      return value ? `Некорректный путь к файлу \`${value}\`${where}.` : null;
    case "invalid_id":
      return value ? `Некорректный id «${value}»${where}.` : null;
    case "duplicate_id":
      return value ? `Повторяющийся id «${value}»${where}.` : null;
    case "unknown_character":
      return value ? `Неизвестный персонаж «${value}»${where}.` : null;
    case "unknown_expression":
      return value ? `Неизвестное выражение «${value}»${where}.` : null;
    case "unknown_variable":
      return value ? `Неизвестная переменная «${value}»${where}.` : null;
    case "type_mismatch":
      return value ? `Неверный тип значения «${value}» в поле ${issue.field}${where}.` : null;
    case "unreachable_scene":
      return scene ? `Сцена «${scene}» недостижима из начальной.` : null;
    case "cycle":
      return scene ? `Сцена «${scene}» зациклена без диалога.` : null;
    case "dead_end":
      return value ? `Тупик: «${value}»${where}.` : null;
    case "missing_start_scene":
      return value ? `Начальная сцена «${value}» не найдена.` : null;
    case "missing_credits":
      return "Добавьте CREDITS.md с источниками и лицензиями ассетов.";
    case "unrenderable_characters":
      return value ? `Шрифт «${value}» не содержит нужных символов.` : null;
    case "font_fallback":
      return "Для экспорта не найден полноценный шрифт.";
    case "theme_value":
      return `Неверное значение темы в поле ${issue.field}.`;
    case "theme_missing_font_license":
      return value ? `Не найдена лицензия шрифта «${value}».` : null;
    default:
      return null;
  }
}

export function issueText(issue: Issue): string {
  if (getLocale() === "en") return issue.message;
  const key = ISSUE_KEYS[issue.kind as IssueKind];
  return ruSentence(issue) ?? (key ? t(key) : issue.message);
}

/// The original English sentence carries the concrete file/path/id detail that
/// Issue does not expose as structured params yet. In Russian it is shown
/// under the translated summary; in English it is already the main line.
export function issueDetail(issue: Issue): string | null {
  if (getLocale() !== "ru") return null;
  if (ruSentence(issue)) return null;
  return ISSUE_KEYS[issue.kind as IssueKind] ? issue.message : null;
}
