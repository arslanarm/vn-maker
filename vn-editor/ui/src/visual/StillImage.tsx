import { useRef, type ReactNode } from "react";
import type { StillRequest } from "./stageProtocol";
import { useStill } from "./stills";

/** A card's picture: the player's still when there is one, else `fallback`.
 * Keep `request` stable between renders; null means nothing to ask for. */
export function StillImage({ card, request, className, fallback }: {
  card: string;
  request: StillRequest | null;
  className: string;
  fallback?: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const url = useStill(card, request, ref);
  return (
    <span ref={ref} className={className} data-still-card={card} data-still={url ? "1" : "0"} aria-hidden="true">
      {url ? <img className="v2-still" src={url} alt="" draggable={false} /> : fallback}
    </span>
  );
}
