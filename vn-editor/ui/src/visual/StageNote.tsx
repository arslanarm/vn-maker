import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor } from "../store";
import { useSceneStepIndex } from "../v2/stage";
import { noteActionHappened, noteGone } from "./noteLife";

export type NoteAction = { label: string; run: () => void };

/** "Changed in every scene": in the row under the preview, off the dialogue box
 * and the quick buttons it speaks of; without room there, at the top of the
 * stage (#vahqgpkx). */
export function EverySceneNote({ slot, ...note }: { slot: HTMLElement | null; text: string; action: NoteAction; onGone: () => void }) {
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    if (!slot) return;
    const measure = () => {
      // The words never wrap, so the note is as wide in either place.
      const shown = document.querySelector<HTMLElement>(".stage-note-all");
      if (shown) setFits(shown.offsetWidth <= slot.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    return () => observer.disconnect();
  }, [slot]);
  if (slot && fits) return createPortal(<StageNote {...note} everyScene place="row" />, slot);
  return <StageNote {...note} everyScene place="top" />;
}

/** The one note on the stage. It stays long enough to reach its button: see
 * noteLife. Remount it (key) for a new note so its time starts again. */
export function StageNote({ text, title, action, onGone, everyScene = false, place = "stage" }: {
  text: string;
  /** Tooltip: what the text had to cut. */
  title?: string;
  action?: NoteAction;
  onGone: () => void;
  /** A change to every scene: the violet "for all" look. Otherwise neutral. */
  everyScene?: boolean;
  /** On the stage's bottom edge, at the middle of its top edge, or in the row
   * under the preview. */
  place?: "stage" | "top" | "row";
}) {
  const shownAt = useRef(Date.now());
  const acted = useRef(false);
  const undone = useRef(false);
  const pointer = useRef(false);
  const focus = useRef(false);
  const [gone, setGone] = useState(false);
  const [step] = useSceneStepIndex();
  const firstStep = useRef(step);
  if (step !== firstStep.current) acted.current = true;

  useEffect(() => {
    const start = useEditor.getState();
    return useEditor.subscribe((state) => {
      if (state.historyRevision !== start.historyRevision) undone.current = true;
      else if (noteActionHappened(start, state)) acted.current = true;
    });
  }, []);

  useEffect(() => {
    if (gone) return;
    const check = () => {
      const life = {
        elapsed: Date.now() - shownAt.current,
        acted: acted.current,
        undone: undone.current,
        held: pointer.current || focus.current,
      };
      if (noteGone(life)) setGone(true);
    };
    const timer = window.setInterval(check, 250);
    return () => window.clearInterval(timer);
  }, [gone]);

  useEffect(() => {
    if (gone) onGone();
  }, [gone, onGone]);

  if (gone) return null;
  return (
    <p
      className={`stage-note${everyScene ? " stage-note-all" : ""}${place === "stage" ? "" : ` stage-note-${place}`}`}
      role="status"
      title={title}
      data-testid="stage-note"
      data-reach={everyScene ? "all" : "here"}
      onPointerEnter={() => { pointer.current = true; }}
      onPointerLeave={() => { pointer.current = false; }}
      onFocus={() => { focus.current = true; }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) focus.current = false; }}
    >
      {text}{" "}
      {action && (
        <button type="button" onClick={() => { action.run(); setGone(true); }}>{action.label}</button>
      )}
    </p>
  );
}
