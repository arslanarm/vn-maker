import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store";
import { useSceneStepIndex } from "../v2/stage";
import { noteGone } from "./noteLife";

export type NoteAction = { label: string; run: () => void };

/** The one note on the stage. It stays long enough to reach its button: see
 * noteLife. Remount it (key) for a new note so its time starts again. */
export function StageNote({ text, action, onGone }: { text: string; action?: NoteAction; onGone: () => void }) {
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
      else if (
        state.snapshot !== start.snapshot ||
        state.visualSelectedId !== start.visualSelectedId ||
        state.sceneId !== start.sceneId
      ) acted.current = true;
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
      className="stage-note"
      role="status"
      data-testid="stage-note"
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
