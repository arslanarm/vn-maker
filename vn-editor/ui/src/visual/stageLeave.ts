import { storyTarget } from "./storyElements";

/** Where typing on the stage was started: the scene, the moment and what
 * was typed in (the line, or answer N). */
export interface TypingAt {
  scene: string;
  moment: number;
  /** `null`: the line; a number: that answer. */
  answer: number | null;
}

/** What the stage shows and has selected now. */
export interface StageNow {
  scene: string;
  moment: number;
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
  return target?.kind === "answer" && target.index === typing.answer;
}

/** Sent when the story starts playing (Play, Play from here): whatever is
 * being typed on the stage closes and the line is no longer outlined. */
export const STAGE_LEAVE_EVENT = "vn-stage-leave";

export function leaveStage() {
  // The store also runs without a page (unit tests).
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STAGE_LEAVE_EVENT));
}
