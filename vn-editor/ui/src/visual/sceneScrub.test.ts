import { describe, expect, it } from "vitest";
import type { Exit } from "../gen/Exit";
import type { Step } from "../gen/Step";
import { storyOrderedIds } from "../graph/layout";
import { sceneStoryOrder } from "../scene/storyOrder";
import { sceneChangeHasEffect, sceneChangeLeadIn, sceneChangeLines, sceneChangeScrub, sceneChangeWinner } from "./sceneScrub";

const bg = (id: string) => ({ id, type: "background", asset: "a.png" }) as Step;
const line = (id: string) => ({ id, type: "line", text: "x" }) as Step;
const scene = (id: string, steps: Step[], exit: Exit) => ({ id, steps, exit });
const choice = (...targets: string[]): Exit => ({ type: "choice", options: targets.map((target) => ({ text: target, target })) }) as Exit;

type Proj = { meta: { start_scene: string }; scenes: Record<string, { id: string; steps: Step[]; exit: Exit; enter_transition?: unknown; exit_transition?: unknown }> };

// start → (choice: hall | garden); hall → garden; garden ends; lonely is not reached.
const project: Proj = {
  meta: { start_scene: "start" },
  scenes: {
    start: scene("start", [bg("s1"), line("s2"), line("s3")], choice("hall", "garden")),
    hall: scene("hall", [bg("h1"), line("h2")], { type: "goto", scene: "garden" } as Exit),
    garden: scene("garden", [bg("g1"), line("g2"), bg("g3"), line("g4")], { type: "end" } as Exit),
    lonely: scene("lonely", [], { type: "end" } as Exit),
  },
};

describe("sceneChangeScrub", () => {
  it("Scene ends: this scene's last moment into the first scene it leads to", () => {
    expect(sceneChangeScrub(project, "start", "sceneOut")).toEqual({
      from: { scene: "start", step: "s3" },
      to: { scene: "hall", step: "h2" },
      option: 0,
    });
    // A goto has no answer of its own.
    expect(sceneChangeScrub(project, "hall", "sceneOut")).toEqual({
      from: { scene: "hall", step: "h2" },
      to: { scene: "garden", step: "g2" },
      option: undefined,
    });
  });

  it("Scene starts: from the first scene in story order that leads here, through its answer", () => {
    // start reaches garden by its second answer before hall does.
    expect(sceneChangeScrub(project, "garden", "sceneIn")).toEqual({
      from: { scene: "start", step: "s3" },
      to: { scene: "garden", step: "g2" },
      option: 1,
    });
    expect(sceneChangeScrub(project, "hall", "sceneIn")?.from).toEqual({ scene: "start", step: "s3" });
  });

  it("the start scene, or one nothing leads to, comes from the colour", () => {
    expect(sceneChangeScrub(project, "start", "sceneIn")).toEqual({ from: null, to: { scene: "start", step: "s2" } });
    expect(sceneChangeScrub(project, "lonely", "sceneIn")).toEqual({ from: null, to: { scene: "lonely", step: "" } });
  });

  it("an ending scene or a missing one has no scene change", () => {
    expect(sceneChangeScrub(project, "garden", "sceneOut")).toBeNull();
    expect(sceneChangeScrub(project, "nowhere", "sceneIn")).toBeNull();
    const broken = { ...project, scenes: { ...project.scenes, hall: scene("hall", [], { type: "goto", scene: "gone" } as Exit) } };
    expect(sceneChangeScrub(broken, "hall", "sceneOut")).toBeNull();
  });

  it("a scene that leads to itself is not its own way in", () => {
    const loop = { meta: { start_scene: "a" }, scenes: { a: scene("a", [line("a1")], { type: "goto", scene: "a" } as Exit) } };
    expect(sceneChangeScrub(loop, "a", "sceneIn")).toEqual({ from: null, to: { scene: "a", step: "a1" } });
  });
});

describe("which setting a scene change plays", () => {
  const fade = { kind: "fade", duration_ms: 300 };
  const withScenes = (patch: Record<string, object>): Proj => ({
    ...project,
    scenes: Object.fromEntries(Object.entries(project.scenes).map(([id, item]) => [id, { ...item, ...(patch[id] ?? {}) }])),
  });

  it("the theme when nobody sets one; then the target's start; the source's end beats it; an answer's own beats both", () => {
    const into = (p: Proj) => sceneChangeWinner(p, sceneChangeScrub(p, "garden", "sceneIn")!);
    expect(into(project)).toBe("theme");
    expect(into(withScenes({ garden: { enter_transition: fade } }))).toBe("enter");
    expect(into(withScenes({ garden: { enter_transition: fade }, start: { exit_transition: fade } }))).toBe("exit");
    const answered = withScenes({ start: { exit_transition: fade, exit: { type: "choice", options: [{ text: "h", target: "hall" }, { text: "g", target: "garden", transition: fade }] } } });
    expect(into(answered)).toBe("route");
  });

  it("Scene starts: says where from, counts the others, and names what plays instead", () => {
    // hall and start both lead to garden; start comes first in story order.
    expect(sceneChangeLines(project, "garden", "sceneIn")).toEqual({ shown: { key: "fromMany", scene: "start", count: 2 }, override: null });
    expect(sceneChangeLines(project, "hall", "sceneIn")).toEqual({ shown: { key: "from", scene: "start" }, override: null });
    // The start scene, and a scene nothing leads to, come from the colour.
    expect(sceneChangeLines(project, "start", "sceneIn")).toEqual({ shown: { key: "start" }, override: null });
    expect(sceneChangeLines(project, "lonely", "sceneIn")).toEqual({ shown: { key: "noInbound" }, override: null });
    // The source's end comes before this start.
    const ended = withScenes({ start: { exit_transition: fade }, garden: { enter_transition: fade } });
    expect(sceneChangeLines(ended, "garden", "sceneIn")?.override).toEqual({ kind: "exit", scene: "start" });
    // This start is what plays when only it is set.
    expect(sceneChangeLines(withScenes({ garden: { enter_transition: fade } }), "garden", "sceneIn")?.override).toBeNull();
  });

  it("Scene ends: says where to, and only an answer's own transition comes before it", () => {
    expect(sceneChangeLines(project, "start", "sceneOut")).toEqual({ shown: { key: "toMany", scene: "hall", count: 2 }, override: null });
    expect(sceneChangeLines(project, "hall", "sceneOut")).toEqual({ shown: { key: "to", scene: "garden" }, override: null });
    // The target's start is after this end: it never wins over it.
    expect(sceneChangeLines(withScenes({ hall: { enter_transition: fade } }), "start", "sceneOut")?.override).toBeNull();
    const answered = withScenes({ start: { exit: { type: "choice", options: [{ text: "h", target: "hall", transition: fade }, { text: "g", target: "garden" }] } } });
    expect(sceneChangeLines(answered, "start", "sceneOut")?.override).toEqual({ kind: "route", scene: "start" });
    expect(sceneChangeLines(project, "garden", "sceneOut")).toBeNull();
  });

  it("the same scene listed twice in an ending counts once", () => {
    const twice = withScenes({ start: { exit: choice("hall", "hall") } });
    expect(sceneChangeLines(twice, "start", "sceneOut")?.shown).toEqual({ key: "to", scene: "hall" });
  });
});

describe("the first scene that leads in follows the Scenes list, not the Map", () => {
  // start → (a | b); a → x → end; b → end. Two branches lead into "end".
  const branches: Proj = {
    meta: { start_scene: "start" },
    scenes: {
      start: scene("start", [line("s1")], choice("a", "b")),
      a: scene("a", [line("a1")], { type: "goto", scene: "x" } as Exit),
      x: scene("x", [line("x1")], { type: "goto", scene: "end" } as Exit),
      b: scene("b", [line("b1")], { type: "goto", scene: "end" } as Exit),
      end: scene("end", [line("e1")], { type: "end" } as Exit),
    },
  };

  it("takes the inbound scene that comes first in sceneStoryOrder (breadth-first)", () => {
    expect(sceneStoryOrder(branches as never)).toEqual(["start", "a", "b", "x", "end"]);
    expect(sceneChangeScrub(branches, "end", "sceneIn")?.from?.scene).toBe("b");
    expect(sceneChangeLines(branches, "end", "sceneIn")?.shown).toEqual({ key: "fromMany", scene: "b", count: 2 });
  });

  it("where the Map's depth-first layout order would have picked the other branch", () => {
    const edges = [
      { id: "e1", source: "start", target: "a" },
      { id: "e2", source: "start", target: "b" },
      { id: "e3", source: "a", target: "x" },
      { id: "e4", source: "x", target: "end" },
      { id: "e5", source: "b", target: "end" },
    ];
    const map = storyOrderedIds(Object.keys(branches.scenes), edges, "start");
    expect(map).toEqual(["start", "a", "x", "end", "b"]);
    expect(map.find((id) => id === "x" || id === "b")).toBe("x");
  });
});

describe("scene change effect presence (F8)", () => {
  it("tells a set effect (even at 0 ms) from no effect", () => {
    const none = { type: "end" as const };
    const fade = { kind: "fade", duration_ms: 0 };
    const base: Proj = {
      meta: { start_scene: "start" },
      scenes: {
        start: { id: "start", steps: [line("a")], exit: { type: "goto", scene: "garden" } },
        garden: { id: "garden", steps: [line("b")], exit: none },
      },
    };
    const into = (p: Proj) => sceneChangeScrub(p, "garden", "sceneIn")!;
    expect(sceneChangeHasEffect(base, into(base))).toBe(false);
    expect(sceneChangeHasEffect({ ...base, scenes: { ...base.scenes, garden: { ...base.scenes.garden, enter_transition: fade } } }, into(base))).toBe(true);
    // A theme effect also counts, and a route answer beats the scene's own.
    expect(sceneChangeHasEffect(base, into(base), fade)).toBe(true);
    expect(sceneChangeHasEffect(base, into(base), { kind: "none" })).toBe(false);
  });
});

describe("a scene change that leaves from the middle (#wwv3udgy)", () => {
  const fade = { kind: "fade", duration_ms: 300 };
  const p = {
    meta: { start_scene: "a" },
    scenes: {
      a: scene("a", [line("a1")], { type: "goto", scene: "b" } as Exit),
      b: { ...scene("b", [
        line("b1"),
        { type: "jump", id: "bj", to: "c", when: { all: [] }, transition: fade } as unknown as Step,
        { type: "choice", id: "bq", options: [{ label: "Stay", then: "continue" }, { label: "Go", then: { goto: "d" }, transition: fade }] } as unknown as Step,
        line("b2"),
      ], { type: "end" } as Exit), exit_transition: { kind: "none" } },
      c: scene("c", [line("c1")], { type: "end" } as Exit),
      d: scene("d", [line("d1")], { type: "end" } as Exit),
    },
  } as Proj;

  it("Scene starts leaves from the jump or the answer, with its own transition", () => {
    const jump = sceneChangeScrub(p, "c", "sceneIn")!;
    expect(jump).toEqual({ from: { scene: "b", step: "bj" }, to: { scene: "c", step: "c1" }, leaves: true });
    const answer = sceneChangeScrub(p, "d", "sceneIn")!;
    expect(answer).toEqual({ from: { scene: "b", step: "bq" }, to: { scene: "d", step: "d1" }, option: 1, leaves: true });
    for (const change of [jump, answer]) {
      expect(sceneChangeWinner(p, change)).toBe("route");
      expect(sceneChangeHasEffect(p, change)).toBe(true);
    }
    expect(sceneChangeLines(p, "c", "sceneIn")).toEqual({ shown: { key: "from", scene: "b" }, override: { kind: "route", scene: "b", step: "bj" } });
  });

  it("the player gets the ways in; a version 1 player sees what it saw before", () => {
    expect(sceneChangeLeadIn(p, "c", "sceneIn", 2)).toEqual(["a", "b:bj"]);
    expect(sceneChangeLeadIn(p, "b", "sceneOut", 2)).toEqual(["a", "b"]);
    expect(sceneChangeLeadIn(p, "c", "sceneIn", 1)).toEqual([]);
    expect(sceneChangeScrub(p, "c", "sceneIn", 1)).toEqual({ from: null, to: { scene: "c", step: "c1" } });
    expect(sceneChangeLines(p, "c", "sceneIn", 1)?.shown).toEqual({ key: "noInbound" });
  });
});
