import { describe, expect, it } from "vitest";
import type { Exit } from "../gen/Exit";
import { carriedOver, inboundScenes, leadInChain, leadInScene, playerLeadIn } from "./leadIn";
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
    expect(playerLeadIn(p, "c", true)).toEqual(leadInChain(p, "c"));
    expect(playerLeadIn(p, "c", true)).toEqual(["a", "b"]);
    expect(playerLeadIn(p, "c", false)).toEqual([]);
    // The start scene opens clean either way.
    expect(playerLeadIn(p, "a", true)).toEqual([]);
  });

  it("two paths into one moment: the player's lead-in and the note's scene are one chain", () => {
    // a branches to c and b; both lead to d. Story order puts c before b.
    const p = project("a", { a: choice("c", "b"), b: goto("d"), c: goto("d"), d: end });
    expect(inboundScenes(p, "d")).toEqual(["c", "b"]);
    const chain = playerLeadIn(p, "d", true);
    expect(chain).toEqual(leadInChain(p, "d"));
    expect(chain).toEqual(["a", "c"]);
    // The moment card's «Показано: …» note names the last scene of this chain.
    expect(chain.at(-1)).toBe(leadInScene(p, "d"));
    // A loop away from the start still guards the same chain for the player.
    const loop = project("a", { a: end, x: goto("y"), y: goto("x") });
    expect(playerLeadIn(loop, "y", true)).toEqual(["x"]);
  });
});
