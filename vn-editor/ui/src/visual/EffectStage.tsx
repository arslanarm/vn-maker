// The scrub bar on the stage for the effect opened from a moment chip
// (design frame 08). The player draws the effect part-way; the bar is editor
// chrome and never part of a still or a thumbnail.

import { useEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "../store";
import { ScrubBar, type ScrubMode } from "./ScrubBar";
import { sceneChangeHasEffect, sceneChangeLeadIn, sceneChangeScrub } from "./sceneScrub";
import type { ScrubAnswer } from "./stageProtocol";
import { useStage } from "./stageSession";
import { playerLeadIn } from "../scene/leadIn";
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
  const playerScrubsScenes = useStage((state) => state.sceneScrub);
  const leadInVersion = useStage((state) => state.stillLeadIn);
  const project = useEditor((state) => state.snapshot?.project);
  const themeScene = useEditor((state) => (state.snapshot?.theme as { transitions?: { scene?: unknown } } | null | undefined)?.transitions?.scene);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  // The player said how long the effect is (a scene change may be instant).
  const [answered, setAnswered] = useState(false);
  const asked = useRef(0);
  const live = stageMode !== "pending";
  const isScene = effect.kind === "sceneIn" || effect.kind === "sceneOut";
  // Which two moments a scene chip blends (`scene_transition_scrub_version`).
  const change = useMemo(
    () => (isScene && project ? sceneChangeScrub(project as never, sceneId, effect.kind as "sceneIn" | "sceneOut", leadInVersion) : null),
    [isScene, project, sceneId, effect.kind, leadInVersion],
  );
  const asksPlayer = scrubModeFor(effect.kind, stageMode === "live" && playerScrubs, playerScrubsScenes) === "scrub";
  // A player that could not answer shows the greyed bar of an old one; a
  // scene change it could not show is watched with ▶ as before.
  const playerMode: ScrubMode = asksPlayer && failed ? (isScene ? "scene" : "old") : scrubModeFor(effect.kind, asksPlayer, playerScrubsScenes);
  // A camera move of 0 s jumps at once: nothing to scrub (frame 09). So does a
  // scene change without an effect.
  const sceneHasEffect = isScene && change && project ? sceneChangeHasEffect(project as never, change, themeScene) : false;
  const mode: ScrubMode = effect.kind === "camera" && playerMode === "scrub" && knownDurationMs === 0
    ? "instant"
    : isScene && playerMode === "scrub" && answered && duration === 0
      ? sceneHasEffect ? "sceneSetTime" : "sceneInstant"
      : playerMode;
  const scrubs = asksPlayer;
  const ask = (timeMs: number): Promise<ScrubAnswer | null> => {
    if (!client) return Promise.resolve(null);
    if (!isScene) return client.scrub(sceneId, effect.stepId, timeMs, project ? playerLeadIn(project as never, sceneId, leadInVersion) : []);
    if (!change) return Promise.resolve({ ok: false, error: "no scene change" });
    return client.scrubScene(change, timeMs, project ? sceneChangeLeadIn(project as never, sceneId, effect.kind as "sceneIn" | "sceneOut", leadInVersion) : []);
  };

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
      setAnswered(false);
    }
    if (!scrubs || !client || !live || idle) return;
    // Asking the (maybe new) player again: an earlier player's failure no longer counts.
    setFailed(false);
    const request = ++asked.current;
    void ask(timeRef.current).then((answer) => {
      if (request !== asked.current) return;
      if (!answer || !answer.ok) { setFailed(true); return; }
      setDuration(answer.durationMs);
      setAnswered(true);
    });
    // A new chip starts again; a new player shows the same time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneId, effect.stepId, effect.kind, client, scrubs, live, idle]);

  // The stage settled on the moment again: show the effect where it was.
  useEffect(() => {
    if (!scrubs || !client || !live || !revision || idle) return;
    void ask(timeRef.current).then((answer) => {
      if (answer?.ok) { setDuration(answer.durationMs); setAnswered(true); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  const seek = (timeMs: number) => {
    timeRef.current = timeMs;
    onWatch?.();
    setTime(timeMs);
    if (!client) return;
    void ask(timeMs).then((answer) => {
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
