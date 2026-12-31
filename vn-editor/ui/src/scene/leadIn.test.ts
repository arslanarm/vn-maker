import { describe, expect, it } from "vitest";
import type { Exit } from "../gen/Exit";
import { carriedOver, inboundScenes, inboundWays, leadInChain, leadInChains, leadInScene, playerLeadIn, sceneInChain } from "./leadIn";
import type { Step } from "../gen/Step";
import { sceneChangeScrub } from "../visual/sceneScrub";

const goto = (scene: string): Exit => ({ type: "goto", scene }) as Exit;
const end: Exit = { type: "end" } as Exit;
const choice = (...targets: string[]): Exit =>
  ({ type: "choice", options: targets.map((target) => ({ text: target, target })) }) as Exit;

function project(start: string, exits: Record<string, Exit>) {
  const scenes = Object.fromEntries(
    Object.entries(exits).map(([id, exit]) => [id, { id, title: id, steps: [], exit, graph_pos: { x: 0, y: 0 } }]),
  );
  return { meta: { start_scene: start }, scenes } as never as Parameters<typeof leadInChain>[0];
}

describe("leadInScene / leadInChain", () => {
  it("pairs a scene with the scene that leads into it; the start scene opens clean", () => {
    const p = project("a", { a: goto("b"), b: end });
    expect(leadInScene(p, "b")).toBe("a");
    expect(leadInChain(p, "b")).toEqual(["a"]);
    expect(leadInChain(p, "a")).toEqual([]);
  });

  it("takes the first scene in the Scenes list's order when several lead in", () => {
    // Story order is breadth-first from the start: a, c, b, d.
    const p = project("a", { a: choice("c", "b"), b: goto("d"), c: goto("d"), d: end });
    expect(inboundScenes(p, "d")).toEqual(["c", "b"]);
    expect(leadInScene(p, "d")).toBe("c");
    expect(leadInChain(p, "d")).toEqual(["a", "c"]);
  });

  it("walks back to the start scene, oldest first", () => {
    const p = project("a", { a: goto("b"), b: goto("c"), c: goto("d"), d: end });
    expect(leadInChain(p, "d")).toEqual(["a", "b", "c"]);
  });

  it("stops at the start scene even when something leads back into it", () => {
    const p = project("a", { a: goto("b"), b: goto("a") });
    expect(leadInChain(p, "a")).toEqual([]);
    expect(leadInChain(p, "b")).toEqual(["a"]);
  });

  it("a scene nothing leads into opens clean", () => {
    const p = project("a", { a: end, orphan: goto("a") });
    expect(leadInScene(p, "orphan")).toBeNull();
    expect(leadInChain(p, "orphan")).toEqual([]);
  });

  it("a loop away from the start stops before coming back to a scene in the chain", () => {
    // x and y lead into each other; nothing else reaches them.
    const p = project("a", { a: end, x: goto("y"), y: goto("x") });
    expect(leadInChain(p, "y")).toEqual(["x"]);
    expect(leadInChain(p, "x")).toEqual(["y"]);
  });

  it("a scene that leads into itself is not its own lead-in", () => {
    const p = project("a", { a: goto("s"), s: choice("s", "a") });
    expect(inboundScenes(p, "s")).toEqual(["a"]);
    expect(leadInChain(p, "s")).toEqual(["a"]);
    const lonely = project("a", { a: end, s: goto("s") });
    expect(leadInScene(lonely, "s")).toBeNull();
    expect(leadInChain(lonely, "s")).toEqual([]);
  });

  it("is the pairing the Scene starts scrub uses", () => {
    const p = project("a", { a: choice("c", "b"), b: goto("d"), c: goto("d"), d: end });
    expect(sceneChangeScrub(p as never, "d", "sceneIn")?.from?.scene).toBe(leadInScene(p, "d"));
  });
});

describe("carriedOver", () => {
  const steps = [
    { type: "line", id: "l1", text: "Hi" },
    { type: "background", id: "bg", asset: "assets/b.png" },
    { type: "line", id: "l2", text: "Here" },
    { type: "show", id: "sh", character: "anna", expression: "neutral", position: "center" },
    { type: "line", id: "l3", text: "Anna's own" },
  ] as unknown as Step[];
  it("says what the stage still shows that the scene did not put there", () => {
    expect(carriedOver(steps, 0, { background: "assets/a.png", sprites: { anna: {} } })).toBe("both");
    // Its own background, but Anna is still the lead-in's.
    expect(carriedOver(steps, 2, { background: "assets/b.png", sprites: { anna: {} } })).toBe("characters");
    // It has replaced both.
    expect(carriedOver(steps, 4, { background: "assets/b.png", sprites: { anna: {} } })).toBeNull();
    // Nothing on the stage at all: nothing carried.
    expect(carriedOver(steps, 0, { background: null, sprites: {} })).toBeNull();
    // The scene shows its own characters on the lead-in's background (the demo's "talk").
    const ownCast = [
      { type: "show", id: "s1", character: "mira", expression: "neutral", position: "left" },
      { type: "show", id: "s2", character: "anna", expression: "neutral", position: "right" },
      { type: "line", id: "s3", text: "You came up here too?" },
    ] as unknown as Step[];
    expect(carriedOver(ownCast, 2, { background: "assets/a.png", sprites: { mira: {}, anna: {} } })).toBe("background");
  });
});

describe("playerLeadIn (#f7na4bzp)", () => {
  it("is the still's chain for a player that takes a lead-in, else empty", () => {
    const p = project("a", { a: goto("b"), b: goto("c"), c: end });
    expect(playerLeadIn(p, "c", 2)).toEqual(leadInChain(p, "c"));
    expect(playerLeadIn(p, "c", 2)).toEqual(["a", "b"]);
    expect(playerLeadIn(p, "c", 0)).toEqual([]);
    // The start scene opens clean either way.
    expect(playerLeadIn(p, "a", 2)).toEqual([]);
  });

  it("two paths into one moment: the player's lead-in and the note's scene are one chain", () => {
    // a branches to c and b; both lead to d. Story order puts c before b.
    const p = project("a", { a: choice("c", "b"), b: goto("d"), c: goto("d"), d: end });
    expect(inboundScenes(p, "d")).toEqual(["c", "b"]);
    const chain = playerLeadIn(p, "d", 2);
    expect(chain).toEqual(leadInChain(p, "d"));
    expect(chain).toEqual(["a", "c"]);
    // The moment card's «Показано: …» note names the last scene of this chain.
    expect(chain.at(-1)).toBe(leadInScene(p, "d"));
    // A loop away from the start still guards the same chain for the player.
    const loop = project("a", { a: end, x: goto("y"), y: goto("x") });
    expect(playerLeadIn(loop, "y", 2)).toEqual(["x"]);
  });
});

describe("ways in from the middle of a scene (#wwv3udgy)", () => {
  const line = (id: string) => ({ type: "line", id, text: "x" });
  const jump = (id: string, to: string, always = false) => ({ type: "jump", id, to, ...(always ? {} : { when: { all: [] } }) });
  const ask = (id: string, ...targets: (string | null)[]) => ({
    type: "choice", id, options: targets.map((to, at) => ({ label: `Answer ${at + 1}`, then: to ? { goto: to } : "continue" })),
  });
  const zone = (to: string | null, tooltip?: string) => ({ id: "z", tooltip: tooltip ?? null, then: to ? { goto: to } : "continue" });
  function story(scenes: Record<string, [unknown[], Exit]>) {
    return {
      meta: { start_scene: "a" },
      scenes: Object.fromEntries(Object.entries(scenes).map(([id, [steps, exit]]) => [id, { id, title: id, steps, exit, graph_pos: { x: 0, y: 0 } }])),
    } as never as Parameters<typeof leadInChain>[0];
  }

  it("a jump, an answer, a zone and a zone in a view each leave from their step", () => {
    const p = story({
      a: [[line("a1"), jump("j", "b"), ask("q", null, "c"), { type: "hotspots", id: "h", hotspots: [zone("d", "Door")] },
        { type: "hotspots", id: "hv", views: [{ id: "left", hotspots: [zone(null)] }, { id: "right", hotspots: [zone("e")] }] }], end],
      b: [[], end], c: [[], end], d: [[], end], e: [[], end],
    });
    expect(["b", "c", "d", "e"].map((id) => leadInChain(p, id))).toEqual([["a:j"], ["a:q"], ["a:h"], ["a:hv:right"]]);
    expect(inboundWays(p, "c")[0]).toMatchObject({ kind: "answer", answer: "Answer 2", option: 1 });
    expect(inboundWays(p, "d")[0]).toMatchObject({ kind: "zone", zone: "Door" });
  });

  it("the end of a branch leads in by any of its cases", () => {
    const branch = { type: "branch", cases: [{ target: "b" }], default: "c" } as unknown as Exit;
    const p = story({ a: [[line("a1")], branch], b: [[], end], c: [[], end] });
    expect(leadInChain(p, "b")).toEqual(["a"]);
    expect(leadInChain(p, "c")).toEqual(["a"]);
  });

  it("out of one scene its end comes before a step; between scenes the story's order", () => {
    const both = story({ a: [[jump("j", "b")], goto("b")], b: [[], end] });
    expect(leadInChains(both, "b")).toEqual([["a"], ["a:j"]]);
    const two = story({ a: [[jump("j", "c")], goto("b")], b: [[], goto("c")], c: [[], end] });
    expect(leadInChains(two, "c")).toEqual([["a:j"], ["a", "b"]]);
  });

  it("nothing after a jump without a condition leads anywhere, the end included", () => {
    const p = story({ a: [[jump("j", "b", true), jump("k", "c")], goto("c")], b: [[], end], c: [[], end] });
    expect(leadInChain(p, "b")).toEqual(["a:j"]);
    expect(leadInChain(p, "c")).toEqual([]);
  });

  it("two answers of one choice are two ways and one picture", () => {
    const p = story({ a: [[ask("q", "b", "b")], end], b: [[], end] });
    expect(inboundWays(p, "b")).toHaveLength(2);
    expect(leadInChains(p, "b")).toEqual([["a:q"]]);
  });

  it("a loop of middles stops; the start scene opens clean but a change into it has its way", () => {
    const p = story({ a: [[jump("j", "b")], end], b: [[jump("k", "c")], end], c: [[jump("l", "b"), jump("m", "a")], end] });
    expect(leadInChain(p, "b")).toEqual(["a:j"]);
    expect(leadInChains(p, "b")).toEqual([["a:j"], ["c:l"]]);
    expect(leadInChain(p, "a")).toEqual([]);
    expect(sceneInChain(p, "a")).toEqual(["b:k", "c:m"]);
  });

  it("a version 1 player gets whole scenes only, as before", () => {
    const p = story({ a: [[jump("j", "c")], goto("b")], b: [[], goto("c")], c: [[ask("q", "d")], end], d: [[], end] });
    expect(playerLeadIn(p, "c", 2)).toEqual(["a:j"]);
    expect(playerLeadIn(p, "c", 1)).toEqual(["a", "b"]);
    expect(playerLeadIn(p, "d", 1)).toEqual([]);
    expect(playerLeadIn(p, "d", 0)).toEqual([]);
  });
});
