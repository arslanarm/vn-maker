import { storyTarget } from "./storyElements";

/** Where typing on the stage was started: the scene, the moment and what
 * was typed in (the line, or answer N). */
export interface TypingAt {
  scene: string;
  moment: number;
  /** The answers are the scene's ending. Its own card keeps the scene's last
   * step, so the moment alone does not tell it from that step's card. */
  ending: boolean;
  /** `null`: the line; a number: that answer. */
  answer: number | null;
}

/** What the stage shows and has selected now. */
export interface StageNow {
  scene: string;
  moment: number;
  ending: boolean;
  selectedId: string | null;
  live: boolean;
}

/** Typing stays open only while its line (or answer) stays selected on the
 * moment where it began, in a live stage. Clicking the background, Esc out,
 * another moment, another selection or Play all leave it (QA F1). */
export function keepsTyping(typing: TypingAt, now: StageNow): boolean {
  if (!now.live || typing.scene !== now.scene || typing.moment !== now.moment || !now.selectedId) return false;
  const target = storyTarget({ id: now.selectedId, source: "scene" });
  if (typing.answer === null) return target?.kind === "text";
  return target?.kind === "answer" && target.index === typing.answer && typing.ending === now.ending;
}

/** Sent when the story starts playing (Play, Play from here): whatever is
 * being typed on the stage closes and the line is no longer outlined. */
export const STAGE_LEAVE_EVENT = "vn-stage-leave";

export function leaveStage() {
  // The store also runs without a page (unit tests).
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STAGE_LEAVE_EVENT));
}

/** What an event landed on, while the stage waits to start typing. */
export type WaitPlace =
  /** The stage's own field, or a box holding keys for it. */
  | "stage"
  /** The card of the moment or step shown now: choosing it again changes nothing. */
  | "card"
  /** A field of the editor: text, a number, a list. */
  | "field"
  /** A button or another control. */
  | "control"
  | "none";

const STAGE_FIELDS = '.stage-text, .stage-type-ahead, .stage-answer-holding, .stage-answer-field';

export function waitPlace(target: EventTarget | null): WaitPlace {
  const node = target as Element | null;
  if (typeof node?.closest !== "function") return "none";
  if (node.closest(STAGE_FIELDS)) return "stage";
  if (node.closest(".v2-moment-card.active, .v2-strip-card.active")) return "card";
  if (node.closest("input, textarea, select, [contenteditable=true]")) return "field";
  return node.closest("button, a, summary, [role], [tabindex]") ? "control" : "none";
}

/** The stage starts typing a new line or answer only once the player has
 * drawn it. True when the artist has begun something else meanwhile, so the
 * stage must not take the focus any more (#9rn8byth). Focus alone counts only
 * in a field: a closing menu gives it back to its button by itself. */
export function startsElsewhere(event: { type: string; key?: string; repeat?: boolean }, place: WaitPlace): boolean {
  if (event.type === "pointerdown") return place !== "stage" && place !== "card";
  if (event.type === "focusin") return place === "field";
  if (event.type !== "keydown" || event.repeat) return false;
  if (event.key === "Tab") return true;
  return place === "control" && ["Enter", " ", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key ?? "");
}
