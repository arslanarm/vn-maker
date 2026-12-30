/** Pictures of moments, screens and styles: asks the player for one still at a
 * time and keeps the pictures by content key, so editing one line does not
 * redraw every card. The preview player is reloaded often; the pictures stay. */

import { stillForPlayer, stillVersion, type StageClient, type StillAnswer, type StillRequest } from "./stageProtocol";

const MAX_ENTRIES = 200;

type StillClient = Pick<StageClient, "still">;

export class StageStills {
  /** Picture URL by content key, least recently answered first. */
  private pictures = new Map<string, string>();
  /** Content key last seen for a card. */
  private keys = new Map<string, string>();
  /** Cards whose last request got no picture (refused or timed out). */
  private failed = new Set<string>();
  /** Requests not sent yet, by card; a newer one takes the older one's place. */
  private waiting = new Map<string, { request: StillRequest; done: Promise<void> }>();
  private queue: Promise<unknown> = Promise.resolve();
  private client: StillClient | null = null;
  private version = 0;
  private leadIn = 0;
  /** The player is about to be replaced: nothing is asked of it. */
  private held = false;
  /** A card was turned away meanwhile. */
  private missed = false;
  private listeners = new Set<() => void>();
  private round = 0;

  constructor(
    private makeUrl: (bytes: ArrayBuffer) => string = (bytes) =>
      URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" })),
    private dropUrl: (url: string) => void = (url) => URL.revokeObjectURL(url),
  ) {}

  /** `version`: the `moment_stills` version the player declares; `leadIn`:
   * its `still_lead_in` version. */
  attach(client: StillClient, version: number, leadIn = 0): void {
    this.client = client;
    this.version = version;
    this.leadIn = leadIn;
    this.refresh();
  }

  detach(): void {
    this.client = null;
    this.version = 0;
    this.leadIn = 0;
  }

  /** The player is on its way out: its answers would go with it, and its
   * successor would draw the same pictures again. Cards keep what they have
   * until `release`. */
  hold(): void {
    this.held = true;
  }

  /** The player on the stage stays (a new one came in, or none did): the cards
   * turned away meanwhile ask again. */
  release(): void {
    this.held = false;
    if (!this.missed) return;
    this.missed = false;
    this.refresh();
  }

  /** The player shows other content now: every visible card asks again. */
  refresh(): void {
    this.round += 1;
    this.notify();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Changes whenever cards should ask again. */
  getRound = (): number => this.round;

  /** The card's last picture, also while a newer one is on its way. */
  peek(card: string): string | null {
    const key = this.keys.get(card);
    return (key !== undefined && this.pictures.get(key)) || null;
  }

  /** The card's last request got no picture: its stand-in stops waiting. */
  hasFailed(card: string): boolean {
    return this.failed.has(card);
  }

  /** Bring the card's picture up to date. The player decides by content whether
   * anything has to be drawn or sent. */
  request(card: string, request: StillRequest): Promise<void> {
    const waiting = this.waiting.get(card);
    if (waiting) {
      waiting.request = request;
      return waiting.done;
    }
    const entry = { request, done: Promise.resolve() };
    entry.done = this.queue.then(() => {
      // From here on a new request may see newer content, so it must not join.
      this.waiting.delete(card);
      return this.fetch(card, entry.request);
    });
    this.waiting.set(card, entry);
    this.queue = entry.done.catch(() => undefined);
    return entry.done;
  }

  /** Forget everything: another project was opened. */
  clear(): void {
    for (const url of this.pictures.values()) this.dropUrl(url);
    this.pictures.clear();
    this.keys.clear();
    this.failed.clear();
    this.refresh();
  }

  private async fetch(card: string, request: StillRequest): Promise<void> {
    if (this.held) {
      this.missed = true;
      return;
    }
    const client = this.client;
    if (!client || this.version < stillVersion(request)) return;
    const known = this.keys.get(card);
    const have = known !== undefined && this.pictures.has(known) ? known : undefined;
    const answer = await client.still({ ...stillForPlayer(request, this.leadIn), have });
    // A player that was replaced meanwhile may have answered about old content;
    // the new one was asked by the same card again.
    if (client !== this.client) return;
    if (!answer || answer === "refused") {
      if (answer === "refused") this.keys.delete(card);
      this.failed.add(card);
      this.notify();
      return;
    }
    if (this.failed.delete(card)) this.notify();
    this.keep(card, answer);
  }

  private keep(card: string, answer: StillAnswer): void {
    const before = this.peek(card);
    const kept = this.pictures.get(answer.key);
    const url = kept ?? (answer.bytes && this.makeUrl(answer.bytes));
    if (!url) return;
    this.keys.set(card, answer.key);
    this.pictures.delete(answer.key);
    this.pictures.set(answer.key, url);
    for (const [key, old] of this.pictures) {
      if (this.pictures.size <= MAX_ENTRIES) break;
      this.pictures.delete(key);
      this.dropUrl(old);
    }
    if (url !== before) this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
