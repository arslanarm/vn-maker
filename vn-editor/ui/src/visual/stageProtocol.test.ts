// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StageTextMetrics } from "./stageText";
import { firstPicture, measureAnswer, parseStageCapabilities, stageMode, StageClient, stillForPlayer, stillVersion } from "./stageProtocol";

type Sent = Record<string, unknown> & { seq: number };

function setup(timeoutMs?: number) {
  const sent: Sent[] = [];
  const client = new StageClient((message) => sent.push(message as Sent), timeoutMs);
  return { sent, client };
}
const ack = (seq: number, rest: object) => ({ type: "vn-preview-live-result", seq, revision: 4, ...rest });
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.useRealTimers());

describe("stage capabilities", () => {
  const r2 = {
    type: "vn-preview-capabilities", visual_query: 1, text_overlay: 1, live_patch: 1, story_elements: 1, moment_stills: 1,
  };
  it("edits live only with every R2 flag, else falls back to a still and the panel", () => {
    expect(stageMode(parseStageCapabilities(r2))).toBe("live");
    // A template from before R2, one without visual_edit, and no answer at all.
    expect(stageMode(parseStageCapabilities({ type: r2.type, swap_project: true, visual_query: 1 }))).toBe("still");
    expect(stageMode(parseStageCapabilities({ type: r2.type, swap_project: true }))).toBe("still");
    expect(stageMode(null)).toBe("still");
    // Answers measured on their buttons: only a player that says so.
    expect(parseStageCapabilities(r2)?.choiceText).toBe(0);
    expect(parseStageCapabilities({ ...r2, choice_text: 1 })?.choiceText).toBe(1);
    expect(parseStageCapabilities(r2)?.captionText).toBe(0);
    expect(parseStageCapabilities({ ...r2, caption_text: 1 })?.captionText).toBe(1);
    // The scrub bar: only a player with effect_scrub_version 1.
    expect(parseStageCapabilities(r2)?.effectScrub).toBe(0);
    expect(parseStageCapabilities({ ...r2, effect_scrub: 1 })?.effectScrub).toBe(1);
    // Scene changes on the bar: only a player with scene_transition_scrub_version 1.
    expect(parseStageCapabilities({ ...r2, effect_scrub: 1 })?.sceneScrub).toBe(0);
    expect(parseStageCapabilities({ ...r2, effect_scrub: 1, scene_transition_scrub: 1 })?.sceneScrub).toBe(1);
    // Stills that carry over the scene leading in: only a player with still_lead_in_version 1.
    expect(parseStageCapabilities(r2)?.stillLeadIn).toBe(0);
    expect(parseStageCapabilities({ ...r2, still_lead_in: 1 })?.stillLeadIn).toBe(1);
    for (const flag of ["visual_query", "text_overlay", "live_patch", "story_elements"]) {
      expect(stageMode(parseStageCapabilities({ ...r2, [flag]: undefined })), flag).toBe("still");
    }
  });
  it("ignores other messages", () => {
    expect(parseStageCapabilities({ type: "vn-preview-ready" })).toBeNull();
    expect(parseStageCapabilities("text")).toBeNull();
  });
});

describe("stillForPlayer", () => {
  it("keeps lead_in for a player with still_lead_in and drops it for an older one", () => {
    const carried = { scene: "b", step: "b1", lead_in: ["a"] };
    expect(stillForPlayer(carried, 1)).toEqual(carried);
    expect(stillForPlayer(carried, 0)).toEqual({ scene: "b", step: "b1" });
    expect(stillForPlayer({ scene: "a", exit: true as const, lead_in: [] }, 1)).toEqual({ scene: "a", exit: true });
    const plain = { scene: "a", step: "a1" };
    expect(stillForPlayer(plain, 1)).toBe(plain);
    // The gate is its own: lead_in never raises the moment_stills version asked for.
    expect(stillVersion(carried)).toBe(1);
  });
});

describe("stage client", () => {
  it("keeps one patch in flight and only the newest waiting one", async () => {
    const { sent, client } = setup();
    const acks = [0.1, 0.2, 0.3].map((x) => client.patch({ sprites: { anna: { x } } }));
    expect(sent.map((m) => m.patch)).toEqual([{ sprites: { anna: { x: 0.1 } } }]);
    client.handle(ack(sent[0].seq, { frame_ms: 2 }));
    await settled();
    expect(sent.map((m) => m.patch)).toEqual([{ sprites: { anna: { x: 0.1 } } }, { sprites: { anna: { x: 0.3 } } }]);
    client.handle(ack(sent[1].seq, { revision: 5, frame_ms: 3 }));
    expect(await Promise.all(acks)).toEqual([
      { ok: true, revision: 4, frameMs: 2 },
      { ok: true, revision: 5, frameMs: 3 },
      { ok: true, revision: 5, frameMs: 3 },
    ]);
  });

  it("scrubs with one request in flight and only the newest waiting one", async () => {
    const { sent, client } = setup();
    const answers = [100, 200, 300].map((t) => client.scrub("s", "enter", t));
    expect(sent.map((m) => [m.type, m.scene, m.step, m.t_ms])).toEqual([["vn-preview-scrub", "s", "enter", 100]]);
    client.handle({ type: "vn-preview-scrub-result", seq: sent[0].seq, t_ms: 100, duration_ms: 400 });
    await settled();
    expect(sent.map((m) => m.t_ms)).toEqual([100, 300]);
    client.handle({ type: "vn-preview-scrub-result", seq: sent[1].seq, error: "step `enter` has no effect to show part-way" });
    expect(await Promise.all(answers)).toEqual([
      { ok: true, timeMs: 100, durationMs: 400 },
      { ok: false, error: "step `enter` has no effect to show part-way" },
      { ok: false, error: "step `enter` has no effect to show part-way" },
    ]);
  });

  it("reports a refused patch and goes on", async () => {
    const { sent, client } = setup();
    const bad = client.patch({ camera: { zoom: 99 } });
    client.handle(ack(sent[0].seq, { error: "camera `zoom` = 99 is outside 1..=8" }));
    expect(await bad).toEqual({ ok: false, error: "camera `zoom` = 99 is outside 1..=8" });
    void client.patch({ camera: { zoom: 2 } });
    expect(sent).toHaveLength(2);
  });

  it("does not hang on a silent player", async () => {
    vi.useFakeTimers();
    const { client } = setup(100);
    const answers = Promise.all([client.patch({ camera: { zoom: 2 } }), client.text(true), client.font("f")]);
    await vi.advanceTimersByTimeAsync(101);
    expect(await answers).toEqual([null, null, null]);
  });

  it("has no text field without a line in the box", async () => {
    const { sent, client } = setup();
    const text = client.text(true);
    expect(sent[0]).toMatchObject({ type: "vn-preview-visual", op: "text", hide_text: true });
    client.handle({ type: "vn-preview-visual-result", seq: sent[0].seq, op: "text", text: { rect: null, hidden: true } });
    expect(await text).toBeNull();
  });

  it("asks for an answer's words on its button, and only takes a centred one", async () => {
    const { sent, client } = setup();
    const ask = (text: object | null) => {
      const result = client.choiceText(2, true);
      const request = sent[sent.length - 1];
      expect(request).toMatchObject({ type: "vn-preview-visual", op: "choice_text", choice: 2, hide: true });
      client.handle({ type: "vn-preview-visual-result", seq: request.seq, op: "choice_text", text });
      return result;
    };
    const answer = { rect: { x: 0, y: 0, w: 1, h: 1 }, font: { size: 20 }, align: "center", source: "Go" };
    expect(await ask(answer)).toEqual(answer);
    expect(await ask({ ...answer, align: undefined })).toBeNull();
    expect(await ask({ rect: null, hidden: true })).toBeNull();
    // Measuring only: the question leaves `hide` out, so an answer being typed stays hidden.
    void client.choiceText(1);
    expect(sent[sent.length - 1]).not.toHaveProperty("hide");
  });

  it("waits for the player to show the answer just written, and gives up on an old one", async () => {
    vi.useFakeTimers();
    const shown = (source: string) => ({ source, align: "center" }) as unknown as StageTextMetrics;
    const later = ["Go", "Go", "Go on"];
    const client = { choiceText: vi.fn(async () => shown(later.shift() ?? "Go on")) };
    const found = measureAnswer(client, 1, "Go on", true);
    await vi.advanceTimersByTimeAsync(500);
    expect((await found)?.source).toBe("Go on");
    expect(client.choiceText).toHaveBeenCalledTimes(3);
    expect(client.choiceText).toHaveBeenCalledWith(1, true);
    const old = { choiceText: vi.fn(async () => null) };
    const none = measureAnswer(old, 0, "Go", false, 1000);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await none).toBeNull();
  });

  it("returns font bytes and stills, and tells a refusal from no answer", async () => {
    const { sent, client } = setup();
    const bytes = new ArrayBuffer(3);
    const font = (answer: object) => {
      const result = client.font("assets/f.ttf", "h");
      const request = sent[sent.length - 1];
      expect(request).toMatchObject({ type: "vn-preview-font", file: "assets/f.ttf", have: "h" });
      client.handle({ type: "vn-preview-font-result", seq: request.seq, file: "assets/f.ttf", ...answer });
      return result;
    };
    expect(await font({ hash: "n", bytes })).toEqual({ hash: "n", bytes });
    expect(await font({ hash: "h", unchanged: true })).toEqual({ hash: "h", bytes: null });
    expect(await font({ hash: "n", error: "too large" })).toBeNull();
    const still = (answer: object) => {
      const result = client.still({ scene: "s", step: "l1", have: "k" });
      client.handle({ type: "vn-preview-moment-still-result", seq: sent[sent.length - 1].seq, ...answer });
      return result;
    };
    expect(await still({ key: "n", bytes })).toEqual({ key: "n", bytes });
    expect(await still({ key: "k", unchanged: true })).toEqual({ key: "k", bytes: null });
    expect(await still({ error: "unknown scene" })).toBe("refused");
  });

  it("never takes another client's answer on the same player window", async () => {
    // The stage and the stills each have a client on one player; every answer
    // of that window is fed to both.
    const stage = setup();
    const stills = setup();
    const elements = stage.client.elements();
    const still = stills.client.still({ scene: "s", step: "l1" });
    expect(stage.sent[0].seq).not.toBe(stills.sent[0].seq);
    const stillAnswer = { type: "vn-preview-moment-still-result", seq: stills.sent[0].seq, key: "k", bytes: new ArrayBuffer(1) };
    const elementsAnswer = {
      type: "vn-preview-visual-result", seq: stage.sent[0].seq, op: "elements", screen: "game", state: "choice", revision: 1,
      elements: [], layout: { viewport: { w: 1280, h: 720 }, area: { x: 0, y: 0, w: 1, h: 1 }, scaling: "fit", scale_x: 1, scale_y: 1, font_scale: 1 },
    };
    for (const answer of [stillAnswer, elementsAnswer]) {
      stage.client.handle(answer);
      stills.client.handle(answer);
    }
    expect(await still).toMatchObject({ key: "k" });
    expect((await elements)?.state).toBe("choice");
  });

  it("answers everything when the preview goes away", async () => {
    const { client } = setup();
    const text = client.text(false);
    client.dispose();
    expect(await text).toBeNull();
  });

  it("needs version 2 of the player's stills for screens and for a theme of their own", () => {
    expect(stillVersion({ scene: "s", step: "a" })).toBe(1);
    expect(stillVersion({ screen: "title" })).toBe(2);
    expect(stillVersion({ scene: "s", exit: true })).toBe(2);
    expect(stillVersion({ scene: "s", step: "a", theme: null })).toBe(2);
  });
});

describe("firstPicture", () => {
  function frame() {
    const sent: Array<Record<string, unknown>> = [];
    const source = { postMessage: (message: Record<string, unknown>) => sent.push(message) } as unknown as Window;
    const answer = (data: object) => window.dispatchEvent(new MessageEvent("message", { data, source: source as never }));
    let shown = false;
    void firstPicture(source, 1000).then(() => { shown = true; });
    return { sent, answer, shown: () => settled().then(() => shown) };
  }
  it("waits until the player answers from a drawn frame", async () => {
    const { sent, answer, shown } = frame();
    answer({ type: "vn-preview-capabilities", visual_query: 1 });
    expect(await shown()).toBe(false);
    const seq = sent.find((message) => message.op === "elements")!.seq;
    answer({ type: "vn-preview-visual-result", seq, screen: "game", elements: [] });
    expect(await shown()).toBe(true);
  });
  it("does not wait for an older player", async () => {
    const { answer, shown } = frame();
    answer({ type: "vn-preview-capabilities", swap_project: true });
    expect(await shown()).toBe(true);
  });
});
