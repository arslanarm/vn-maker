/** The editor's still pictures, drawn by whichever preview player is open. */

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { parseStageCapabilities, StageClient, type StillRequest } from "./stageProtocol";
import { withSentTheme } from "./olderPlayer";
import { StageStills } from "./stageStills";
import { stillDelay } from "./stillRules";

/** Longer than for the stage: the first still waits for the player to start. */
const STILL_TIMEOUT_MS = 20_000;

export const stills = new StageStills();

interface Connection {
  owner: object;
  source: Window;
  url: string;
  client: StageClient;
}
let connection: Connection | null = null;
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("message", (event) => {
    if (connection && event.source === connection.source) connection.client.handle(event.data);
  });
  // A hidden window draws no frames, so its requests ran out of time.
  document.addEventListener("visibilitychange", () => {
    if (connection && document.visibilityState === "visible") stills.refresh();
  });
}

/** Take over from the preview `owner` shows at `url`; `data` is its capability
 * message. A player that cannot draw stills leaves the cards as they are. */
export function connectStills(owner: object, source: Window, url: string, data: unknown): void {
  const caps = parseStageCapabilities(data);
  const version = caps?.momentStills ?? 0;
  // A preview opened to play a transition draws no stills.
  if (version < 1 || !/[?&]still=1\b/.test(url)) return;
  if (connection?.source === source && connection.url === url) return;
  listen();
  connection?.client.dispose();
  const client = new StageClient((message) => source.postMessage(withSentTheme(message), "*"), STILL_TIMEOUT_MS);
  connection = { owner, source, url, client };
  stills.attach(client, version, caps?.stillLeadIn ?? 0);
}

export function disconnectStills(owner: object): void {
  if (connection?.owner !== owner) return;
  const { client } = connection;
  connection = null;
  stills.detach();
  client.dispose();
}

/** URL of the card's still, or null while there is none. Asks only while the
 * element is on screen, and again when `request` or the player's content
 * changes. Keep `request` stable between renders. `undefined`: not known yet
 * (the card keeps its last picture meanwhile); null: nothing to ask for. */
export function useStill(
  card: string,
  request: StillRequest | null | undefined,
  element: RefObject<Element>,
): string | null {
  const seen = useOnScreen(element);
  const round = useSyncExternalStore(stills.subscribe, stills.getRound);
  const url = useSyncExternalStore(stills.subscribe, () => stills.peek(card));
  useEffect(() => {
    if (!request || !seen) return;
    const timer = window.setTimeout(
      () => void stills.request(card, request),
      stillDelay(stills.peek(card) !== null),
    );
    return () => window.clearTimeout(timer);
  }, [card, request, round, seen]);
  return request === null ? null : url;
}

/** The card's last request got no picture. */
export function useStillFailed(card: string): boolean {
  return useSyncExternalStore(stills.subscribe, () => stills.hasFailed(card));
}

function useOnScreen(element: RefObject<Element>): boolean {
  const [seen, setSeen] = useState(false);
  const latest = useRef(element);
  latest.current = element;
  useEffect(() => {
    const target = latest.current.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => setSeen(entries[entries.length - 1].isIntersecting),
      { rootMargin: "0px 200px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  return seen;
}
