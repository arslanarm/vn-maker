// The list blocks of the selected element in All settings and the Design
// inspector (#64yhfa38): settings-screen group items, the save storage
// estimate, player font choices, the caption style and frame, insert styles.
import type { ReactNode } from "react";
import type { Theme } from "../api/types";
import type { Issue } from "../gen/Issue";
import { getLocale } from "../i18n";
import { useEditor } from "../store";
import { formatFileSize } from "../project/exportSteps";
import { matchesIssueField } from "../problems/fieldIssues";
import { builtInSettingName } from "../theme/settingsCatalog";
import {
  MAX_PLAYER_FONT_CHOICES,
  addDefaultCaptionStyle,
  addFontChoice,
  addInsertStyle,
  addOptionGroupItem,
  captionHasFrame,
  hasDefaultCaptionStyle,
  insertStyleIds,
  insertStyleLabel,
  moveOptionGroupItem,
  optionGroupAddable,
  optionGroupIndex,
  optionGroupItems,
  playerFontChoices,
  removeFontChoice,
  removeInsertStyle,
  removeOptionGroupItem,
  resetFontChoices,
  saveStorageEstimate,
  setCaptionFrame,
} from "../theme/themeLists";
import { ListBlock } from "./ListBlock";

/** Where the player's font choices are listed in All settings: the dialogue
 * letters (box, text, speaker name). */
const FONT_CHOICE_OWNERS = new Set(["game.dialogue.box", "game.dialogue.text", "game.dialogue.name"]);

/** Catalog rows a list block replaces (they would be a single `<select>`). */
export const LIST_BLOCK_PATHS = new Set(["options.groups[].items"]);

function optionLabel(id: string, ru: boolean): string {
  return builtInSettingName(id, ru);
}

const NO_ISSUES: Issue[] = [];

function openAllSettingsAt(owner: string, path: string) {
  window.dispatchEvent(new CustomEvent("vn-open-all-settings", { detail: { owner, path, focus: true } }));
}

function select(owner: string | null) {
  useEditor.getState().setVisualSelectedId(owner);
}

/** True when the owner has a list block here (the inspector then doesn't say
 * "no main settings"). Same conditions as `ThemeListBlocks`. */
export function hasThemeListBlocks(owner: string, theme: Theme, where: "inspector" | "all", focusPath?: string | null): boolean {
  if (optionGroupIndex(theme, owner) !== null) return true;
  if (owner === "save.slots" || owner === "save.pages" || owner.startsWith("save.slot.")) return true;
  if (where === "all" && (FONT_CHOICE_OWNERS.has(owner) || (focusPath ?? "").startsWith("fonts."))) return true;
  return owner === "game.hotspots.overlay" || /^game\.insert\./.test(owner);
}

/** A caption frame field (`captions.styles.<id>.frame.*`, also as a catalog pattern). */
export function isCaptionFramePath(path: string): boolean {
  return /^captions\.styles\.[^.]+\.frame\./.test(path);
}

/** The caption style a `game.caption.<id>` owner edits, and whether it has a frame. */
export function captionFrameOwner(owner: string, theme: Theme): { id: string; framed: boolean } | null {
  const caption = owner.match(/^game\.caption\.(.+)$/);
  if (!caption || !theme.captions?.styles?.[caption[1]]) return null;
  return { id: caption[1], framed: captionHasFrame(theme, caption[1]) };
}

/** The add/remove line of a caption's single "Frame" section. Without a frame it
 * is the whole section; with one it sits under the frame fields. */
export function CaptionFrameControl({ theme, id, onTheme }: { theme: Theme; id: string; onTheme: (next: Theme) => void }) {
  const ru = getLocale() === "ru";
  const framed = captionHasFrame(theme, id);
  return (
    <div className="v2-list-row v2-caption-frame" data-testid="list-caption-frame">
      {framed ? (
        <button
          type="button"
          className="danger v2-caption-frame-remove"
          data-testid="list-caption-frame-remove"
          onClick={() => onTheme(setCaptionFrame(theme, id, false))}
        >
          {ru ? "✕ Убрать рамку" : "✕ Remove the frame"}
        </button>
      ) : (
        <>
          <span className="v2-list-label">{ru ? "Без рамки" : "No frame"}</span>
          <span className="v2-list-tools">
            <button type="button" className="v2-list-add" data-testid="list-caption-frame-add" onClick={() => onTheme(setCaptionFrame(theme, id, true))}>
              {ru ? "Добавить рамку" : "Add frame"}
            </button>
          </span>
        </>
      )}
    </div>
  );
}

/** The title of a caption's single "Frame" section. */
export const CAPTION_FRAME_TITLE = { en: "Frame", ru: "Рамка" };

export function ThemeListBlocks({
  owner,
  theme,
  onTheme,
  where,
  focusPath,
  renderIssues,
  part = "all",
}: {
  owner: string;
  theme: Theme;
  onTheme: (next: Theme) => void;
  where: "inspector" | "all";
  /** The inspector puts the save estimate above its rows and the lists below. */
  part?: "top" | "bottom" | "all";
  focusPath?: string | null;
  renderIssues: (issues: Issue[]) => ReactNode;
}) {
  const ru = getLocale() === "ru";
  const issues = useEditor((state) => state.snapshot?.issues ?? NO_ISSUES);
  const themeIssues = (test: (field: string) => boolean) =>
    issues.filter((issue) => issue.kind.startsWith("theme_") && test(issue.field));
  const blocks: ReactNode[] = [];

  // Settings screen: the items of the selected group.
  const lists = part !== "top";
  const groupIndex = optionGroupIndex(theme, owner);
  if (lists && groupIndex !== null) {
    const items = optionGroupItems(theme, groupIndex);
    const addable = optionGroupAddable(theme, groupIndex);
    blocks.push(
      <ListBlock
        key="options-items"
        title={ru ? "Пункты группы" : "Items in the group"}
        current={owner.startsWith("options.widget.") ? owner.slice("options.widget.".length) : undefined}
        testId="list-options-items"
        ordered
        items={items.map((id) => ({ key: id, label: optionLabel(id, ru) }))}
        onMove={(from, to) => onTheme(moveOptionGroupItem(theme, groupIndex, from, to))}
        onRemove={(index) => {
          onTheme(removeOptionGroupItem(theme, groupIndex, index));
          // Removing the setting picked on the preview keeps the group open
          // on its neighbour.
          if (owner === `options.widget.${items[index]}`) {
            const next = items[index + 1] ?? items[index - 1];
            select(next ? `options.widget.${next}` : null);
          }
        }}
        removedText={(label) => (ru ? `«${label}» убран из группы.` : `“${label}” removed from the group.`)}
        add={{
          label: ru ? "+ Добавить пункт" : "+ Add item",
          testId: "list-options-add",
          choices: addable.map((id) => ({ value: id, label: optionLabel(id, ru) })),
          onPick: (id) => onTheme(addOptionGroupItem(theme, groupIndex, id)),
          disabledReason: addable.length === 0 ? (ru ? "Все встроенные настройки уже в меню" : "All built-in settings are already in the menu") : undefined,
        }}
      >
        {renderIssues(
          themeIssues((field) => field === "options.groups" || matchesIssueField(field, `options.groups[${groupIndex}].items`)),
        )}
      </ListBlock>,
    );
  }

  // Saves: how many manual slots and how much browser storage they take.
  if (part !== "bottom" && (owner === "save.slots" || owner === "save.pages" || owner.startsWith("save.slot."))) {
    const estimate = saveStorageEstimate(theme);
    const size = formatFileSize(estimate.bytes, ru ? "ru" : "en");
    blocks.push(
      <div key="save-estimate" className="v2-list-block v2-save-estimate">
        <p className={estimate.overLimit ? "error-text" : "muted"} data-testid="save-storage-estimate">
          {ru
            ? `Ручных слотов: ${estimate.manualSlots} (предел ${estimate.slotLimit}) · примерно ${size} в браузере`
            : `Manual slots: ${estimate.manualSlots} (limit ${estimate.slotLimit}) · about ${size} in the browser`}
        </p>
        {estimate.overStorage && (
          <p className="v2-list-warning" data-testid="save-storage-warning">
            {ru
              ? "Больше 4 МБ: в браузере сохранения могут не поместиться. Уменьшите картинки или число страниц."
              : "Over 4 MB: saves may not fit in a browser. Use smaller pictures or fewer pages."}
          </p>
        )}
      </div>,
    );
  }

  // Fonts the player can choose: in All settings next to the dialogue
  // letters, and while a choice's own fields are open.
  if (lists && where === "all" && (FONT_CHOICE_OWNERS.has(owner) || (focusPath ?? "").startsWith("fonts."))) {
    const choices = playerFontChoices(theme);
    const full = choices.length >= MAX_PLAYER_FONT_CHOICES;
    blocks.push(
      <ListBlock
        key="font-choices"
        title={ru ? "Шрифты на выбор игроку" : "Fonts the player can choose"}
        testId="list-font-choices"
        counter={ru ? `${choices.length} из ${MAX_PLAYER_FONT_CHOICES}` : `${choices.length} of ${MAX_PLAYER_FONT_CHOICES}`}
        items={choices.map((choice, index) => ({
          key: `${index}:${choice.id}`,
          label: choice.label || (ru ? `Вариант ${index + 1}` : `Choice ${index + 1}`),
          onOpen: () => openAllSettingsAt(owner, `fonts.player_choices[${index}].label`),
        }))}
        onRemove={(index) => onTheme(removeFontChoice(theme, index))}
        removedText={(label) => (ru ? `Вариант «${label}» удалён.` : `Choice “${label}” removed.`)}
        add={{
          label: ru ? "+ Вариант шрифта" : "+ Font choice",
          testId: "list-font-choices-add",
          onAdd: () => {
            const added = addFontChoice(theme);
            if (added.index === null) return;
            onTheme(added.theme);
            openAllSettingsAt(owner, `fonts.player_choices[${added.index}].label`);
          },
          disabledReason: full ? (ru ? "Не больше 3 вариантов" : "No more than 3 choices") : undefined,
        }}
        extra={
          choices.length > 0 ? (
            <button type="button" className="danger v2-list-remove" data-testid="list-font-choices-reset" onClick={() => onTheme(resetFontChoices(theme))}>
              {ru ? "Сбросить варианты" : "Reset choices"}
            </button>
          ) : null
        }
      >
        {renderIssues(themeIssues((field) => matchesIssueField(field, "fonts.player_choices")))}
      </ListBlock>,
    );
  }

  // Active zones: the default caption style.
  if (lists && owner === "game.hotspots.overlay") {
    const has = hasDefaultCaptionStyle(theme);
    blocks.push(
      <ListBlock
        key="caption-style"
        title={ru ? "Субтитры" : "Captions"}
        testId="list-caption-style"
        items={has ? [{ key: "default", label: ru ? "Стиль субтитра по умолчанию" : "Default caption style", onOpen: () => select("game.caption.default") }] : []}
        add={
          has
            ? undefined
            : {
                label: ru ? "+ Стиль субтитра по умолчанию" : "+ Default caption style",
                testId: "list-caption-style-add",
                onAdd: () => onTheme(addDefaultCaptionStyle(theme)),
              }
        }
      />,
    );
  }

  // Insert styles: every style, the selected one opens its settings.
  const insert = owner.match(/^game\.insert\.(.+)$/);
  if (lists && insert) {
    const ids = insertStyleIds(theme);
    const keep = ru ? "Обычный стиль нужен всегда" : "The default style is always needed";
    blocks.push(
      <ListBlock
        key="insert-styles"
        title={ru ? "Стили вставок" : "Insert styles"}
        testId="list-insert-styles"
        items={ids.map((id) => ({
          key: id,
          label: insertStyleLabel(id, ids, ru),
          onOpen: id === insert[1] ? undefined : () => select(`game.insert.${id}`),
          keepReason: id === "default" ? keep : undefined,
        }))}
        onRemove={(index) => {
          const id = ids[index];
          onTheme(removeInsertStyle(theme, id));
          if (id === insert[1]) select("game.insert.default");
        }}
        removedText={(label) => (ru ? `${label} удалён.` : `${label} removed.`)}
        current={insert[1]}
        add={{
          label: ru ? "+ Стиль вставки" : "+ Insert style",
          testId: "list-insert-styles-add",
          onAdd: () => {
            const added = addInsertStyle(theme);
            onTheme(added.theme);
            select(`game.insert.${added.id}`);
          },
        }}
      />,
    );
  }

  if (blocks.length === 0) return null;
  return <div className={`v2-list-blocks v2-list-blocks-${where}`}>{blocks}</div>;
}
