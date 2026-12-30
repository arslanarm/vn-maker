// One list pattern for All settings and the Design inspector (#64yhfa38):
// a row per item, ↑/↓ only where the order changes the game, ✕ that Undo can
// take back, and "+ Add …" with its reason in words when it can't add.
import { useEffect, useRef, type ReactNode } from "react";
import { create } from "zustand";
import { useEditor } from "../store";
import { t } from "../i18n";
import { listKeyIntent } from "../theme/themeLists";

export interface ListBlockItem {
  key: string;
  label: string;
  /** Opens the item's own settings (a style, a font choice). */
  onOpen?: () => void;
  /** When set, ✕ is off and this says why. */
  keepReason?: string;
}

export interface ListBlockAdd {
  label: string;
  testId: string;
  /** Plain add. */
  onAdd?: () => void;
  /** Add one of these (shown as a picker). */
  choices?: { value: string; label: string }[];
  onPick?: (value: string) => void;
  /** When set, adding is off and this says why (shown under the button). */
  disabledReason?: string;
}

type ListNote = { block: string; text: string; theme: unknown; revision: number };

/** The removal note outlives a remount (removing the open style selects
 * another one), so it is kept here, by block. */
const useListNote = create<{ note: ListNote | null }>(() => ({ note: null }));
export function forgetListNote() {
  useListNote.setState({ note: null });
}

export function ListBlock({
  title,
  testId,
  items,
  ordered = false,
  onMove,
  onRemove,
  removedText,
  add,
  counter,
  extra,
  current,
  children,
}: {
  title: string;
  testId: string;
  items: ListBlockItem[];
  /** ↑/↓ and Alt+↑/↓ only where the order changes the game. */
  ordered?: boolean;
  onMove?: (from: number, to: number) => void;
  onRemove?: (index: number) => void;
  /** The note after a removal, e.g. "Style 2 removed." */
  removedText?: (label: string) => string;
  add?: ListBlockAdd;
  counter?: string;
  /** The item picked on the preview, marked in the list. */
  current?: string;
  /** Buttons next to the add button (e.g. reset). */
  extra?: ReactNode;
  /** Issues and hints under the block. */
  children?: ReactNode;
}) {
  const stored = useListNote((state) => state.note);
  const note = stored && stored.block === testId ? stored : null;
  const setNote = (next: Omit<ListNote, "block"> | null) =>
    useListNote.setState({ note: next ? { ...next, block: testId } : null });
  const snapshotTheme = useEditor((state) => state.snapshot?.theme);
  const revision = useEditor((state) => state.historyRevision);
  const rowsRef = useRef<HTMLOListElement | null>(null);
  // Focus goes back to a row once the list shows the edit (a render may come first, e.g. from the note).
  const pendingFocus = useRef<{ index: number; before: string } | null>(null);
  const keys = items.map((item) => item.key).join("\n");
  const canMove = ordered && Boolean(onMove);

  // The note lives until the next edit or Undo.
  useEffect(() => {
    if (note && (note.revision !== revision || note.theme !== snapshotTheme)) setNote(null);
  }, [note, revision, snapshotTheme]);

  useEffect(() => {
    if (pendingFocus.current === null || pendingFocus.current.before === keys) return;
    const rows = rowsRef.current?.querySelectorAll<HTMLElement>("[data-list-row]");
    const index = Math.min(pendingFocus.current.index, (rows?.length ?? 0) - 1);
    pendingFocus.current = null;
    if (rows && index >= 0) rows[index].focus();
  });

  const remove = (index: number) => {
    const item = items[index];
    if (!item || item.keepReason || !onRemove) return;
    onRemove(index);
    pendingFocus.current = { index, before: keys };
    if (removedText) {
      // Read after the commit so the note survives its own edit.
      const state = useEditor.getState();
      setNote({ text: removedText(item.label), theme: state.snapshot?.theme, revision: state.historyRevision });
    }
  };
  const move = (from: number, to: number) => {
    if (!onMove || to < 0 || to >= items.length) return;
    onMove(from, to);
    pendingFocus.current = { index: to, before: keys };
  };

  return (
    <section className="v2-list-block" data-testid={testId}>
      <header className="v2-list-head">
        <h4>{title}</h4>
        {counter && <span className="v2-list-counter" data-testid={`${testId}-counter`}>{counter}</span>}
      </header>
      {items.length > 0 && (
        <ol className="v2-list-rows" ref={rowsRef}>
          {items.map((item, index) => (
            <li
              key={item.key}
              className={item.key === current ? "v2-list-row is-current" : "v2-list-row"}
              aria-current={item.key === current ? "true" : undefined}
              data-list-row={item.key}
              tabIndex={0}
              aria-label={item.label}
              onKeyDown={(event) => {
                const intent = listKeyIntent(event, event.target === event.currentTarget, canMove);
                if (!intent) return;
                event.preventDefault();
                if (intent === "remove") remove(index);
                else move(index, intent === "up" ? index - 1 : index + 1);
              }}
            >
              {item.onOpen ? (
                <button type="button" className="v2-list-label v2-link-button" onClick={item.onOpen}>
                  {item.label}
                </button>
              ) : (
                <span className="v2-list-label">{item.label}</span>
              )}
              <span className="v2-list-tools">
                {canMove && (
                  <>
                    <button type="button" aria-label={`${t("design.moveUp")}: ${item.label}`} title={t("design.moveUp")} disabled={index === 0} onClick={() => move(index, index - 1)}>
                      ↑
                    </button>
                    <button type="button" aria-label={`${t("design.moveDown")}: ${item.label}`} title={t("design.moveDown")} disabled={index === items.length - 1} onClick={() => move(index, index + 1)}>
                      ↓
                    </button>
                  </>
                )}
                {onRemove && (
                  <button
                    type="button"
                    className="danger v2-list-remove"
                    aria-label={`${t("design.remove")}: ${item.label}`}
                    title={item.keepReason ?? t("design.remove")}
                    disabled={Boolean(item.keepReason)}
                    onClick={() => remove(index)}
                  >
                    ✕
                  </button>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {items.some((item) => item.keepReason) && (
        <p className="v2-list-reason">{items.find((item) => item.keepReason)?.keepReason}</p>
      )}
      {(add || extra) && (
        <div className="v2-list-foot">
          {add && (add.choices ? (
            <select
              className="v2-list-add"
              data-testid={add.testId}
              aria-label={add.label}
              value=""
              disabled={Boolean(add.disabledReason) || add.choices.length === 0}
              onChange={(event) => {
                if (event.target.value) add.onPick?.(event.target.value);
              }}
            >
              <option value="">{add.label}</option>
              {add.choices.map((choice) => (
                <option key={choice.value} value={choice.value}>{choice.label}</option>
              ))}
            </select>
          ) : (
            <button type="button" className="v2-list-add" data-testid={add.testId} disabled={Boolean(add.disabledReason)} onClick={add.onAdd}>
              {add.label}
            </button>
          ))}
          {extra}
        </div>
      )}
      {add?.disabledReason && <p className="v2-list-reason" data-testid={`${add.testId}-reason`}>{add.disabledReason}</p>}
      {note && (
        <p className="v2-list-note" role="status" data-testid={`${testId}-note`}>
          {note.text}{" "}
          <button type="button" onClick={() => { setNote(null); useEditor.getState().undo(); }}>{t("shell.undo")}</button>
        </p>
      )}
      {children}
    </section>
  );
}
