import { describe, expect, it } from "vitest";
import type { Step } from "../gen/Step";
import { groupMoments, groupSceneMoments, isWaitStep, firstMomentStep, momentForStep, momentSounds, newMomentPlacement, showsExitChoice, soundBadge, stepForMoment } from "./moments";

const line = (id: string) => ({ id, type: "line", text: "x" }) as Step;
const bg = (id: string) => ({ id, type: "background", asset: "a" }) as Step;
const choice = (id: string) => ({ id, type: "choice", options: [] }) as Step;
const hotspots = (id: string) => ({ id, type: "hotspots", complete: "all_required" }) as Step;
const jump = (id: string) => ({ id, type: "jump", to: "next" }) as Step;
const camera = (id: string, wait: boolean) => ({ id, type: "camera", wait }) as Step;

describe("step → moments", () => {
  it("groups setup steps with the waiting step that ends the moment", () => {
    const ms = groupMoments([bg("a"), line("b"), bg("c"), choice("d")]);
    expect(ms.map((m) => [m.start, m.end, m.waits])).toEqual([[0, 1, true], [2, 3, true]]);
    expect(ms[0].stepIds).toEqual(["a", "b"]);
  });
  it("turns a scene with no waiting step into one trailing moment", () => {
    const ms = groupMoments([bg("a"), bg("b")]);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ start: 0, end: 1, waits: false });
  });
  it("keeps trailing non-waiting steps after the last wait", () => {
    const ms = groupMoments([line("a"), bg("b")]);
    expect(ms.map((m) => [m.start, m.end, m.waits])).toEqual([[0, 0, true], [1, 1, false]]);
  });
  it("handles a choice as the last step", () => {
    const ms = groupMoments([bg("a"), choice("b")]);
    expect(ms.map((m) => m.end)).toEqual([1]);
  });
  it("makes every consecutive wait its own moment", () => {
    const ms = groupMoments([line("a"), line("b"), hotspots("c")]);
    expect(ms.map((m) => m.stepIds)).toEqual([["a"], ["b"], ["c"]]);
  });
  it("ends the moment at jumps and keeps empty scenes empty", () => {
    expect(groupMoments([bg("a"), jump("b"), line("c")]).map((m) => m.stepIds)).toEqual([["a", "b"], ["c"]]);
    expect(groupMoments([])).toEqual([]);
  });
  it("never treats camera moves as player waits, even with wait", () => {
    expect(isWaitStep(camera("a", true))).toBe(false);
    expect(groupMoments([bg("a"), camera("b", true), line("c")])).toHaveLength(1);
  });
  it("adds a trailing exit choice to the last moment, or its own card after a wait/jump", () => {
    const choice2 = { type: "choice" as const, options: [{ text: "x", target: "one" }, { text: "y", target: "two" }] };
    const trailing = groupSceneMoments([line("a"), bg("b")], choice2);
    expect(trailing).toHaveLength(2);
    expect(trailing[1]).toMatchObject({ waits: true, exitChoice: 2 });
    const afterLine = groupSceneMoments([line("a")], choice2);
    expect(afterLine).toHaveLength(2);
    expect(afterLine[1]).toMatchObject({ waits: true, exitChoice: 2, exitOnly: true, stepIds: [] });
    expect(stepForMoment(afterLine, 1)).toBe(0);
    const afterJump = groupSceneMoments([bg("a"), jump("j")], choice2);
    expect(afterJump.map((m) => m.exitOnly === true)).toEqual([false, true]);
    expect(groupSceneMoments([], choice2)[0]).toMatchObject({ exitOnly: true, exitChoice: 2, stepIds: [] });
    expect(groupSceneMoments([line("a")], { type: "end" })[0].exitChoice).toBeUndefined();
  });
  it("opens a scene on its first moment's line, not on the background before it (QA F3)", () => {
    expect(firstMomentStep({ steps: [bg("a"), bg("b"), line("c"), line("d")], exit: { type: "end" } })).toBe(2);
    expect(firstMomentStep({ steps: [line("a"), bg("b")], exit: { type: "end" } })).toBe(0);
    expect(firstMomentStep({ steps: [bg("a")], exit: { type: "end" } })).toBe(0);
    expect(firstMomentStep({ steps: [], exit: { type: "end" } })).toBe(0);
  });
  it("knows when the selected moment is the scene's end choice (QA F2)", () => {
    const choice2 = { type: "choice" as const, options: [{ text: "x", target: "one" }, { text: "y", target: "two" }] };
    // Its own card after a line: only when that card is selected.
    const own = groupSceneMoments([line("a")], choice2);
    expect(showsExitChoice(own, 0, false)).toBe(false);
    expect(showsExitChoice(own, 0, true)).toBe(true);
    // Shared with the last moment: whenever that moment is selected.
    const shared = groupSceneMoments([line("a"), bg("b")], choice2);
    expect(showsExitChoice(shared, 0, false)).toBe(false);
    expect(showsExitChoice(shared, 1, false)).toBe(true);
    // A scene that just ends never shows one.
    expect(showsExitChoice(groupSceneMoments([line("a")], { type: "end" }), 0, true)).toBe(false);
    expect(showsExitChoice(groupSceneMoments([], choice2), 0, true)).toBe(true);
  });
  it("maps moments and steps both ways, including out-of-range fallbacks", () => {
    const ms = groupMoments([bg("a"), line("b"), bg("c"), line("d")]);
    expect(momentForStep(ms, 0)).toBe(0);
    expect(momentForStep(ms, 1)).toBe(0);
    expect(momentForStep(ms, 3)).toBe(1);
    expect(stepForMoment(ms, 0)).toBe(1);
    expect(stepForMoment(ms, 1)).toBe(3);
    expect(stepForMoment(ms, 99)).toBe(3);
    expect(stepForMoment([], 0)).toBe(0);
    expect(momentForStep([], 0)).toBe(-1);
  });
});

import { cleanAssetName, momentChips, momentMusicLane, momentThumbnail, nextScenes, nextSceneTargets, shortAnswer } from "./moments";
import { setCurrentLocale, tp } from "../i18n";
describe("moments extras", () => {
  it("builds cleaner chips, carried background thumbnail and play-stop-play music lane", () => {
    const steps = [{ id: "b0", type: "background", asset: "assets/images/a.png" }, line("b"), line("c")] as Step[];
    const ms = groupMoments(steps);
    expect(momentChips(ms[0], steps, ((k: string) => k) as any).map((c) => c.kind)).toEqual(["background"]);
    expect(momentThumbnail(ms[1], steps)).toMatchObject({ background: "assets/images/a.png", waiting: "line", src: null });
    expect(cleanAssetName("assets/audio/theme.ogg")).toBe("theme");
    const musicSteps = [{ id: "m1", type: "music", asset: "assets/audio/a.ogg" }, { id: "m2", type: "music", asset: null }, { id: "m3", type: "music", asset: "assets/audio/b.ogg" }, line("l")] as unknown as Step[];
    expect(momentMusicLane(musicSteps, "scene").map((l) => [l.label, l.from, l.to])).toEqual([["a", 0, 1], ["b", 2, 3]]);
  });
  it("says + only when someone enters, not when they move or change their face", () => {
    const show = (id: string, expression: string, x: number) => ({ id, type: "show", character: "anna", expression, position: { x, y: 0.92 } });
    const steps = [show("s1", "calm", 0.5), line("a"), show("s2", "calm", 0.3), line("b"), show("s3", "happy", 0.3), line("c"),
      { id: "h", type: "hide", character: "anna" }, line("d"), show("s4", "happy", 0.3), line("e")] as Step[];
    const project = { characters: { anna: { display_name: "Anna" } } };
    const chips = groupMoments(steps).map((moment) => momentChips(moment, steps, ((k: string) => k) as any, project)[0]);
    expect(chips).toEqual([
      { kind: "show", label: "+ Anna", step: 0, effect: "entrance" },
      { kind: "move", label: "Anna", step: 2, effect: "move" },
      { kind: "face", label: "Anna, happy", step: 4, effect: "expression" },
      { kind: "hide", label: "− Anna", step: 6, effect: "exit" },
      { kind: "show", label: "+ Anna", step: 8, effect: "entrance" },
    ]);
  });
  it("pluralizes the exit choice chip for 1/2/5/21 in Russian and English", () => {
    setCurrentLocale("ru");
    expect([1, 2, 5, 21].map((n) => tp("strip.ways", n))).toEqual(["1 путь", "2 пути", "5 путей", "21 путь"]);
    setCurrentLocale("en");
    expect([1, 2, 5, 21].map((n) => tp("strip.ways", n))).toEqual(["1 way", "2 ways", "5 ways", "21 ways"]);
  });
  it("collects next destinations from exit and trailing jumps", () => {
    expect(nextSceneTargets({ steps: [{ id: "j", type: "jump", to: "roof" } as any], exit: { type: "goto", scene: "hall" } })).toEqual(["roof", "hall"]);
    expect(nextSceneTargets({ steps: [{ id: "c", type: "choice", options: [{ label: "a", then: { goto: "mid" } }, { label: "b", then: "continue" }] } as any], exit: { type: "end" } })).toEqual(["mid"]);
    expect(nextSceneTargets({ steps: [{ id: "h", type: "hotspots", complete: "all_required", hotspots: [{ id: "x", cursor: "pointer", effects: [], once: false, required: false, tooltip: null, hover_image: null, condition: null, area: null, target: null, then: { goto: "hot" } }] } as any], exit: { type: "end" } })).toEqual(["hot"]);
    expect(nextSceneTargets({ steps: [line("a")], exit: { type: "choice", options: [{ text: "x", target: "one" }, { text: "y", target: "two" }] } })).toEqual(["one", "two"]);
    expect(nextSceneTargets({ steps: [], exit: { type: "end" } })).toEqual([]);
  });
});

describe("the strip's footer names where each answer goes (QA F21)", () => {
  const choice = (options: Array<[string, unknown]>) => ({ id: "c", type: "choice", options: options.map(([label, then]) => ({ label, then })) }) as any;
  it("names the answers that lead to a scene", () => {
    expect(nextScenes({ steps: [choice([["Stay", "continue"], ["Climb down", { goto: "down" }]])], exit: { type: "end" } }))
      .toEqual([{ scene: "down", answers: ["Climb down"] }]);
    expect(nextScenes({ steps: [line("a")], exit: { type: "choice", options: [{ text: "Say {b}hello{/b}", target: "talk" }, { text: "Leave", target: "hall" }, { text: "Run", target: "hall" }] } }))
      .toEqual([{ scene: "talk", answers: ["Say hello"] }, { scene: "hall", answers: ["Leave", "Run"] }]);
  });
  it("names none for a scene the story reaches anyway", () => {
    expect(nextScenes({ steps: [choice([["Stay", "continue"], ["Climb down", { goto: "hall" }]])], exit: { type: "goto", scene: "hall" } }))
      .toEqual([{ scene: "hall", answers: [] }]);
    expect(nextScenes({ steps: [{ id: "j", type: "jump", to: "roof" } as any], exit: { type: "end" } })).toEqual([{ scene: "roof", answers: [] }]);
    expect(nextScenes({ steps: [], exit: { type: "end" } })).toEqual([]);
  });
  it("shortens long answers", () => {
    expect(shortAnswer("Stay here on the roof a little longer")).toBe("Stay here on the roof a…");
    expect(shortAnswer("  Short  ")).toBe("Short");
  });
});

describe("sounds on a moment card", () => {
  const sound = (id: string, asset: string) => ({ id, type: "sound", asset }) as Step;
  it("names each sound of the moment and counts them on the badge", () => {
    const steps = [sound("s1", "audio/door_close.ogg"), line("l1"), sound("s2", "audio/rain.ogg"), sound("s3", "audio/knock.wav"), line("l2")];
    const [first, second] = groupMoments(steps);
    expect(momentSounds(first, steps)).toEqual(["door close"]);
    expect(momentSounds(second, steps)).toEqual(["rain", "knock"]);
    expect(soundBadge(1)).toBe("♪");
    expect(soundBadge(2)).toBe("♪2");
  });
});

import { playStart } from "./moments";
describe("Play starts at the selected moment (item 9)", () => {
  const scene = { steps: [bg("a"), line("b"), bg("c"), line("d"), line("e")], exit: { type: "end" } } as const;
  it("starts at the moment's first step and names the moment", () => {
    expect(playStart(scene as any, 3, false)).toEqual({ stepId: "c", moment: 2 });
    expect(playStart(scene as any, 2, false)).toEqual({ stepId: "c", moment: 2 });
    expect(playStart(scene as any, 4, false)).toEqual({ stepId: "e", moment: 3 });
  });
  it("starts the first moment at the scene start", () => {
    expect(playStart(scene as any, 0, false)).toEqual({ stepId: null, moment: 1 });
    expect(playStart(scene as any, 1, false)).toEqual({ stepId: null, moment: 1 });
  });
  it("falls back to the scene start for an end choice of its own, no steps, or a stale index", () => {
    const ending = { steps: [line("a"), line("b")], exit: { type: "choice", options: [{ text: "x", target: "one" }] } };
    expect(playStart(ending as any, 1, true)).toEqual({ stepId: null, moment: null });
    expect(playStart(ending as any, 1, false)).toEqual({ stepId: "b", moment: 2 });
    expect(playStart({ steps: [], exit: { type: "choice", options: [{ text: "x", target: "one" }] } } as any, 0, true)).toEqual({ stepId: null, moment: null });
    expect(playStart({ steps: [], exit: { type: "end" } } as any, 0, false)).toEqual({ stepId: null, moment: null });
    expect(playStart(scene as any, 9, false)).toEqual({ stepId: null, moment: null });
    expect(playStart(scene as any, -1, false)).toEqual({ stepId: null, moment: null });
  });
});

describe("new moment placement (F12)", () => {
  const choice2 = { type: "choice" as const, options: [{ text: "x", target: "one" }, { text: "y", target: "two" }] };
  it("puts a new moment after the chosen card, or before a closing choice", () => {
    const end = { type: "end" as const };
    expect(newMomentPlacement([bg("a"), line("b"), line("c")], end, 2)).toEqual({ index: 3, after: 2 });
    // The fifth card has no words yet: a new moment still stands after card 5.
    const five = [line("a"), line("b"), line("c"), line("d"), bg("e")];
    expect(newMomentPlacement(five, end, 5)).toEqual({ index: 5, after: 5 });
    expect(newMomentPlacement(five, end, 0)).toEqual({ index: 0 });
    expect(newMomentPlacement([], end, 1)).toEqual({ index: 0 });
    // The number is the badge the artist sees on the closing choice's card now.
    const closing = newMomentPlacement([line("a")], choice2, 2);
    expect(closing).toEqual({ index: 1, beforeChoice: 2 });
    // A closing choice shares the last step moment: badge 2, not the new card 3.
    expect(newMomentPlacement([line("a"), bg("b")], choice2, 2)).toEqual({ index: 2, beforeChoice: 2 });
    // Demo Rooftop: sound + exit choice share card 3; the menu says before card 3.
    expect(newMomentPlacement([line("a"), line("b"), bg("c")], choice2, 3)).toEqual({ index: 3, beforeChoice: 3 });
  });
});

import { ghostLineAt, stripEnding } from "./moments";
describe("the strip's footer says the scene's real end (QA P2-1)", () => {
  const ask = (options: Array<[string, unknown]>) => ({ id: "c", type: "choice", options: options.map(([label, then]) => ({ label, then })) }) as Step;
  it("ends the story when the scene ends, even after an answer that leaves earlier", () => {
    const ending = stripEnding({ steps: [ask([["Climb", { goto: "climb" }], ["Go home", "continue"]]), line("after")], exit: { type: "end" } });
    expect(ending.kind).toBe("end");
    expect(ending.ways).toEqual([]);
    expect(ending.earlier).toEqual([{ scene: "climb", answers: ["Climb"] }]);
  });
  it("goes to the scene of a Go to, or of a last jump that always happens", () => {
    expect(stripEnding({ steps: [line("a")], exit: { type: "goto", scene: "hall" } })).toEqual({ kind: "goes", ways: [{ scene: "hall", answers: [] }], earlier: [] });
    expect(stripEnding({ steps: [line("a"), { id: "j", type: "jump", to: "roof" } as Step], exit: { type: "end" } })).toMatchObject({ kind: "goes", ways: [{ scene: "roof", answers: [] }] });
  });
  it("lets the answers decide when the last step is a choice that leaves", () => {
    const ending = stripEnding({ steps: [line("a"), ask([["Climb", { goto: "climb" }], ["Go home", "continue"]])], exit: { type: "end" } });
    expect(ending.kind).toBe("answers");
    expect(ending.ways).toEqual([{ scene: "climb", answers: ["Climb"] }, { scene: null, answers: ["Go home"] }]);
    const onward = stripEnding({ steps: [ask([["Climb", { goto: "climb" }], ["Stay", "continue"]])], exit: { type: "goto", scene: "hall" } });
    expect(onward.ways).toEqual([{ scene: "climb", answers: ["Climb"] }, { scene: "hall", answers: ["Stay"] }]);
  });
  it("lets the answers decide for the scene's own end choice; a last choice that stays is not an ending", () => {
    expect(stripEnding({ steps: [line("a")], exit: { type: "choice", options: [{ text: "Hi", target: "talk" }, { text: "Bye", target: "hall" }] } }))
      .toEqual({ kind: "answers", ways: [{ scene: "talk", answers: ["Hi"] }, { scene: "hall", answers: ["Bye"] }], earlier: [] });
    expect(stripEnding({ steps: [ask([["A", "continue"], ["B", "continue"]])], exit: { type: "end" } }).kind).toBe("end");
  });
  it("depends on conditions for a branch or a last jump with a condition: one row per case, then otherwise", () => {
    const when = { all: [{ variable: "met", op: "eq", value: true }] };
    expect(stripEnding({ steps: [], exit: { type: "branch", cases: [{ condition: when, target: "a" }, { condition: when, target: "a" }], default: "b" } as never }).ways)
      .toEqual([{ scene: "a", answers: [], when }, { scene: "a", answers: [], when }, { scene: "b", answers: [], otherwise: true }]);
    expect(stripEnding({ steps: [{ id: "j", type: "jump", to: "roof", when } as unknown as Step], exit: { type: "end" } }))
      .toEqual({ kind: "conditions", ways: [{ scene: "roof", answers: [], when }, { scene: null, answers: [], otherwise: true }], earlier: [] });
    expect(stripEnding({ steps: [{ id: "j", type: "jump", to: "roof", when } as unknown as Step], exit: { type: "goto", scene: "hall" } }).ways[1])
      .toEqual({ scene: "hall", answers: [], otherwise: true });
  });
  it("mixed answers: one row per target, the staying answers get the scene's exit", () => {
    const ask3 = ask([["Run", { goto: "forest" }], ["Stay", "continue"], ["Think", "continue"]]);
    expect(stripEnding({ steps: [ask3], exit: { type: "goto", scene: "village" } }).ways)
      .toEqual([{ scene: "forest", answers: ["Run"] }, { scene: "village", answers: ["Stay", "Think"] }]);
    expect(stripEnding({ steps: [ask3], exit: { type: "end" } }).ways)
      .toEqual([{ scene: "forest", answers: ["Run"] }, { scene: null, answers: ["Stay", "Think"] }]);
  });
});

describe("the ghost dialogue box adds a line where the moment has none (QA P2-9)", () => {
  it("puts the line at the end of a moment that waits on nothing", () => {
    expect(ghostLineAt([line("a"), bg("b")], { type: "end" }, 1)).toBe(2);
    expect(ghostLineAt([], { type: "end" }, 0)).toBe(0);
  });
  it("puts it before a moment's jump", () => {
    expect(ghostLineAt([bg("a"), jump("j")], { type: "end" }, 1)).toBe(1);
  });
  it("shows none on a moment with a line, answers or hotspots", () => {
    expect(ghostLineAt([bg("a"), line("b")], { type: "end" }, 1)).toBeNull();
    expect(ghostLineAt([choice("c")], { type: "end" }, 0)).toBeNull();
    expect(ghostLineAt([hotspots("h")], { type: "end" }, 0)).toBeNull();
    expect(ghostLineAt([bg("a")], { type: "choice", options: [{ text: "x", target: "t" }] }, 0)).toBeNull();
  });
});

describe("ways out before the end", () => {
  it("are not named again when the end goes there anyway", () => {
    const jumpEarly = { id: "j", type: "jump", to: "hall", when: { all: [] } } as unknown as Step;
    expect(stripEnding({ steps: [jumpEarly, line("a")], exit: { type: "goto", scene: "hall" } }).earlier).toEqual([]);
    expect(stripEnding({ steps: [jumpEarly, line("a")], exit: { type: "end" } }).earlier).toEqual([{ scene: "hall", answers: [] }]);
  });
});
