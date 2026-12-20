import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useI18n } from "../I18nProvider";
import { getLocale, t } from "../i18n";
import { playhead, progressAt, scrubLabel, secondsText, stepTime, timeAtPointer } from "./scrub";

/** What the bar can do for the selected chip (design frame 08):
 * - `scrub`: drag through the effect on the stage;
 * - `scene`: a scene change, only played (▶ works, the track is greyed);
 * - `noRange`: shake, blur, dim, tint: no start and end to scrub (▶ works);
 * - `old`: an older player template shows the settled still (all greyed);
 * - `instant`: a camera move that takes 0 s jumps at once (▶ works, the track is greyed);
 * - `sceneInstant`: a scrubbable scene change that resolves to no effect (▶ works, the track is greyed);
 * - `sceneSetTime`: a scene change with an effect at 0 s (▶ works, the track is greyed). */
export type ScrubMode = "scrub" | "scene" | "noRange" | "old" | "instant" | "sceneInstant" | "sceneSetTime";

const WHY: Record<Exclude<ScrubMode, "scrub">, "scrub.why.scene" | "scrub.why.noRange" | "scrub.why.old" | "scrub.why.instant" | "scrub.why.sceneInstant" | "scrub.why.sceneSetTime"> = {
  scene: "scrub.why.scene",
  noRange: "scrub.why.noRange",
  old: "scrub.why.old",
  instant: "scrub.why.instant",
  sceneInstant: "scrub.why.sceneInstant",
  sceneSetTime: "scrub.why.sceneSetTime",
};

/** The bar at the bottom of the stage. Editor chrome: never in stills. */
export function ScrubBar({
  mode,
  durationMs,
  timeMs,
  autoplay,
  onSeek,
  onPlay,
}: {
  mode: ScrubMode;
  durationMs: number;
  timeMs: number;
  /** Play once when the chip is chosen; off with reduce motion. */
  autoplay: boolean;
  /** Show the effect at this time (scrub mode). */
  onSeek: (timeMs: number) => void;
  /** Play it on the stage instead (scene changes, shake, effects). */
  onPlay: () => void;
}) {
  useI18n();
  const [playing, setPlaying] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const seekRef = useRef(onSeek);
  seekRef.current = onSeek;
  const scrubbing = mode === "scrub" && durationMs > 0;

  // Playing walks the same frames as dragging, one per animation frame.
  useEffect(() => {
    if (!playing || !scrubbing) return;
    const from = timeMs >= durationMs ? 0 : timeMs;
    const started = performance.now();
    let frame = 0;
    const step = () => {
      const at = playhead(from, performance.now() - started, durationMs, false);
      seekRef.current(at.timeMs);
      if (at.ended) setPlaying(false);
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // Only a new play starts the clock again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, scrubbing, durationMs]);

  // A newly chosen effect plays once, unless motion is reduced.
  useEffect(() => {
    if (autoplay && scrubbing) setPlaying(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, scrubbing, durationMs]);

  const seekAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = track.current?.getBoundingClientRect();
    if (!box) return;
    onSeek(timeAtPointer(event.clientX, box.left, box.width, durationMs));
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    const keys: Record<string, () => number> = {
      ArrowRight: () => stepTime(timeMs, durationMs, 1, event.shiftKey),
      ArrowUp: () => stepTime(timeMs, durationMs, 1, event.shiftKey),
      ArrowLeft: () => stepTime(timeMs, durationMs, -1, event.shiftKey),
      ArrowDown: () => stepTime(timeMs, durationMs, -1, event.shiftKey),
      Home: () => 0,
      End: () => durationMs,
    };
    const next = keys[event.key];
    if (!next) return;
    event.preventDefault();
    setPlaying(false);
    onSeek(next());
  };

  const why = mode === "scrub" ? null : t(WHY[mode]);
  const progress = scrubbing ? progressAt(timeMs, durationMs) : 0;
  const atEnd = scrubbing && timeMs >= durationMs;
  const playLabel = playing ? t("scrub.pause") : atEnd ? t("scrub.replay") : t("scrub.play");
  return (
    <div className={`scrub-bar${scrubbing ? "" : " greyed"}`} data-testid="scrub-bar" data-mode={mode}>
      <button
        type="button"
        className="scrub-play"
        data-testid="scrub-play"
        aria-label={playLabel}
        title={playLabel}
        disabled={mode === "old"}
        onClick={() => {
          if (scrubbing) setPlaying((on) => !on);
          else onPlay();
        }}
      >
        {playing ? "❚❚" : atEnd ? "↻" : "▶"}
      </button>
      <div
        ref={track}
        className="scrub-track"
        data-testid="scrub-track"
        role="slider"
        tabIndex={scrubbing ? 0 : -1}
        aria-label={why ?? t("scrub.track")}
        aria-disabled={!scrubbing}
        aria-valuemin={0}
        aria-valuemax={scrubbing ? durationMs / 1000 : 0}
        aria-valuenow={scrubbing ? timeMs / 1000 : 0}
        aria-valuetext={scrubbing ? `${secondsText(timeMs, getLocale())} ${t("scrub.seconds")}` : undefined}
        onKeyDown={onKey}
        onPointerDown={(event) => {
          if (!scrubbing) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setPlaying(false);
          seekAt(event);
        }}
        onPointerMove={(event) => {
          if (scrubbing && event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event);
        }}
      >
        <span className="scrub-fill" style={{ width: `${progress * 100}%` }} />
        <span className="scrub-knob" style={{ left: `${progress * 100}%` }} />
      </div>
      {why ? (
        <span className="scrub-why" data-testid="scrub-why" title={why}>
          {why}
        </span>
      ) : (
        <span className="scrub-time" data-testid="scrub-time">
          {scrubLabel(timeMs, durationMs, getLocale())} {t("scrub.seconds")}
        </span>
      )}
    </div>
  );
}
