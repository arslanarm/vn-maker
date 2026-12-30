import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useEditor } from "../store";
import { FormatControls, type FormatEdit } from "./StageFormat";
import { formatFlagKey, physicalLetter } from "./formatKeys";
import { parseLine, retype, styleIn, toggleFlag, writeLine, type RichDoc } from "./stageRich";

/** A panel field whose words are rich text: it shows letters without tags,
 * keeps the markup while editing and formats the selection (or the whole
 * text when nothing is selected). Used for line sub-steps and answers. */
export function RichTextField({
  source,
  onChange,
  ariaLabel,
  dataIssueField,
  testId,
  multiline = false,
  context = "line",
  label,
  showFormat = true,
  formatHint,
  autoFocus = false,
  caret = null,
  onCaretConsumed,
  onClose,
  onEnter,
  onMove,
  onActive,
}: {
  source: string;
  onChange: (source: string) => void;
  ariaLabel: string;
  dataIssueField?: string;
  testId?: string;
  multiline?: boolean;
  context?: "line" | "answer";
  label?: string;
  showFormat?: boolean;
  /** null hides the hint; undefined uses FormatControls' own hint. */
  formatHint?: string | null;
  autoFocus?: boolean;
  caret?: number | null;
  onCaretConsumed?: () => void;
  onClose?: () => void;
  /** One row of a list: Enter goes on to the next, Alt+arrows move this one. */
  onEnter?: () => void;
  onMove?: (by: number) => void;
  onActive?: () => void;
}) {
  const parsed = parseLine(source);
  const docRef = useRef<RichDoc | null>(parsed);
  const writtenRef = useRef(source);
  const [plain, setPlain] = useState(parsed?.text ?? source);
  const [selection, setSelection] = useState<[number, number]>([0, 0]);
  const fieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  // Before the next key: a letter typed right after an answer moved here would
  // otherwise be added to the words that stood here, and replace the new ones.
  useLayoutEffect(() => {
    if (source === writtenRef.current) return;
    const next = parseLine(source);
    writtenRef.current = source;
    docRef.current = next;
    setPlain(next ? next.text : source);
  }, [source]);

  useEffect(() => {
    const node = fieldRef.current;
    if (!node || !autoFocus) return;
    node.focus({ preventScroll: true });
    if (caret !== null) {
      const at = Math.min(caret, node.value.length);
      node.setSelectionRange(at, at);
      onCaretConsumed?.();
    } else {
      node.setSelectionRange(0, 0);
      node.scrollTop = 0;
    }
    node.scrollIntoView({ block: "nearest" });
    // Only when this field opens/mounts as text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentSelection = (): [number, number] => {
    const node = fieldRef.current;
    if (node) return [node.selectionStart ?? 0, node.selectionEnd ?? 0];
    return selection;
  };
  const readSelection = () => {
    const next = currentSelection();
    setSelection((current) => (current[0] === next[0] && current[1] === next[1] ? current : next));
  };
  const words = selection[1] > selection[0];
  const doc = docRef.current;
  const edit: FormatEdit = (change, options) => {
    const base = docRef.current;
    if (!base) return;
    const [start, end] = currentSelection();
    const [from, to] = options?.at === "caret"
      ? [start, start]
      : end > start ? [start, end] : [0, base.text.length];
    const next = change(base, from, to);
    if (next === base) return;
    docRef.current = next;
    const written = writeLine(next);
    writtenRef.current = written;
    setPlain(next.text);
    onChange(written);
  };
  const setPlainFromField = (node: HTMLInputElement | HTMLTextAreaElement) => {
    const nextPlain = node.value;
    const base = docRef.current ?? parseLine(source);
    const caret = node.selectionStart ?? nextPlain.length;
    let next = base ? retype(base, nextPlain, caret) : { text: nextPlain, styles: [], waits: [] };
    if (base && nextPlain.startsWith(base.text) && nextPlain.length > base.text.length && caret >= nextPlain.length) {
      // Words added after the end do not silently join the last bold run.
      next = {
        ...next,
        styles: next.styles.map((style, index) => (index >= base.text.length ? {} : style)),
      };
    }
    docRef.current = next;
    const written = writeLine(next);
    writtenRef.current = written;
    setPlain(nextPlain);
    readSelection();
    onChange(written);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    const flag = formatFlagKey(event.nativeEvent);
    if (flag) {
      event.preventDefault();
      const [start, end] = currentSelection();
      if (end <= start) return;
      edit((current, from, to) => toggleFlag(current, from, to, flag));
      return;
    }
    const key = physicalLetter(event.nativeEvent);
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
      event.preventDefault();
      const store = useEditor.getState();
      if (key === "y" || event.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if (event.key === "Escape" && onClose) {
      event.preventDefault();
      onClose();
    } else if (event.key === "Enter" && onEnter) {
      event.preventDefault();
      onEnter();
    } else if (onMove && event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      onMove(event.key === "ArrowUp" ? -1 : 1);
    }
  };
  const state = doc
    ? styleIn(doc, words ? selection[0] : 0, words ? selection[1] : doc.text.length)
    : {};
  const shared = {
    ref: (node: HTMLInputElement | HTMLTextAreaElement | null) => { fieldRef.current = node; },
    className: "v2-field",
    "aria-label": ariaLabel,
    "data-issue-field": dataIssueField,
    "data-testid": testId,
    "data-history": "project",
    value: plain,
    spellCheck: false,
    onFocus: () => { readSelection(); onActive?.(); },
    onClick: readSelection,
    onKeyUp: readSelection,
    onSelect: readSelection,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setPlainFromField(event.currentTarget),
    onKeyDown,
  };
  const field = multiline ? (
    <textarea {...shared} rows={Math.min(8, Math.max(3, plain.split("\n").reduce((sum, row) => sum + Math.max(1, Math.ceil(row.length / 34)), 0)))} />
  ) : (
    <input {...shared} />
  );
  const format = showFormat && doc ? (
    <FormatControls
      state={state}
      edit={edit}
      wait={null}
      words
      variant="panel"
      context={context}
      title={words ? t("stage.format.selected") : t("stage.format.wholeLine")}
      hint={formatHint}
    />
  ) : null;
  if (label) {
    return (
      <label className="stage-line-text">
        <span>{label}</span>
        {field}
        {format}
      </label>
    );
  }
  return (
    <>
      {field}
      {format && <div className="rich-field-format">{format}</div>}
    </>
  );
}
