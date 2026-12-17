import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { t } from "../i18n";
import { caretAt, compositionLines, offsetIn, rangeIn, type Box } from "./stageCaret";
import { STAGE_FALLBACK_FONT, type StageFonts } from "./stageFonts";
import type { StageClient } from "./stageProtocol";
import {
  measureFirstBaseline,
  stageSpanStyle,
  stageTextStyle,
  stageTextZoom,
  type StageFontFaces,
  type StageTextMetrics,
} from "./stageText";

interface Fonts {
  line: string;
  /** Families of `{font=…}` runs. */
  runs: Record<string, string>;
}

async function loadFonts(client: StageClient, fonts: StageFonts, metrics: StageTextMetrics): Promise<Fonts> {
  const faces = metrics.font_faces as Record<string, StageFontFaces | undefined>;
  const load = (name: string) => (faces[name] ? fonts.family(client, faces[name]) : Promise.resolve(STAGE_FALLBACK_FONT));
  const names = [...new Set(metrics.spans.map((span) => span.font).filter((name): name is string => name !== null))];
  const [line, ...families] = await Promise.all([load("dialogue"), ...names.map(load)]);
  return { line, runs: Object.fromEntries(names.map((name, index) => [name, families[index]])) };
}

/** The letters of a line, typed where the player draws them. It shows itself
 * only once its fonts are in place and then asks for the player's own letters
 * to be hidden, so neither opening nor closing it moves the text. */
export function StageTextField({
  client,
  fonts,
  metrics,
  text,
  frame,
  onInput,
  onClose,
}: {
  client: StageClient;
  fonts: StageFonts;
  metrics: StageTextMetrics;
  /** The line without its tags. */
  text: string;
  frame: { width: number; height: number };
  onInput?: (text: string) => void;
  onClose: () => void;
}) {
  const field = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<Fonts | null>(null);
  const [layout, setLayout] = useState<{ zoom: number; baseline?: number } | null>(null);
  const [marks, setMarks] = useState<{ caret: Box | null; lines: Box[]; at: number }>({ caret: null, lines: [], at: 0 });
  const composing = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadFonts(client, fonts, metrics).then((next) => { if (!cancelled) setLoaded(next); });
    return () => { cancelled = true; };
  }, [client, fonts, metrics]);

  // The browser owns the letters while the field is open: React fills it once.
  useLayoutEffect(() => {
    const node = field.current;
    if (!node || !loaded) return;
    const zoom = stageTextZoom(node.parentElement!, loaded.line, metrics.font.size);
    const letters = Array.from(text);
    node.replaceChildren(
      ...metrics.spans.map((span) => {
        const run = document.createElement("span");
        run.textContent = letters.slice(span.start, span.end).join("");
        const style = stageSpanStyle(span, metrics.font.size, zoom);
        Object.assign(run.style, { ...style, fontSize: `${style.fontSize}px`, lineHeight: "0" });
        if (span.font) run.style.fontFamily = loaded.runs[span.font];
        return run;
      }),
    );
    setLayout({ zoom });
  }, [loaded, metrics, text]);

  useLayoutEffect(() => {
    const node = field.current;
    if (!node || !layout || layout.baseline !== undefined) return;
    setLayout({ ...layout, baseline: measureFirstBaseline(node) });
  }, [layout]);

  const ready = layout?.baseline !== undefined;
  useEffect(() => {
    if (!ready) return;
    void client.text(true);
    const node = field.current!;
    node.focus({ preventScroll: true });
    const selection = node.ownerDocument.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(rangeIn(node, node.textContent!.length, node.textContent!.length));
    return () => { void client.text(false); };
  }, [ready, client]);

  useEffect(() => {
    if (!ready) return;
    const node = field.current!;
    const update = () => {
      const selection = node.ownerDocument.getSelection();
      const origin = node.parentElement!.getBoundingClientRect();
      const inside = (box: Box): Box => ({ ...box, left: box.left - origin.left, top: box.top - origin.top });
      if (!selection?.focusNode || !node.contains(selection.focusNode) || node.ownerDocument.activeElement !== node) {
        setMarks((marks) => ({ ...marks, caret: null, lines: [] }));
        return;
      }
      const at = offsetIn(node, selection.focusNode, selection.focusOffset);
      const caret = selection.isCollapsed ? caretAt(node, at) : null;
      const lines = composing.current === null ? [] : compositionLines(node, composing.current, at);
      setMarks({ caret: caret && inside(caret), lines: lines.map(inside), at });
    };
    const start = () => {
      const selection = node.ownerDocument.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      composing.current = range ? offsetIn(node, range.startContainer, range.startOffset) : null;
    };
    const end = () => { composing.current = null; update(); };
    const document = node.ownerDocument;
    document.addEventListener("selectionchange", update);
    node.addEventListener("input", update);
    node.addEventListener("focus", update);
    node.addEventListener("blur", update);
    node.addEventListener("compositionstart", start);
    node.addEventListener("compositionend", end);
    update();
    return () => {
      document.removeEventListener("selectionchange", update);
      node.removeEventListener("input", update);
      node.removeEventListener("focus", update);
      node.removeEventListener("blur", update);
      node.removeEventListener("compositionstart", start);
      node.removeEventListener("compositionend", end);
    };
  }, [ready]);

  const style: CSSProperties = {
    ...stageTextStyle(metrics, frame, layout?.baseline, layout?.zoom),
    fontFamily: loaded?.line,
    visibility: ready ? "visible" : "hidden",
  };
  return (
    <div className="stage-text" data-testid="stage-text" data-ready={ready || undefined} data-zoom={layout?.zoom}>
      <div
        ref={field}
        className="stage-text-field"
        style={style}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={t("stage.line")}
        spellCheck={false}
        onInput={(event) => onInput?.(event.currentTarget.textContent ?? "")}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onClose();
        }}
      />
      {marks.caret && (
        // A new key restarts the blinking: the caret is solid while it moves.
        <i key={marks.at} className="stage-caret" style={{ ...marks.caret, background: metrics.font.color }} data-testid="stage-caret" />
      )}
      {marks.lines.map((line, index) => (
        <i key={index} className="stage-composing" style={{ ...line, background: metrics.font.color }} data-testid="stage-composing" />
      ))}
    </div>
  );
}
