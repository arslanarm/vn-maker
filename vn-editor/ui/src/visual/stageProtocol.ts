/** Editor side of the Editor v2 stage protocol (see `vn-player/src/stage.rs`).
 * Everything here talks to a preview player opened with `visual_edit=1`. */

import { parseVisualResult } from "./protocol";
import type { SceneChangeScrub } from "./sceneScrub";
import type { StageTextMetrics } from "./stageText";
import type { VisualResultPayload } from "./types";

export interface StageCapabilities {
  visualQuery: number;
  textOverlay: number;
  livePatch: number;
  storyElements: number;
  momentStills: number;
  /** Answers measured on their buttons (`op: "choice_text"`). */
  choiceText: number;
  /** Caption lines measured on the scene (`op: "text"` + `game.dialogue.caption`). */
  captionText: number;
  /** A step's effect part-way (`vn-preview-scrub`, `effect_scrub_version`). */
  effectScrub: number;
  /** A scene change part-way (`vn-preview-scrub` with `to_scene`,
   * `scene_transition_scrub_version`). */
  sceneScrub: number;
  /** A still opens on the stage the scenes leading in left (`lead_in`,
   * `still_lead_in_version`). */
  stillLeadIn: number;
  /** A `show` step may keep the character's layer (`keep_layer`,
   * `sprite_layer_version`). */
  spriteLayer: number;
}

export function parseStageCapabilities(data: unknown): StageCapabilities | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  if (record.type !== "vn-preview-capabilities") return null;
  const version = (key: string) => {
    const value = record[key];
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  };
  return {
    visualQuery: version("visual_query"),
    textOverlay: version("text_overlay"),
    livePatch: version("live_patch"),
    storyElements: version("story_elements"),
    momentStills: version("moment_stills"),
    choiceText: version("choice_text"),
    captionText: version("caption_text"),
    effectScrub: version("effect_scrub"),
    sceneScrub: version("scene_transition_scrub"),
    stillLeadIn: version("still_lead_in"),
    spriteLayer: version("sprite_layer"),
  };
}

/** `live`: edit on the running player. `still`: an old player template (or no
 * answer at all) shows a still picture and only the panel edits. */
export function stageMode(caps: StageCapabilities | null): "live" | "still" {
  const live =
    caps !== null &&
    caps.visualQuery >= 1 &&
    caps.textOverlay >= 1 &&
    caps.livePatch >= 1 &&
    caps.storyElements >= 1;
  return live ? "live" : "still";
}

/** Only `theme`, characters, inserts and the camera can be patched live. Values
 * are checked by the player against the project format's ranges. */
export interface StagePatch {
  theme?: Record<string, unknown>;
  sprites?: Record<string, { x?: number; y?: number; scale?: number }>;
  inserts?: Record<string, { x?: number; y?: number }>;
  camera?: { zoom?: number; x?: number; y?: number };
}

export type PatchAck =
  | { ok: true; revision: number; frameMs: number }
  | { ok: false; error: string };

/** What a still shows: a story step, the choice a scene ends with, or a whole
 * screen (`state` is for the game). With `theme` the player draws it in that look, not the running one. */
export type StillRequest = (
  | { scene: string; step: string }
  | { scene: string; exit: true }
  | { screen: string; state?: string }
) & { theme?: unknown; large?: boolean; lead_in?: string[] };

/** What is sent for `request`: a player without `still_lead_in` gets no
 * `lead_in` and draws the still on a clean stage, as before. */
export function stillForPlayer<T extends StillRequest>(request: T, leadInVersion: number): T {
  if (request.lead_in === undefined) return request;
  if (leadInVersion >= 1 && request.lead_in.length > 0) return request;
  const { lead_in: _dropped, ...rest } = request;
  return rest as T;
}

/** `moment_stills` version the player must declare to draw this request. */
export function stillVersion(request: StillRequest): number {
  return !("step" in request) || request.theme !== undefined ? 2 : 1;
}

export interface StillAnswer {
  key: string;
  /** JPEG bytes, or null when the editor already holds `key`. */
  bytes: ArrayBuffer | null;
}

/** The stage shows a step's effect `timeMs` in; `durationMs` is its length
 * as the player resolved it (theme defaults included), 0 when the step has
 * nothing that moves. */
export type ScrubAnswer = { ok: true; timeMs: number; durationMs: number } | { ok: false; error: string };

export interface FontAnswer {
  hash: string;
  /** Null when the editor already holds `hash`. */
  bytes: ArrayBuffer | null;
}

const ANSWERS = new Set([
  "vn-preview-visual-result",
  "vn-preview-live-result",
  "vn-preview-moment-still-result",
  "vn-preview-font-result",
  "vn-preview-scrub-result",
]);

type Answer = Record<string, unknown>;

/** Last `seq` sent by any client. Clients share one player window (the stage
 * and the stills): each answer goes to all of them, so their numbers must
 * never meet, or one takes the other's answer (#mvp9fef8). The select/hover
 * overlay numbers its own queries from 1 on the same window. */
let lastSeq = 1_000_000;

/** Sends requests to one preview player and matches its answers by `seq`. A
 * request that gets no answer in time resolves to null instead of hanging. */
export class StageClient {
  private pending = new Map<number, { resolve: (answer: Answer | null) => void; timer: number }>();
  private patchInFlight = false;
  private nextPatch: { patch: StagePatch; done: Array<(ack: PatchAck | null) => void> } | null = null;
  private scrubInFlight = false;
  private nextScrub: { message: object; done: Array<(answer: ScrubAnswer | null) => void> } | null = null;

  constructor(
    private post: (message: object) => void,
    private timeoutMs = 5000,
  ) {}

  /** Feed every message of the preview window in here. */
  handle(data: unknown): void {
    if (!data || typeof data !== "object") return;
    const answer = data as Answer;
    if (typeof answer.type !== "string" || !ANSWERS.has(answer.type)) return;
    const entry = this.pending.get(answer.seq as number);
    if (!entry) return;
    this.pending.delete(answer.seq as number);
    window.clearTimeout(entry.timer);
    entry.resolve(answer);
  }

  private request(message: object): Promise<Answer | null> {
    lastSeq += 1;
    const seq = lastSeq;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(seq);
        resolve(null);
      }, this.timeoutMs);
      this.pending.set(seq, { resolve, timer });
      this.post({ ...message, seq });
    });
  }

  /** Apply a patch. While one is being drawn only the newest waiting patch is
   * kept, so a fast pointer never builds up a queue. Every caller gets the ack
   * of the patch that replaced its own. */
  patch(patch: StagePatch): Promise<PatchAck | null> {
    return new Promise((resolve) => {
      this.nextPatch = { patch, done: [...(this.nextPatch?.done ?? []), resolve] };
      void this.pumpPatches();
    });
  }

  private async pumpPatches(): Promise<void> {
    if (this.patchInFlight) return;
    this.patchInFlight = true;
    while (this.nextPatch) {
      const { patch, done } = this.nextPatch;
      this.nextPatch = null;
      const ack = parseAck(await this.request({ type: "vn-preview-live-patch", patch }));
      for (const resolve of done) resolve(ack);
    }
    this.patchInFlight = false;
  }

  /** Show `step`'s effect `timeMs` in. Like patches, only the newest waiting
   * scrub is sent, so dragging the bar never builds up a queue. */
  scrub(scene: string, step: string, timeMs: number, leadIn: string[] = []): Promise<ScrubAnswer | null> {
    // `lead_in`: the scenes leading in, as the still gets them (#f7na4bzp).
    const message = { type: "vn-preview-scrub", scene, step, t_ms: timeMs, ...(leadIn.length ? { lead_in: leadIn } : {}) };
    return new Promise((resolve) => {
      this.nextScrub = { message, done: [...(this.nextScrub?.done ?? []), resolve] };
      void this.pumpScrubs();
    });
  }

  /** Show a scene change `timeMs` in: `from`'s moment going, `to`'s coming
   * (see `sceneChangeScrub`), by the ways in
   * `leadIn` (`sceneChangeLeadIn`). Shares the newest-only queue with `scrub`. */
  scrubScene(change: SceneChangeScrub, timeMs: number, leadIn: string[] = []): Promise<ScrubAnswer | null> {
    const message = {
      type: "vn-preview-scrub",
      ...(change.from ? { from_scene: change.from.scene, from_step: change.from.step } : {}),
      to_scene: change.to.scene,
      to_step: change.to.step,
      ...(change.option != null ? { option: change.option } : {}),
      ...(leadIn.length ? { lead_in: leadIn } : {}),
      t_ms: timeMs,
    };
    return new Promise((resolve) => {
      this.nextScrub = { message, done: [...(this.nextScrub?.done ?? []), resolve] };
      void this.pumpScrubs();
    });
  }

  private async pumpScrubs(): Promise<void> {
    if (this.scrubInFlight) return;
    this.scrubInFlight = true;
    while (this.nextScrub) {
      const { message, done } = this.nextScrub;
      this.nextScrub = null;
      const answer = parseScrub(await this.request(message));
      for (const resolve of done) resolve(answer);
    }
    this.scrubInFlight = false;
  }

  /** Everything on the stage now, the lowest first. */
  async elements(): Promise<VisualResultPayload | null> {
    return parseVisualResult(await this.request({ type: "vn-preview-visual", op: "elements" }));
  }

  /** Measure the line on screen; null when there is no text box to type in. */
  async text(hideText: boolean): Promise<StageTextMetrics | null> {
    const answer = await this.request({ type: "vn-preview-visual", op: "text", hide_text: hideText });
    const text = answer?.text as StageTextMetrics | undefined;
    return text?.rect && text.font ? text : null;
  }

  /** Answer `index` of the choice on screen, measured like a line (`text`).
   * `hide` asks the player to draw that button without its words, or to draw
   * them again. Null when there is no such answer, and from players before
   * this request (old templates): then the editor types in its own box. */
  /** Answer `index` as its button shows it. `hide` hides or shows its words
   * (the field types over them); left out, it changes nothing. */
  async choiceText(index: number, hide?: boolean): Promise<StageTextMetrics | null> {
    const answer = await this.request({ type: "vn-preview-visual", op: "choice_text", choice: index, ...(hide === undefined ? {} : { hide }) });
    const text = answer?.text as StageTextMetrics | undefined;
    return text?.rect && text.font && text.align === "center" ? text : null;
  }

  /** A `font_file`'s bytes; `have` is the content hash the editor already holds
   * (see `StageFonts`). Null when the player refuses: not a font, too large. */
  async font(file: string, have?: string): Promise<FontAnswer | null> {
    const answer = await this.request({ type: "vn-preview-font", file, have });
    if (typeof answer?.hash !== "string") return null;
    if (answer.bytes instanceof ArrayBuffer) return { hash: answer.hash, bytes: answer.bytes };
    return answer.unchanged === true ? { hash: answer.hash, bytes: null } : null;
  }

  /** Null: no answer (the player is closing). `"refused"`: it cannot draw this. */
  async still(request: StillRequest & { have?: string }): Promise<StillAnswer | "refused" | null> {
    const answer = await this.request({ type: "vn-preview-moment-still", ...request });
    if (typeof answer?.error === "string") return "refused";
    if (typeof answer?.key !== "string") return null;
    if (answer.bytes instanceof ArrayBuffer) return { key: answer.key, bytes: answer.bytes };
    return answer.unchanged === true ? { key: answer.key, bytes: null } : null;
  }

  /** Resolve everything still waiting (the preview was reloaded or closed). */
  dispose(): void {
    for (const { resolve, timer } of this.pending.values()) {
      window.clearTimeout(timer);
      resolve(null);
    }
    this.pending.clear();
  }
}

function parseAck(answer: Answer | null): PatchAck | null {
  if (!answer) return null;
  if (typeof answer.error === "string") return { ok: false, error: answer.error };
  if (typeof answer.revision !== "number" || typeof answer.frame_ms !== "number") return null;
  return { ok: true, revision: answer.revision, frameMs: answer.frame_ms };
}

/** Resolves when the player in `frame` has drawn its first picture, so it can be
 * shown without a black flash. Older players cannot tell: for them at once. */
export async function firstPicture(frame: Window, timeoutMs = 10_000): Promise<void> {
  const client = new StageClient((message) => frame.postMessage(message, "*"), timeoutMs);
  let listen: (event: MessageEvent) => void = () => undefined;
  const older = new Promise<void>((resolve) => {
    listen = (event) => {
      if (event.source !== frame) return;
      client.handle(event.data);
      const caps = parseStageCapabilities(event.data);
      if (caps && caps.visualQuery < 1) resolve();
    };
  });
  window.addEventListener("message", listen);
  frame.postMessage({ type: "preview_capabilities_request" }, "*");
  await Promise.race([client.elements(), older]);
  window.removeEventListener("message", listen);
  client.dispose();
}

/** How long to wait for the player to show an answer that was just written. */
const SHOWN_WAIT_MS = 3000;

/** Asks the player for answer `index` until it shows `source` on its button.
 * Null when it never does: an old player without `choice_text`, or no such
 * button. */
export async function measureAnswer(
  client: Pick<StageClient, "choiceText">,
  index: number,
  source: string,
  hide: boolean | undefined,
  wait = SHOWN_WAIT_MS,
): Promise<StageTextMetrics | null> {
  const until = Date.now() + wait;
  for (;;) {
    const metrics = await client.choiceText(index, hide);
    if (metrics && metrics.source === source) return metrics;
    if (Date.now() > until) return null;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
}

export function parseScrub(answer: Answer | null): ScrubAnswer | null {
  if (!answer) return null;
  if (typeof answer.error === "string") return { ok: false, error: answer.error };
  const timeMs = Number(answer.t_ms);
  const durationMs = Number(answer.duration_ms);
  if (!Number.isFinite(timeMs) || !Number.isFinite(durationMs)) return null;
  return { ok: true, timeMs, durationMs };
}
