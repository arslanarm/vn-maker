import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Box } from "./stageMenuPlace";
import { DESTINATION_HEIGHT, hintPlace, namePlace } from "./stageTagPlace";

/** Runs `place` with the stage around `ref` after every render and whenever
 * the stage changes its size. */
function usePlaced(ref: RefObject<HTMLElement | null>, place: (node: HTMLElement, stage: HTMLElement) => void) {
  useLayoutEffect(() => {
    const node = ref.current;
    const stage = node?.closest<HTMLElement>(".stage-overlay");
    if (!node || !stage) return;
    const run = () => place(node, stage);
    run();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(run);
    observer.observe(stage);
    return () => observer.disconnect();
  });
}

const ANSWERS = '[data-stage-item^="game.choice."]';
const DESTINATIONS = ".stage-destination-button";

/** Boxes of everything on the stage that matches, in the stage's pixels. */
function boxes(stage: HTMLElement, selector: string): Box[] {
  const around = stage.getBoundingClientRect();
  return Array.from(stage.querySelectorAll(selector), (node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return { left: left - around.left, top: top - around.top, width, height };
  }).filter((box) => box.width > 0 && box.height > 0);
}

const sizeOf = (node: HTMLElement) => {
  const { width, height } = node.getBoundingClientRect();
  return { width, height };
};

/** The name on an element's frame; put it inside that frame. An answer's is
 * not shown when it has no free place: it would lie on somebody's words, and
 * the frame and the panel say which answer it is. Another element's then goes
 * inside the frame. */
export function StageTag({ text, end, answer, row }: { text: string; end: boolean; answer: boolean; row: boolean }) {
  const tag = useRef<HTMLSpanElement>(null);
  usePlaced(tag, (node, stage) => {
    const outline = node.parentElement;
    if (!outline) return;
    const around = stage.getBoundingClientRect();
    const frame = outline.getBoundingClientRect();
    // Its place counts from inside the frame's line.
    const line = outline.clientLeft;
    const item = { left: frame.left - around.left + line, top: frame.top - around.top + line, width: frame.width - 2 * line, height: frame.height - 2 * line };
    const spot = namePlace({ stage: around, item, tag: sizeOf(node), avoid: boxes(stage, `${ANSWERS}, ${DESTINATIONS}`), end, answer, row, rowTag: Math.max(DESTINATION_HEIGHT, ...(row ? boxes(stage, DESTINATIONS).map((box) => box.height) : [])) });
    node.dataset.place = spot ? "free" : answer ? "none" : "inside";
    const { left, top } = spot ?? { left: Math.max(0, item.left), top: Math.max(0, item.top) };
    node.style.left = `${left - item.left}px`;
    node.style.top = `${top - item.top}px`;
  });
  return <span ref={tag} className="stage-tag">{text}</span>;
}

/** What to do first on an empty stage, while answers are on it: clear of them
 * and their tags, or not at all. */
export function ChoiceHint({ text }: { text: string }) {
  const hint = useRef<HTMLParagraphElement>(null);
  usePlaced(hint, (node, stage) => {
    const spot = hintPlace(stage.getBoundingClientRect(), sizeOf(node), boxes(stage, `${ANSWERS}, ${DESTINATIONS}, .stage-outline.selected .stage-tag:not([data-place="none"])`));
    node.style.visibility = spot ? "visible" : "hidden";
    node.style.left = `${spot?.left ?? 0}px`;
    node.style.top = `${spot?.top ?? 0}px`;
  });
  return <p ref={hint} className="stage-empty-hint placed" data-testid="stage-empty-hint">{text}</p>;
}
