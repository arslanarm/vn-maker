// The scrub bar on the stage for the effect opened from a moment chip
// (design frame 08). The player draws the effect part-way; the bar is editor
// chrome and never part of a still or a thumbnail.

import { useEffect, useRef, useState } from "react";
import { ScrubBar } from "./ScrubBar";
import { useStage } from "./stageSession";
import { autoplayFor, prefersReducedMotion, scrubModeFor, type EffectTarget } from "./effectTarget";

export function EffectStage({ sceneId, effect, revision, idle = false, knownDurationMs = 0, onWatch, onPlay }: {
  sceneId: string;
  effect: EffectTarget;
  /** Changes each time the stage was told to show the moment again (an edit,
   * a new moment): the effect is asked for again at the same time. */
  revision: unknown;
  /** The stage shows something else (the camera frame): ask the player only
   * once the bar is used. */
  idle?: boolean;
  /** How long it is before the player says (the camera step's own time). */
  knownDurationMs?: number;
  /** The bar was used. */
  onWatch?: () => void;
  /** ▶ for what can't be scrubbed: the stage plays it as the game does. */
  onPlay: () => void;
}) {
  const client = useStage((state) => state.client);
  const stageMode = useStage((state) => state.mode);
  const playerScrubs = useStage((state) => state.effectScrub);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const asked = useRef(0);
  const live = stageMode !== "pending";
  const asksPlayer = scrubModeFor(effect.kind, stageMode === "live" && playerScrubs) === "scrub";
  // A player that could not answer shows the greyed bar of an old one.
  const playerMode = asksPlayer && failed ? "old" : scrubModeFor(effect.kind, asksPlayer);
  // A camera move of 0 s jumps at once: nothing to scrub (frame 09).
  const mode = effect.kind === "camera" && playerMode === "scrub" && knownDurationMs === 0 ? "instant" : playerMode;
  const scrubs = asksPlayer;

  const timeRef = useRef(time);
  timeRef.current = time;
  // Which chip the bar was set up for. Leaving the camera's aim view or a
  // player reload keeps the time the bar was moved to.
  const opened = useRef("");

  // Opening a chip shows the effect's start and learns how long it is.
  useEffect(() => {
    const chip = `${sceneId}\u0000${effect.stepId}\u0000${effect.kind}`;
    const same = opened.current === chip;
    opened.current = chip;
    if (!same) {
      setDuration(0);
      setTime(0);
      timeRef.current = 0;
      setFailed(false);
    }
    if (!scrubs || !client || !live || idle) return;
    // Asking the (maybe new) player again: an earlier player's failure no longer counts.
    setFailed(false);
    const request = ++asked.current;
    void client.scrub(sceneId, effect.stepId, timeRef.current).then((answer) => {
      if (request !== asked.current) return;
      if (!answer || !answer.ok) { setFailed(true); return; }
      setDuration(answer.durationMs);
    });
    // A new chip starts again; a new player shows the same time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneId, effect.stepId, effect.kind, client, scrubs, live, idle]);

  // The stage settled on the moment again: show the effect where it was.
  useEffect(() => {
    if (!scrubs || !client || !live || !revision || idle) return;
    void client.scrub(sceneId, effect.stepId, timeRef.current).then((answer) => {
      if (answer?.ok) setDuration(answer.durationMs);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  const seek = (timeMs: number) => {
    timeRef.current = timeMs;
    onWatch?.();
    setTime(timeMs);
    if (!client) return;
    void client.scrub(sceneId, effect.stepId, timeMs).then((answer) => {
      if (answer?.ok && answer.durationMs !== duration) setDuration(answer.durationMs);
    });
  };

  if (!live) return null;
  return (
    <ScrubBar
      key={`${effect.stepId}:${effect.kind}`}
      mode={mode}
      durationMs={duration || knownDurationMs}
      timeMs={time}
      autoplay={!idle && effect.kind !== "camera" && autoplayFor(mode, prefersReducedMotion())}
      onSeek={seek}
      onPlay={onPlay}
    />
  );
}
