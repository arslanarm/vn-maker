import { describe, expect, it } from "vitest";
import type { StillRequest } from "./stageProtocol";
import { StageStills } from "./stageStills";

/** A player whose picture is the content of the step or screen asked for. */
function fakePlayer(content: Record<string, string>) {
  const log: string[] = [];
  let active = 0;
  let maxActive = 0;
  const still = async (request: StillRequest & { have?: string }) => {
    const name = "screen" in request ? request.screen : "step" in request ? request.step : "exit";
    active += 1;
    maxActive = Math.max(maxActive, active);
    await Promise.resolve();
    active -= 1;
    const key = content[name] && content[name] + (request.theme ? `/${JSON.stringify(request.theme)}` : "");
    if (!key) return "refused" as const;
    log.push(request.have === key ? `${name} unchanged` : `${name} sent`);
    return { key, bytes: request.have === key ? null : (new TextEncoder().encode(key).buffer as ArrayBuffer) };
  };
  return { log, still, max: () => maxActive };
}

/** The "URL" of a picture is its content, so tests can read it back. */
function setup() {
  const dropped: string[] = [];
  const stills = new StageStills((bytes) => new TextDecoder().decode(bytes), (url) => dropped.push(url));
  return { stills, dropped };
}
const step = (name: string): StillRequest => ({ scene: "s", step: name });

describe("stills", () => {
  it("asks for one at a time and joins equal waiting cards", async () => {
    const player = fakePlayer({ a: "A", b: "B" });
    const { stills } = setup();
    stills.attach(player, 2);
    await Promise.all([stills.request("a", step("a")), stills.request("b", step("b")), stills.request("b", step("b"))]);
    expect([stills.peek("a"), stills.peek("b")]).toEqual(["A", "B"]);
    expect(player.max()).toBe(1);
    expect(player.log).toEqual(["a sent", "b sent"]);
  });

  it("sends the newest look of a card that is still waiting", async () => {
    const player = fakePlayer({ a: "A", title: "T" });
    const { stills } = setup();
    stills.attach(player, 2);
    void stills.request("a", step("a"));
    void stills.request("t", { screen: "title", theme: 1 });
    await stills.request("t", { screen: "title", theme: 2 });
    expect(stills.peek("t")).toBe("T/2");
    expect(player.log).toEqual(["a sent", "title sent"]);
  });

  it("gets only changed content again, also from a reloaded player", async () => {
    const content: Record<string, string> = { a: "A", b: "B" };
    const first = fakePlayer(content);
    const { stills } = setup();
    stills.attach(first, 2);
    await stills.request("a", step("a"));
    await stills.request("b", step("b"));
    content.b = "B2";
    const second = fakePlayer(content);
    const round = stills.getRound();
    stills.attach(second, 2);
    expect(stills.getRound()).toBeGreaterThan(round);
    expect(stills.peek("a")).toBe("A");
    await stills.request("a", step("a"));
    await stills.request("b", step("b"));
    expect([stills.peek("a"), stills.peek("b")]).toEqual(["A", "B2"]);
    expect(second.log).toEqual(["a unchanged", "b sent"]);
  });

  it("drops the picture of a card the player refuses and goes on", async () => {
    const content: Record<string, string> = { a: "A", b: "B" };
    const { stills } = setup();
    stills.attach(fakePlayer(content), 2);
    await stills.request("a", step("a"));
    delete content.a;
    await Promise.all([stills.request("a", step("a")), stills.request("b", step("b"))]);
    expect([stills.peek("a"), stills.peek("b")]).toEqual([null, "B"]);
  });

  it("asks an older player only for what it can draw", async () => {
    const player = fakePlayer({ a: "A", title: "T" });
    const { stills } = setup();
    stills.attach(player, 1);
    await stills.request("t", { screen: "title" });
    await stills.request("styled", { ...step("a"), theme: {} });
    await stills.request("a", step("a"));
    expect(player.log).toEqual(["a sent"]);
  });

  it("sends the scenes leading in only to a player with still_lead_in", async () => {
    const sent: (string[] | undefined)[] = [];
    const player = { still: async (request: StillRequest & { have?: string }) => (sent.push(request.lead_in), { key: String(sent.length), bytes: new ArrayBuffer(1) }) };
    const { stills } = setup();
    const carried: StillRequest = { scene: "b", step: "b1", lead_in: ["a"] };
    // A template from before still_lead_in: no lead_in, a clean stage as before.
    stills.attach(player, 2);
    await stills.request("b1", carried);
    stills.attach(player, 2, 1);
    await stills.request("b1", carried);
    // The start scene, or one nothing leads into: nothing to send.
    await stills.request("a1", { scene: "a", step: "a1", lead_in: [] });
    expect(sent).toEqual([undefined, ["a"], undefined]);
  });

  it("keeps the picture while no player is open, and forgets it on clear", async () => {
    const { stills, dropped } = setup();
    stills.attach(fakePlayer({ a: "A" }), 2);
    await stills.request("a", step("a"));
    stills.detach();
    await stills.request("a", step("a"));
    expect(stills.peek("a")).toBe("A");
    stills.clear();
    expect(stills.peek("a")).toBeNull();
    expect(dropped).toEqual(["A"]);
  });

  it("does not ask a player about to be replaced, only the one after it", async () => {
    const old = fakePlayer({ a: "A", b: "B" });
    const { stills } = setup();
    stills.attach(old, 2);
    await stills.request("a", step("a"));
    stills.hold();
    await Promise.all([stills.request("a", step("a")), stills.request("b", step("b"))]);
    expect(old.log).toEqual(["a sent"]);
    expect(stills.peek("a")).toBe("A");
    const next = fakePlayer({ a: "A2", b: "B2" });
    stills.release();
    stills.attach(next, 2);
    await Promise.all([stills.request("a", step("a")), stills.request("b", step("b"))]);
    expect([stills.peek("a"), stills.peek("b")]).toEqual(["A2", "B2"]);
    expect([old.log, next.log]).toEqual([["a sent"], ["a sent", "b sent"]]);
  });

  it("goes on waiting when the player that came in is out of date itself", async () => {
    const { stills } = setup();
    stills.hold();
    const between = fakePlayer({ a: "A" });
    stills.attach(between, 2);
    await stills.request("a", step("a"));
    expect(between.log).toEqual([]);
  });

  it("lets the cards ask again when the player stays, and only if one was turned away", async () => {
    const player = fakePlayer({ a: "A" });
    const { stills } = setup();
    stills.attach(player, 2);
    const round = stills.getRound();
    stills.hold();
    stills.release();
    expect(stills.getRound()).toBe(round);
    stills.hold();
    await stills.request("a", step("a"));
    stills.release();
    expect(stills.getRound()).toBeGreaterThan(round);
    await stills.request("a", step("a"));
    expect(player.log).toEqual(["a sent"]);
  });

  it("ignores a late answer of a replaced player", async () => {
    const { stills } = setup();
    let answer!: (value: { key: string; bytes: ArrayBuffer }) => void;
    stills.attach({ still: () => new Promise((resolve) => { answer = resolve; }) }, 2);
    const old = stills.request("a", step("a"));
    await Promise.resolve();
    stills.attach(fakePlayer({ a: "NEW" }), 2);
    answer({ key: "OLD", bytes: new TextEncoder().encode("OLD").buffer as ArrayBuffer });
    await old;
    expect(stills.peek("a")).toBeNull();
    await stills.request("a", step("a"));
    expect(stills.peek("a")).toBe("NEW");
  });
});
