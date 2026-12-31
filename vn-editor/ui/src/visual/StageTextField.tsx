import type { StageFrame } from "./gameFrame";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { t } from "../i18n";
import { useEditor } from "../store";
import { caretAt, compositionLines, letterAt, offsetIn, rangeIn, type Box } from "./stageCaret";
import { STAGE_FALLBACK_FONT, type StageFonts } from "./stageFonts";
import type { StageClient } from "./stageProtocol";
import { parseLine, replaceText, retype, runsOf, splitLine, styleIn, toggleFlag, writeLine, type LetterStyle, type RichDoc } from "./stageRich";
import { formatFlagKey, physicalLetter } from "./formatKeys";
import { typeAhead, type HeldKey } from "./typeAhead";
import {
  measureFirstBaseline,
  stageSpanStyle,
  stageTextStyle,
  stageTextZoom,
  type StageFontFaces,
  type StageTextMetrics,
} from "./stageText";
import { drawWords, fitWords } from "./stageWords";
import { revealOnStage } from "./pageScroll";

/** What the formatting bar and the panel can do to the open field. */
export interface TextFieldApi {
  /** Change the selected letters; with nothing selected, the word at the caret. */
  edit(change: (doc: RichDoc, start: number, end: number) => RichDoc, options?: { at?: "caret" }): void;
  /** Where the caret is, in letters of the line: the panel keeps it when the
   * line moves there while it is being typed. */
  caret(): number;
  /** Put the caret where a click at this point of the window means it. */
  point(x: number, y: number): void;
}

export type TextFieldFallback = "font";

type Role = "dialogue" | "name" | "ui";
const roleOf = (font: string | undefined): Role => (font === "name" || font === "ui" ? font : "dialogue");

/** The word around `offset`, or nothing between two spaces. */
/** What the field tells the bar and the panel about its selection. */
export interface FieldSelection {
  style: ReturnType<typeof styleIn>;
  /** Pause before the caret, in seconds. */
  wait: number;
  /** Letters are selected (not just a caret). */
  words: boolean;
  /** Middle of the selection or the caret, as a share of the stage width. */
  x: number;
}

export function wordAt(text: string, offset: number): [number, number] {
  let start = offset;
  let end = offset;
  while (start > 0 && /[\p{L}\p{N}'’-]/u.test(text[start - 1])) start -= 1;
  while (end < text.length && /[\p{L}\p{N}'’-]/u.test(text[end])) end += 1;
  return [start, end];
}

/** The letters of a line, typed where the player draws them. It shows itself
 * only once its fonts are in place and then asks for the player's own letters
 * to be hidden, so neither opening nor closing it moves the text. Every change
 * is written to the project at once. */
export function StageTextField({
  client,
  fonts,
  metrics,
  source,
  frame,
  start,
  onChange,
  onEnter,
  takeHeld,
  onClose,
  onFallback,
  onApi,
  onSelect,
  mode = "line",
  onHide,
  onRemove,
  onMove,
}: {
  client: StageClient;
  fonts: StageFonts;
  metrics: StageTextMetrics;
  /** The line as written, with its tags; `parseLine` must read it. */
  source: string;
  frame: StageFrame;
  /** Where the caret starts: a point in the window, or a letter; `whole`
   * selects every letter before it (a new choice's default word). */
  start: { x: number; y: number } | { offset: number; whole?: boolean };
  onChange: (source: string) => void;
  onEnter: (first: string, second: string) => void;
  /** Keys typed before this field could take them (#hjnmsegm), replayed at
   * its caret once it is ready. */
  takeHeld?: () => HeldKey[];
  onClose: () => void;
  onFallback: (reason: TextFieldFallback) => void;
  onApi?: (api: TextFieldApi | null) => void;
  /** Formatting shared by the selected letters, the pause at the caret,
   * whether words are selected and where the selection is. */
  onSelect?: (selected: FieldSelection) => void;
  /** "answer": the words of an answer on its button. Enter adds the next
   * answer (`onEnter`), Shift+Enter does nothing, Backspace on an empty
   * answer removes it (`onRemove`), Alt+↑/↓ moves it (`onMove`). */
  mode?: "line" | "answer";
  /** Ask the player to hide its own letters under the field, or show them
   * again. Lines by default. */
  onHide?: (hidden: boolean) => void;
  onRemove?: () => void;
  onMove?: (by: -1 | 1) => void;
}) {
  const field = useRef<HTMLDivElement>(null);
  const doc = useRef<RichDoc>(parseLine(source) ?? { text: "", styles: [], waits: [] });
  const written = useRef(source);
  const families = useRef<Partial<Record<Role, string>>>({});
  const [loaded, setLoaded] = useState(false);
  const [layout, setLayout] = useState<{ zoom: number; baseline?: number } | null>(null);
  const [marks, setMarks] = useState<{ caret: Box | null; lines: Box[]; pauses: Box[]; at: number }>({ caret: null, lines: [], pauses: [], at: 0 });
  const composing = useRef<number | null>(null);
  const lastRange = useRef<[number, number]>([0, 0]);
  const callbacks = useRef({ onChange, onEnter, onClose, onSelect, onFallback, onRemove, onMove });
  callbacks.current = { onChange, onEnter, onClose, onSelect, onFallback, onRemove, onMove };
  // The player that draws the line now: a reloaded preview is a new one.
  const hide = useRef(onHide ?? ((hidden: boolean) => void client.text(hidden)));
  hide.current = onHide ?? ((hidden: boolean) => void client.text(hidden));
  /** The caret was placed: a reloaded preview must not move it again. */
  const placed = useRef(false);
  /** Rows the field shows now: an answer stays centred on its button. */
  const [rows, setRows] = useState<number | undefined>(undefined);

  const faces = metrics.font_faces as Record<string, StageFontFaces | undefined>;
  const primaryRole = roleOf(metrics.font.family ?? undefined);
  const loadRole = async (role: Role) => {
    if (families.current[role]) return;
    const face = faces[role];
    families.current[role] = face ? await fonts.family(client, face) : STAGE_FALLBACK_FONT;
  };

  useEffect(() => {
    let cancelled = false;
    const roles = new Set<Role>([primaryRole, ...doc.current.styles.map((style) => roleOf(style.font))]);
    void Promise.all([...roles].map(loadRole)).then(() => {
      if (cancelled) return;
      // Typing in another font than the game's would jump when the field closes.
      if (families.current[primaryRole] === STAGE_FALLBACK_FONT) callbacks.current.onFallback("font");
      else setLoaded(true);
    });
    return () => { cancelled = true; };
    // Fonts of runs added later load when they are applied.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, fonts, metrics]);

  /** Lay the letters out again from the line, keeping the selection. */
  const draw = (keep: [number, number] | null) => {
    const node = field.current;
    if (!node || !layout && !loaded) return;
    const zoom = layout?.zoom ?? 1;
    const size = metrics.font.size;
    const runs = runsOf(doc.current);
    drawWords(node, doc.current.text, runs, (run, letters) => {
      const element = node.ownerDocument.createElement("span");
      element.textContent = letters;
      paintRun(element, runs[run].style, size, zoom);
      return element;
    });
    fit();
    // A line break at the very end draws no new line by itself: give the caret
    // somewhere to stand. `<br>` has no letters, so offsets stay the same.
    if (doc.current.text.endsWith("\n")) node.append(node.ownerDocument.createElement("br"));
    if (keep && node.ownerDocument.activeElement === node) {
      const selection = node.ownerDocument.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(rangeIn(node, Math.min(keep[0], doc.current.text.length), Math.min(keep[1], doc.current.text.length)));
    }
  };
  /** Rows break where the player breaks them. */
  const fit = () => {
    if (field.current) fitWords(field.current, metrics.wrap_width * (frame.scale ?? 1), (metrics.font.letter_spacing ?? 0) * (frame.scale ?? 1));
  };
  const paintRun = (element: HTMLElement, style: LetterStyle, size: number, zoom: number) => {
    const role = roleOf(style.font);
    const roleFaces = faces[role];
    const span = stageSpanStyle(
      {
        start: 0,
        end: 0,
        bold: Boolean(style.b),
        italic: Boolean(style.i),
        faux_bold: Boolean(style.b) && !roleFaces?.bold,
        faux_italic: Boolean(style.i) && !roleFaces?.italic,
        underline: Boolean(style.u),
        strike: Boolean(style.s),
        color: style.color ?? null,
        size: style.size ?? 100,
        font: style.font ?? null,
      },
      size,
      zoom,
    );
    Object.assign(element.style, { ...span, fontSize: `${span.fontSize}px`, lineHeight: "0" });
    if (style.font) element.style.fontFamily = families.current[role] ?? STAGE_FALLBACK_FONT;
    // Movement and speed are not drawn by the browser: a mark under the letters
    // (no change to their places) says they are there.
    element.dataset.motion = style.shake ? "shake" : style.wave ? "wave" : style.speed ? "speed" : "";
    element.style.setProperty("--stage-zoom", String(zoom));
  };

  // The browser owns the letters while the field is open: drawn once here, and
  // again only when formatting or the line changes from outside.
  useLayoutEffect(() => {
    const node = field.current;
    if (!node || !loaded || layout) return;
    const zoom = stageTextZoom(node.parentElement!, families.current[primaryRole]!, metrics.font.size);
    setLayout({ zoom });
  }, [loaded, layout, metrics]);
  useLayoutEffect(() => {
    const node = field.current;
    if (!node || !layout || layout.baseline !== undefined) return;
    draw(null);
    // The padding (in the block's enlarged pixels) is not part of the letters.
    setLayout({ ...layout, baseline: measureFirstBaseline(node, (parseFloat(node.style.paddingTop) || 0) / layout.zoom, frame.scale) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  const ready = layout?.baseline !== undefined;

  const update = () => {
    const node = field.current;
    if (!node) return;
    if (metrics.align && layout) {
      // Rows of the field now, from its unscaled height (the transform does
      // not change it).
      const padding = parseFloat(node.style.paddingTop) || 0;
      const row = metrics.font.line_height * layout.zoom;
      setRows(Math.max(1, Math.round((node.offsetHeight - padding) / row)));
    }
    const selection = node.ownerDocument.getSelection();
    const origin = node.parentElement!.getBoundingClientRect();
    const inside = (box: Box): Box => ({ ...box, left: box.left - origin.left, top: box.top - origin.top });
    const pauses = doc.current.waits.map((wait) => caretAt(node, wait.at)).filter((box): box is Box => box !== null).map(inside);
    if (!selection?.focusNode || !node.contains(selection.focusNode) || node.ownerDocument.activeElement !== node) {
      setMarks((marks) => ({ ...marks, caret: null, lines: [], pauses }));
      return;
    }
    const range = selection.getRangeAt(0);
    const from = offsetIn(node, range.startContainer, range.startOffset);
    const to = offsetIn(node, range.endContainer, range.endOffset);
    lastRange.current = [from, to];
    const at = offsetIn(node, selection.focusNode, selection.focusOffset);
    const caret = selection.isCollapsed ? caretAt(node, at) : null;
    const lines = composing.current === null ? [] : compositionLines(node, composing.current, at);
    setMarks({ caret: caret && inside(caret), lines: lines.map(inside), pauses, at });
    const bounds = caret ?? range.getBoundingClientRect();
    const width = origin.width || 1;
    callbacks.current.onSelect?.({
      style: styleIn(doc.current, from, to),
      wait: doc.current.waits.find((wait) => wait.at === from)?.seconds ?? 0,
      words: from !== to,
      x: (bounds.left - origin.left + bounds.width / 2) / width,
    });
  };

  /** Ctrl/Cmd+B, I or U over selected letters (nothing without a selection). */
  const formatSelection = (flag: "b" | "i" | "u") => {
    const [from, to] = selected();
    if (from === to) return;
    const next = toggleFlag(doc.current, from, to, flag);
    if (next === doc.current) return;
    doc.current = next;
    written.current = writeLine(next);
    draw([from, to]);
    callbacks.current.onChange(written.current);
    update();
  };

  /** The letters typed in the field, into the line and the project. */
  const typed = () => {
    const node = field.current;
    if (!node) return;
    const selection = node.ownerDocument.getSelection();
    const caret = selection?.focusNode && node.contains(selection.focusNode) ? offsetIn(node, selection.focusNode, selection.focusOffset) : undefined;
    const text = (node.textContent ?? "").replace(/\r/g, "");
    const next = retype(doc.current, text, caret);
    if (next === doc.current) return;
    doc.current = next;
    // New letters must look like the ones beside them: lay out again unless an
    // input method is still composing in place.
    if (composing.current === null) draw(caret === undefined ? null : [caret, caret]);
    written.current = writeLine(next);
    callbacks.current.onChange(written.current);
    update();
  };

  const pointed = (node: HTMLElement, x: number, y: number) =>
    letterAt(Array.from({ length: doc.current.text.length + 1 }, (_, index) => caretAt(node, index)), x, y);

  /** The selection now, or the last one while focus is elsewhere (the panel). */
  const selected = (): [number, number] => {
    const node = field.current;
    const selection = node?.ownerDocument.getSelection();
    if (node && selection?.rangeCount && node.contains(selection.getRangeAt(0).startContainer)) {
      const range = selection.getRangeAt(0);
      lastRange.current = [offsetIn(node, range.startContainer, range.startOffset), offsetIn(node, range.endContainer, range.endOffset)];
    }
    return lastRange.current;
  };

  /** Put letters at the selection through the line, not the browser: a
   * browser turns a typed line break into markup of its own. */
  const insert = (letters: string) => {
    const [from, to] = selected();
    doc.current = replaceText(doc.current, from, to, letters);
    draw([from + letters.length, from + letters.length]);
    written.current = writeLine(doc.current);
    callbacks.current.onChange(written.current);
    update();
  };

  /** Backspace through the line: the selection, or the letter before the caret. */
  const erase = () => {
    const [from, to] = selected();
    if (from === to && from === 0) return;
    const start = from === to ? from - 1 : from;
    doc.current = replaceText(doc.current, start, to, "");
    draw([start, start]);
    written.current = writeLine(doc.current);
    callbacks.current.onChange(written.current);
    update();
  };

  /** Enter in a line: split it at the caret into this line and the next.
   * An empty line stays as it is: a stray Enter while the field opens never
   * makes an empty step (#hjnmsegm, #e9zjzkjx). `rest`: held keys for the
   * next line. False when nothing happened. */
  const enter = (rest: HeldKey[] = []): boolean => {
    if (doc.current.text === "") return false;
    const [from, to] = selected();
    const [first, second] = splitLine(retype(doc.current, doc.current.text.slice(0, from) + doc.current.text.slice(to), from), from);
    // The next line opens later: hold the keys typed until then.
    typeAhead.start(rest, t("stage.typeLine"));
    callbacks.current.onEnter(writeLine(first), writeLine(second));
    return true;
  };

  /** Keys held while this field opened, in order. */
  const replay = (keys: HeldKey[]) => {
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      if (key.kind === "text") insert(mode === "answer" ? key.text.replace(/\n/g, " ") : key.text);
      else if (key.kind === "backspace") erase();
      else if (key.shift) {
        if (mode === "line") insert("\n");
      } else if (mode === "line" && enter(keys.slice(index + 1))) return;
    }
  };

  // A change from outside (undo, the panel): show it.
  useEffect(() => {
    if (source === written.current) return;
    const next = parseLine(source);
    if (!next) {
      callbacks.current.onClose();
      return;
    }
    written.current = source;
    doc.current = next;
    if (ready) {
      draw(lastRange.current);
      update();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  useEffect(() => {
    if (!ready) return;
    // Also when the preview was reloaded while typing: the new player draws
    // the line's letters again under the field.
    hide.current(true);
    if (placed.current) return () => hide.current(false);
    placed.current = true;
    const node = field.current!;
    node.focus({ preventScroll: true });
    revealOnStage(node);
    let at = doc.current.text.length;
    if ("offset" in start) at = Math.min(start.offset, at);
    else at = pointed(node, start.x, start.y);
    const selection = node.ownerDocument.getSelection();
    selection?.removeAllRanges();
    const from = "offset" in start && start.whole ? 0 : at;
    selection?.addRange(rangeIn(node, from, at));
    lastRange.current = [from, at];
    // Keys held since Enter go in now. Run outside this effect, in one sync
    // batch: an Enter among them moves the stage to the next moment and opens
    // its line together, as a real key press does; split across two renders,
    // the moment would move first and close the typing.
    const held = takeHeld?.() ?? [];
    let alive = true;
    if (held.length > 0) queueMicrotask(() => { if (alive) flushSync(() => replay(held)); });
    return () => {
      alive = false;
      hide.current(false);
    };
    // The caret is placed once; the player is hidden again for each new one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, client]);

  useEffect(() => {
    if (!ready) return;
    const node = field.current!;
    const begin = () => {
      const selection = node.ownerDocument.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      composing.current = range ? offsetIn(node, range.startContainer, range.startOffset) : null;
    };
    const end = () => {
      composing.current = null;
      typed();
    };
    const document = node.ownerDocument;
    document.addEventListener("selectionchange", update);
    node.addEventListener("focus", update);
    node.addEventListener("blur", update);
    node.addEventListener("compositionstart", begin);
    node.addEventListener("compositionend", end);
    update();
    return () => {
      document.removeEventListener("selectionchange", update);
      node.removeEventListener("focus", update);
      node.removeEventListener("blur", update);
      node.removeEventListener("compositionstart", begin);
      node.removeEventListener("compositionend", end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    onApi?.({
      edit(change, options) {
        let [from, to] = selected();
        if (from === to && options?.at !== "caret") [from, to] = wordAt(doc.current.text, from);
        const next = change(doc.current, from, to);
        if (next === doc.current) return;
        const fonts = new Set(next.styles.map((style) => roleOf(style.font)));
        void Promise.all([...fonts].map(loadRole)).then(() => {
          doc.current = next;
          written.current = writeLine(next);
          field.current?.focus({ preventScroll: true });
          draw(lastRange.current);
          callbacks.current.onChange(written.current);
          update();
        });
      },
      caret: () => selected()[1],
      point(x, y) {
        const node = field.current;
        if (!node) return;
        const at = pointed(node, x, y);
        node.focus({ preventScroll: true });
        const selection = node.ownerDocument.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(rangeIn(node, at, at));
        update();
      },
    });
    return () => onApi?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const style: CSSProperties = {
    ...stageTextStyle(metrics, frame, layout?.baseline, layout?.zoom, rows),
    fontFamily: families.current[primaryRole],
    minHeight: metrics.font.line_height * (layout?.zoom ?? 1),
    // The player's ADV quotes: drawn around the letters, never typed over.
    ["--stage-quote-open" as string]: JSON.stringify(metrics.quote_open ?? ""),
    ["--stage-quote-close" as string]: JSON.stringify(metrics.quote_close ?? ""),
    visibility: ready ? "visible" : "hidden",
  };
  return (
    <div className={`stage-text${mode === "answer" ? " answer" : ""}`} data-testid={mode === "answer" ? "stage-answer-text" : "stage-text"} data-ready={ready || undefined} data-zoom={layout?.zoom}>
      <div
        ref={field}
        className="stage-text-field"
        data-history="project"
        style={style}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={mode === "answer" ? t("stage.answer", { n: "" }).trim() : t("stage.typeLine")}
        aria-description={mode === "answer" ? t("stage.answerKeys") : t("stage.lineKeys")}
        spellCheck={false}
        onInput={(event) => {
          if ((event.nativeEvent as InputEvent).isComposing) {
            // The letters stay as the input method put them; only the rows change.
            fit();
            return;
          }
          typed();
        }}
        onPaste={(event) => {
          // Only letters: formatting comes from the line, not from the clipboard.
          event.preventDefault();
          const pasted = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
          insert(mode === "answer" ? pasted.replace(/\n+/g, " ") : pasted);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          const flag = formatFlagKey(event.nativeEvent);
          if (flag) {
            event.preventDefault();
            formatSelection(flag);
            return;
          }
          const key = physicalLetter(event.nativeEvent);
          if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
            // One history for the stage and the panel (A-37).
            event.preventDefault();
            const store = useEditor.getState();
            if (key === "y" || event.shiftKey) store.redo();
            else store.undo();
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            callbacks.current.onClose();
            return;
          }
          if (mode === "answer") {
            if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
              event.preventDefault();
              callbacks.current.onMove?.(event.key === "ArrowUp" ? -1 : 1);
              return;
            }
            if (event.key === "Backspace" && doc.current.text === "") {
              event.preventDefault();
              callbacks.current.onRemove?.();
              return;
            }
            if (event.key !== "Enter") return;
            // An answer is one row of words: Enter adds the next answer.
            event.preventDefault();
            if (!event.shiftKey) callbacks.current.onEnter(written.current, "");
            return;
          }
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (event.shiftKey) {
            insert("\n");
            return;
          }
          enter();
        }}
      />
      {mode === "line" && ready && doc.current.text === "" && (
        // An empty line says where its words go (QA F11).
        <span className="stage-text-hint" aria-hidden="true" style={{ ...style, color: metrics.font.color }} data-testid="stage-type-here">
          {t("stage.typeHere")}
        </span>
      )}
      {marks.caret && (
        // A new key restarts the blinking: the caret is solid while it moves.
        <i key={marks.at} className="stage-caret" style={{ ...marks.caret, background: metrics.font.color }} data-testid="stage-caret" />
      )}
      {marks.lines.map((line, index) => (
        <i key={index} className="stage-composing" style={{ ...line, background: metrics.font.color }} data-testid="stage-composing" />
      ))}
      {marks.pauses.map((pause, index) => (
        <i key={`p${index}`} className="stage-pause" style={pause} data-testid="stage-pause" />
      ))}
    </div>
  );
}
