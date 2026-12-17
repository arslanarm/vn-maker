/** Editor-side cache + one-at-a-time queue for moment thumbnails (R2).
 * Content key covers scene, step and the serialised project/theme/screens;
 * bytes are capped like save thumbnails and evicted oldest-first. */

export const STAGE_STILL_SMALL_CAP = 32 * 1024;
export const STAGE_STILL_LARGE_CAP = 120 * 1024;
const MAX_ENTRIES = 120;

export interface StillRequest {
  scene: string;
  step: string;
  content: string;
  large?: boolean;
}

function fnv1a(text: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = (1n << 64n) - 1n;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

export function stillContentKey(req: Omit<StillRequest, "large">): string {
  return `still:${fnv1a(`${req.scene}\u0000${req.step}\u0000${req.content}`)}`;
}

export class StageStillCache {
  private entries = new Map<string, { bytes: Uint8Array; large: boolean }>();
  private queue: Promise<unknown> = Promise.resolve();

  get(req: Omit<StillRequest, "large">): Uint8Array | null {
    const key = stillContentKey(req);
    const hit = this.entries.get(key);
    if (!hit) return null;
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit.bytes;
  }

  /** Serialise renders; `render` returning null (too big/empty) caches nothing. */
  enqueue(
    req: StillRequest,
    render: (req: StillRequest) => Promise<Uint8Array | null>,
  ): Promise<Uint8Array | null> {
    const key = stillContentKey(req);
    const hit = this.entries.get(key);
    if (hit && hit.large === Boolean(req.large)) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return Promise.resolve(hit.bytes);
    }
    const run = this.queue.then(async () => {
      const bytes = await render(req);
      if (!bytes) return null;
      const cap = req.large ? STAGE_STILL_LARGE_CAP : STAGE_STILL_SMALL_CAP;
      if (bytes.length === 0 || bytes.length > cap) return null;
      this.entries.set(key, { bytes, large: Boolean(req.large) });
      while (this.entries.size > MAX_ENTRIES) {
        const oldest = this.entries.keys().next().value;
        if (oldest === undefined) break;
        this.entries.delete(oldest);
      }
      return bytes;
    });
    this.queue = run.catch(() => null);
    return run;
  }

  clear(): void {
    this.entries.clear();
  }
  get size(): number {
    return this.entries.size;
  }
}
