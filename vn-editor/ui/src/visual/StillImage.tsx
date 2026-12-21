import { useRef, type ReactNode } from "react";
import type { StillRequest } from "./stageProtocol";
import { useStill, useStillFailed } from "./stills";

/** A card's picture: the player's still when there is one, else `fallback`.
 * Keep `request` stable between renders; null means nothing to ask for,
 * undefined not known yet (the last picture stays). `data-still-failed`: the
 * last request got no picture, so a stand-in stops showing that it waits. */
export function StillImage({ card, request, className, fallback }: {
  card: string;
  request: StillRequest | null | undefined;
  className: string;
  fallback?: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const url = useStill(card, request, ref);
  const failed = useStillFailed(card) || request === null;
  return (
    <span ref={ref} className={className} data-still-card={card} data-still={url ? "1" : "0"} data-still-failed={failed ? "1" : undefined} aria-hidden="true">
      {url ? <img className="v2-still" src={url} alt="" draggable={false} /> : fallback}
    </span>
  );
}
