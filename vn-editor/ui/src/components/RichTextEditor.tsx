import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { Theme } from "../api/types";
import { t } from "../i18n";
import { issueText } from "../problems/translate";
import {
  parseRichText,
  richIssueToIssue,
  validateRichText,
  type RichIssue,
  type RichRun,
  type RichText,
} from "../rich/rich-text";
import {
  colorTag,
  fontTag,
  insertWait,
  shakeTag,
  simpleTag,
  sizeTag,
  speedTag,
  toggleTag,
  waveTag,
  type RichTagSpec,
  type RichTransformResult,
} from "../rich/transforms";

export interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  field: string;
  theme: Theme | null;
  choice?: boolean;
  rows?: number;
  id?: string;
  ariaLabel?: string;
}

export function fontChoiceIds(theme: Theme | null): string[] {
  const choices = (theme as { fonts?: { player_choices?: unknown } } | null)?.fonts?.player_choices;
  if (!Array.isArray(choices)) return [];
  return choices
    .map((choice) => {
      if (typeof choice === "string") return choice;
      if (choice && typeof choice === "object" && "id" in choice) return String((choice as { id: unknown }).id);
      return "";
    })
    .filter(Boolean);
}

const FONT_ROLES = ["dialogue", "name", "ui"] as const;

interface CharMark {
  tag: boolean;
  errors: string[];
  run?: RichRun;
}

function runKey(run: RichRun | undefined): string {
  if (!run) return "";
  return [
    run.bold ? "b" : "",
    run.italic ? "i" : "",
    run.underline ? "u" : "",
    run.strike ? "s" : "",
    run.color ?? "",
    run.shake ?? "",
    run.wave ?? "",
  ].join("|");
}

function buildMarks(text: string, parsed: RichText | null, issues: RichIssue[]): CharMark[] {
  const length = Array.from(text).length;
  const marks: CharMark[] = Array.from({ length }, () => ({ tag: false, errors: [] }));
  if (!parsed) return marks;
  const clamp = (index: number) => Math.max(0, Math.min(length, index));
  for (const tag of parsed.tags) {
    for (let i = clamp(tag.span.start_char); i < clamp(tag.span.end_char); i += 1) {
      marks[i].tag = true;
    }
  }
  for (const diagnostic of parsed.diagnostics) {
    for (let i = clamp(diagnostic.span.start_char); i < clamp(diagnostic.span.end_char); i += 1) {
      marks[i].errors.push(diagnostic.reason);
    }
  }
  for (const run of parsed.runs) {
    for (let i = clamp(run.span.start_char); i < clamp(run.span.end_char); i += 1) {
      marks[i].run = run;
    }
  }
  for (const issue of issues) {
    const span = issue.params?.span;
    const match = span ? /^(\d+)\.\.(\d+)$/.exec(span) : null;
    if (!match) continue;
    const from = clamp(Number(match[1]));
    const to = clamp(Number(match[2]));
    for (let i = from; i < to; i += 1) {
      if (!marks[i].errors.includes(issue.message)) marks[i].errors.push(issue.message);
    }
  }
  return marks;
}

function runStyle(run: RichRun): React.CSSProperties {
  const decorations = [run.underline ? "underline" : "", run.strike ? "line-through" : ""]
    .filter(Boolean)
    .join(" ");
  return {
    fontWeight: run.bold ? 700 : undefined,
    fontStyle: run.italic ? "italic" : undefined,
    textDecoration: decorations || undefined,
    color: run.color,
  };
}

export function RichTextEditor({
  value,
  onChange,
  field,
  theme,
  choice = false,
  rows = 2,
  id,
  ariaLabel,
}: RichTextEditorProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const pendingSelection = useRef<[number, number] | null>(null);
  const [parsed, setParsed] = useState<RichText | null>(null);
  const [issues, setIssues] = useState<RichIssue[]>([]);
  const [color, setColor] = useState("#ff4444");
  const [size, setSize] = useState(120);
  const [font, setFont] = useState("dialogue");
  const [shake, setShake] = useState(8);
  const [wave, setWave] = useState(10);
  const [wait, setWait] = useState(0.5);
  const [speed, setSpeed] = useState(2);

  const fontChoices = useMemo(() => fontChoiceIds(theme), [theme]);
  const fontOptions = useMemo(
    () => [...FONT_ROLES, ...fontChoices.filter((item) => !(FONT_ROLES as readonly string[]).includes(item))],
    [fontChoices],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [nextParsed, nextIssues] = await Promise.all([
          parseRichText(value),
          validateRichText(value, choice, fontChoices),
        ]);
        if (cancelled) return;
        setParsed(nextParsed);
        setIssues(nextIssues);
      } catch {
        if (cancelled) return;
        setParsed(null);
        setIssues([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [value, choice, fontChoices]);

  useLayoutEffect(() => {
    const pending = pendingSelection.current;
    if (!pending || !textareaRef.current) return;
    pendingSelection.current = null;
    const field = textareaRef.current;
    field.focus();
    field.setSelectionRange(pending[0], pending[1]);
  }, [value]);

  const marks = useMemo(() => buildMarks(value, parsed, issues), [value, parsed, issues]);

  const segments = useMemo(() => {
    const chars = Array.from(value);
    const result: { key: string; text: string; className: string; style?: React.CSSProperties; title?: string }[] = [];
    let start = 0;
    while (start < chars.length) {
      const mark = marks[start];
      const className = mark.errors.length
        ? "rich-seg rich-problem"
        : mark.tag
          ? "rich-seg rich-tag"
          : "rich-seg rich-text";
      const style = !mark.errors.length && !mark.tag && mark.run ? runStyle(mark.run) : undefined;
      const key = `${className}|${runKey(mark.run)}|${mark.errors.join("\u0001")}`;
      let end = start + 1;
      while (end < chars.length) {
        const next = marks[end];
        const nextClass = next.errors.length
          ? "rich-seg rich-problem"
          : next.tag
            ? "rich-seg rich-tag"
            : "rich-seg rich-text";
        const nextKey = `${nextClass}|${runKey(next.run)}|${next.errors.join("\u0001")}`;
        if (nextKey !== key) break;
        end += 1;
      }
      result.push({
        key: `${key}|${start}`,
        text: chars.slice(start, end).join(""),
        className,
        style,
        title: mark.errors.length ? mark.errors.join("\n") : undefined,
      });
      start = end;
    }
    return result;
  }, [value, marks]);

  function applyTransform(result: RichTransformResult) {
    pendingSelection.current = [result.start, result.end];
    onChange(result.value);
  }

  function applyTag(spec: RichTagSpec) {
    const area = textareaRef.current;
    if (!area) return;
    applyTransform(toggleTag(area.value, area.selectionStart, area.selectionEnd, spec));
  }

  function applyWait() {
    const area = textareaRef.current;
    if (!area) return;
    applyTransform(insertWait(area.value, area.selectionStart, area.selectionEnd, wait));
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "b" || key === "i" || key === "u") {
      event.preventDefault();
      applyTag(simpleTag(key));
    }
  }

  function syncScroll() {
    const area = textareaRef.current;
    const overlay = overlayRef.current;
    if (!area || !overlay) return;
    overlay.scrollTop = area.scrollTop;
    overlay.scrollLeft = area.scrollLeft;
  }

  const problemItems = issues.map((issue) => issueText(richIssueToIssue(issue, field)));

  return (
    <div className="rich-field" data-rich-field={field}>
      <div className="rich-toolbar" role="toolbar" aria-label={t("rich.toolbar")}>
        <button
          type="button"
          className="small rich-btn"
          data-testid="rich-bold"
          aria-label={t("rich.bold")}
          title={t("rich.boldHint")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => applyTag(simpleTag("b"))}
        >
          <b>B</b>
        </button>
        <button
          type="button"
          className="small rich-btn"
          data-testid="rich-italic"
          aria-label={t("rich.italic")}
          title={t("rich.italicHint")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => applyTag(simpleTag("i"))}
        >
          <i>I</i>
        </button>
        <button
          type="button"
          className="small rich-btn"
          data-testid="rich-underline"
          aria-label={t("rich.underline")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => applyTag(simpleTag("u"))}
        >
          <u>U</u>
        </button>
        <button
          type="button"
          className="small rich-btn"
          data-testid="rich-strike"
          aria-label={t("rich.strike")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => applyTag(simpleTag("s"))}
        >
          <s>S</s>
        </button>
        <span className="rich-group">
          <input
            type="color"
            aria-label={t("rich.color")}
            title={t("rich.color")}
            value={color}
            onChange={(event) => {
              const next = event.target.value;
              setColor(next);
              applyTag(colorTag(next));
            }}
          />
        </span>
        <span className="rich-group">
          <input
            type="number"
            className="rich-number"
            aria-label={t("rich.sizeValue")}
            title={t("rich.sizeRange")}
            min={50}
            max={200}
            step={10}
            value={size}
            onChange={(event) => setSize(Math.max(50, Math.min(200, Number(event.target.value) || 100)))}
          />
          <button
            type="button"
            className="small rich-btn"
            data-testid="rich-size"
            aria-label={t("rich.size")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyTag(sizeTag(size))}
          >
            {t("rich.size")}
          </button>
        </span>
        <span className="rich-group">
          <select
            className="rich-select"
            aria-label={t("rich.fontValue")}
            value={font}
            onChange={(event) => setFont(event.target.value)}
          >
            {fontOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="small rich-btn"
            data-testid="rich-font"
            aria-label={t("rich.font")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyTag(fontTag(font))}
          >
            {t("rich.font")}
          </button>
        </span>
        <span className="rich-group">
          <input
            type="number"
            className="rich-number"
            aria-label={t("rich.shakeValue")}
            title={t("rich.shakeRange")}
            min={1}
            max={25}
            step={1}
            value={shake}
            onChange={(event) => setShake(Math.max(1, Math.min(25, Number(event.target.value) || 8)))}
          />
          <button
            type="button"
            className="small rich-btn"
            data-testid="rich-shake"
            aria-label={t("rich.shake")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyTag(shakeTag(shake))}
          >
            {t("rich.shake")}
          </button>
        </span>
        <span className="rich-group">
          <input
            type="number"
            className="rich-number"
            aria-label={t("rich.waveValue")}
            title={t("rich.waveRange")}
            min={1}
            max={50}
            step={1}
            value={wave}
            onChange={(event) => setWave(Math.max(1, Math.min(50, Number(event.target.value) || 10)))}
          />
          <button
            type="button"
            className="small rich-btn"
            data-testid="rich-wave"
            aria-label={t("rich.wave")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyTag(waveTag(wave))}
          >
            {t("rich.wave")}
          </button>
        </span>
        {!choice && (
          <>
            <span className="rich-group">
              <input
                type="number"
                className="rich-number"
                aria-label={t("rich.waitValue")}
                title={t("rich.waitRange")}
                min={0}
                max={10}
                step={0.1}
                value={wait}
                onChange={(event) => setWait(Math.max(0, Math.min(10, Number(event.target.value) || 0)))}
              />
              <button
                type="button"
                className="small rich-btn"
                data-testid="rich-wait"
                aria-label={t("rich.wait")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={applyWait}
              >
                {t("rich.wait")}
              </button>
            </span>
            <span className="rich-group">
              <input
                type="number"
                className="rich-number"
                aria-label={t("rich.speedValue")}
                title={t("rich.speedRange")}
                min={0.25}
                max={4}
                step={0.25}
                value={speed}
                onChange={(event) => setSpeed(Math.max(0.25, Math.min(4, Number(event.target.value) || 1)))}
              />
              <button
                type="button"
                className="small rich-btn"
                data-testid="rich-speed"
                aria-label={t("rich.speed")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => applyTag(speedTag(speed))}
              >
                {t("rich.speed")}
              </button>
            </span>
          </>
        )}
      </div>
      <div className="rich-editor">
        <div className="rich-highlight" ref={overlayRef} aria-hidden="true">
          {segments.map((segment) => (
            <span key={segment.key} className={segment.className} style={segment.style} title={segment.title}>
              {segment.text}
            </span>
          ))}
          {"\n"}
        </div>
        <textarea
          ref={textareaRef}
          id={textareaId}
          className="rich-input"
          data-issue-field={field}
          aria-label={ariaLabel}
          rows={rows}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onScroll={syncScroll}
          spellCheck={false}
        />
      </div>
      {problemItems.length > 0 && (
        <ul className="rich-problems" data-testid="rich-problems" role="alert">
          {problemItems.map((message, index) => (
            <li key={`${index}-${message}`}>{message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
