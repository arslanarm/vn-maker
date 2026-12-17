/** Moment thumbnails: asks the player for one still at a time and keeps the
 * pictures by content key, so editing one line does not redraw every moment. */

import type { StageClient, StillAnswer } from "./stageProtocol";

const MAX_ENTRIES = 200;

export interface Moment {
  scene: string;
  step: string;
  large?: boolean;
}

export class StageStills {
  private pictures = new Map<string, ArrayBuffer>();
  /** Content key last seen for a moment. */
  private keys = new Map<string, string>();
  private waiting = new Map<string, Promise<ArrayBuffer | null>>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private client: Pick<StageClient, "still">) {}

  /** The moment's current picture, or null when the player cannot draw it. The
   * player decides by content whether anything has to be drawn or sent. */
  get(moment: Moment): Promise<ArrayBuffer | null> {
    const id = JSON.stringify([moment.scene, moment.step, Boolean(moment.large)]);
    const waiting = this.waiting.get(id);
    if (waiting) return waiting;
    const run = this.queue.then(() => {
      // From here on a new request may see newer content, so it must not join.
      this.waiting.delete(id);
      return this.fetch(id, moment);
    });
    this.waiting.set(id, run);
    this.queue = run.catch(() => null);
    return run;
  }

  private async fetch(id: string, moment: Moment): Promise<ArrayBuffer | null> {
    const known = this.keys.get(id);
    const have = known !== undefined && this.pictures.has(known) ? known : undefined;
    const answer: StillAnswer | null = await this.client.still({ ...moment, have });
    if (!answer) return null;
    const bytes = answer.bytes ?? this.pictures.get(answer.key) ?? null;
    if (!bytes) return null;
    this.keys.set(id, answer.key);
    this.pictures.delete(answer.key);
    this.pictures.set(answer.key, bytes);
    for (const oldest of this.pictures.keys()) {
      if (this.pictures.size <= MAX_ENTRIES) break;
      this.pictures.delete(oldest);
    }
    return bytes;
  }
}
