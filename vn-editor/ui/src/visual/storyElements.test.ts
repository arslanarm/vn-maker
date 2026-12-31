import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { answerHits, carriedCharacters, cycleHit, dropOnMoment, hitsAt, outlineRect, placeCharacter, placeInsert, placementAt, placeWithoutPointing, positionFor, reachOf, remapLineSelection, removeCarried, setupEnd, storyTarget } from "./storyElements";
import type { VisualElementHit } from "./types";

const hits: VisualElementHit[] = [
  { id: "game.camera", source: "scene", interactive: false, rect: { x: 0, y: 0, w: 1, h: 1 } },
  { id: "game.background", source: "scene", rect: { x: 0, y: 0, w: 1, h: 1 } },
  {
    id: "game.sprite.mars", source: "scene",
    rect: { x: 0.3, y: 0.1, w: 0.4, h: 0.8 }, visible_rect: { x: 0.4, y: 0.4, w: 0.2, h: 0.4 },
  },
  { id: "game.dialogue.box", source: "theme", rect: { x: 0.05, y: 0.7, w: 0.9, h: 0.25 } },
  { id: "game.dialogue.text", source: "theme", rect: { x: 0.1, y: 0.75, w: 0.8, h: 0.1 } },
];
const ids = (list: VisualElementHit[]) => list.map((hit) => hit.id);

describe("selecting on the stage", () => {
  it("lists what is under a point, the topmost first", () => {
    expect(ids(hitsAt(hits, 0.5, 0.78))).toEqual([
      "game.dialogue.text", "game.dialogue.box", "game.sprite.mars", "game.background",
    ]);
  });

  it("ignores a character's empty border", () => {
    expect(ids(hitsAt(hits, 0.35, 0.2))).toEqual(["game.background"]);
    expect(outlineRect(hits[2])).toEqual(hits[2].visible_rect);
  });

  it("cycles down through the stack on repeated clicks and starts over", () => {
    const stack = hitsAt(hits, 0.5, 0.78);
    let selected: string | null = null;
    const seen: string[] = [];
    for (let click = 0; click < 5; click += 1) {
      selected = cycleHit(stack, selected, click > 0)!.id;
      seen.push(selected);
    }
    expect(seen).toEqual([...ids(stack), "game.dialogue.text"]);
  });

  it("takes the topmost thing on a click elsewhere", () => {
    const stack = hitsAt(hits, 0.5, 0.78);
    expect(cycleHit(stack, "game.dialogue.text", false)!.id).toBe("game.dialogue.text");
    expect(cycleHit([], "game.dialogue.text", true)).toBeNull();
  });

  it("keeps a line selected when its presentation changes the player's element id", () => {
    const captionHits = [
      { id: "game.background", source: "scene" as const },
      { id: "game.dialogue.caption", source: "theme" as const },
    ];
    expect(remapLineSelection("game.dialogue.text", captionHits)).toBe("game.dialogue.caption");
    expect(remapLineSelection("game.dialogue.caption", captionHits)).toBe("game.dialogue.caption");
    expect(remapLineSelection("game.dialogue.caption", hits)).toBe("game.dialogue.text");
    expect(remapLineSelection("game.sprite.mars", captionHits)).toBe("game.sprite.mars");
    expect(remapLineSelection(null, captionHits)).toBeNull();
    expect(remapLineSelection("game.dialogue.caption", [])).toBe("game.dialogue.caption");
  });

  it("marks story things blue and the dialogue box violet", () => {
    expect(reachOf(hits[2])).toBe("here");
    expect(reachOf(hits[4])).toBe("here");
    expect(reachOf(hits[3])).toBe("all");
  });
});

function project(steps: Step[]): Project {
  return { meta: { start_scene: "s" }, scenes: { s: { id: "s", title: "S", steps, exit: { type: "end" } } } } as unknown as Project;
}
const show: Step = { type: "show", id: "s1", character: "mars", expression: "calm", position: "left", scale: 2 };
const line = (id: string): Step => ({ type: "line", id, text: "Hi" });
const place = { x: 0.4, y: 1.1, scale: 1 };

describe("writing the edit", () => {
  it("writes usual places as names and the rest as short as possible", () => {
    expect(positionFor({ x: 0.18, y: 0.92, scale: 1 })).toBe("left");
    expect(positionFor({ x: 0.3, y: 0.92, scale: 1 })).toEqual({ x: 0.3 });
    expect(positionFor({ x: 0.5, y: 1, scale: 1 })).toEqual({ x: 0.5, y: 1 });
  });

  it("edits the step of this moment", () => {
    const edit = placeCharacter(project([show, line("s2")]), "s", 1, "mars", "calm", place)!;
    expect(edit.stepIndex).toBe(1);
    expect(edit.project.scenes.s!.steps).toEqual([
      { type: "show", id: "s1", character: "mars", expression: "calm", position: { x: 0.4, y: 1.1 } },
      line("s2"),
    ]);
  });

  it("leaves earlier moments alone: adds a step to this one", () => {
    const before = [show, line("s2"), line("s3")];
    const edit = placeCharacter(project(before), "s", 2, "mars", "happy", place)!;
    const steps = edit.project.scenes.s!.steps;
    expect(steps.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(steps[2]).toMatchObject({ type: "show", character: "mars", expression: "happy", position: { x: 0.4, y: 1.1 } });
    expect(new Set(steps.map((step) => step.id)).size).toBe(4);
    expect(steps[edit.stepIndex]).toEqual(line("s3"));
  });

  it("moves the character in a later moment the way it always moves (R5 carry-over)", () => {
    const custom = {
      ...show,
      transition: { kind: "slide", direction: "left", duration_ms: 400 },
      move_transition: { kind: "slide", duration_ms: 250, easing: "ease_out" },
      expression_transition: { kind: "dissolve", duration_ms: 180 },
    } as unknown as Step;
    const added = placeCharacter(project([custom, line("s2"), line("s3")]), "s", 2, "mars", "calm", place)!.project.scenes.s!.steps[2];
    expect(added).toMatchObject({ type: "show", move_transition: { kind: "slide", duration_ms: 250, easing: "ease_out" } });
    // The entrance and the expression change stay with the first step.
    expect(added).not.toHaveProperty("transition");
    expect(added).not.toHaveProperty("expression_transition");
  });

  it("writes no move animation when the character follows the game's usual one", () => {
    const added = placeCharacter(project([show, line("s2"), line("s3")]), "s", 2, "mars", "calm", place)!.project.scenes.s!.steps[2];
    expect(added).not.toHaveProperty("move_transition");
    expect(added).not.toHaveProperty("transition");
    expect(added).not.toHaveProperty("expression_transition");
  });

  it("moves an insert the same way, keeping its picture and style", () => {
    const insert: Step = {
      type: "insert_show", id: "s1", insert: "photo", asset: "a.png",
      position: { x: 0.5, y: 0.4 }, width: 0.3, style: "default", z: 2,
    };
    const here = placeInsert(project([insert, line("s2")]), "s", 1, "photo", { x: 0.2, y: 0.3 })!;
    expect(here.project.scenes.s!.steps[0]).toEqual({ ...insert, position: { x: 0.2, y: 0.3 } });
    const later = placeInsert(project([insert, line("s2"), line("s3")]), "s", 2, "photo", { x: 0.2, y: 0.3 })!;
    expect(later.project.scenes.s!.steps[2]).toMatchObject({ insert: "photo", asset: "a.png", z: 2, position: { x: 0.2, y: 0.3 } });
    expect(placeInsert(project([line("s1")]), "s", 0, "photo", { x: 0, y: 0 })).toBeNull();
  });
});

describe("dropping from the shelf", () => {
  const usual = { x: 0.5, y: 0.92, scale: 1 };
  const background: Step = { type: "background", id: "b1", asset: "day.png" };

  it("changes the background from this moment on", () => {
    const same = dropOnMoment(project([background, line("s2")]), "s", 1, { kind: "background", asset: "night.png" }, usual)!;
    expect(same.project.scenes.s!.steps).toEqual([{ ...background, asset: "night.png" }, line("s2")]);
    const later = dropOnMoment(project([background, line("s2"), line("s3")]), "s", 2, { kind: "background", asset: "night.png" }, usual)!;
    expect(later.project.scenes.s!.steps.map((step) => step.type)).toEqual(["background", "line", "background", "line"]);
    expect(later.project.scenes.s!.steps[0]).toEqual(background);
    expect(later.stepIndex).toBe(3);
  });

  it("brings a character in, or changes the one already there", () => {
    const item = { kind: "character", character: "mars", expression: "proud", asset: "p.png" } as const;
    const added = dropOnMoment(project([line("s1")]), "s", 0, item, usual)!;
    expect(added.project.scenes.s!.steps[0]).toMatchObject({ type: "show", character: "mars", expression: "proud", position: "center" });
    expect(added.stepIndex).toBe(1);
    const changed = dropOnMoment(project([show, line("s2")]), "s", 1, item, usual)!;
    expect(changed.project.scenes.s!.steps).toHaveLength(2);
    expect(changed.project.scenes.s!.steps[0]).toMatchObject({ id: "s1", expression: "proud", position: "center" });
  });

  it("plays a sound just before the line, also when the scene is empty", () => {
    const item = { kind: "sound", asset: "purr.ogg" } as const;
    const edit = dropOnMoment(project([show, line("s2")]), "s", 1, item, usual)!;
    expect(edit.project.scenes.s!.steps.map((step) => step.type)).toEqual(["show", "sound", "line"]);
    expect(edit.stepIndex).toBe(2);
    expect(dropOnMoment(project([]), "s", 0, item, usual)!.project.scenes.s!.steps).toHaveLength(1);
  });

  it("writes new steps in the order they were dropped", () => {
    const character = { kind: "character", character: "mars", expression: "calm", asset: "c.png" } as const;
    const withBackground = dropOnMoment(project([line("s1")]), "s", 0, { kind: "background", asset: "day.png" }, usual)!;
    const both = dropOnMoment(withBackground.project, "s", withBackground.stepIndex, character, usual)!;
    expect(both.project.scenes.s!.steps.map((step) => step.type)).toEqual(["background", "show", "line"]);
    expect(both.stepIndex).toBe(2);
    // The other way round stays the other way round.
    const shown = dropOnMoment(project([line("s1")]), "s", 0, character, usual)!;
    const then = dropOnMoment(shown.project, "s", shown.stepIndex, { kind: "background", asset: "day.png" }, usual)!;
    expect(then.project.scenes.s!.steps.map((step) => step.type)).toEqual(["show", "background", "line"]);
    // A later moment: after its own setup, never into the earlier moment.
    const later = dropOnMoment(project([line("s1"), show, line("s3")]), "s", 2, { kind: "background", asset: "x.png" }, usual)!;
    expect(later.project.scenes.s!.steps.map((step) => step.type)).toEqual(["line", "show", "background", "line"]);
    expect(later.stepIndex).toBe(3);
  });

  it("puts a picture on as the background or as a character, in one edit", () => {
    const base = { ...project([line("s1")]), characters: {} } as Project;
    const asBackground = dropOnMoment(base, "s", 0, { kind: "picture", asset: "a/park.jpg", use: "background" }, usual)!;
    expect(asBackground.project.scenes.s!.steps[0]).toMatchObject({ type: "background", asset: "a/park.jpg" });
    expect(asBackground.project.characters).toEqual({});

    const here = { x: 0.3, y: 0.95, scale: 1 };
    const asCharacter = dropOnMoment(base, "s", 0, { kind: "picture", asset: "a/anna_neutral.png", use: "character" }, here)!;
    expect(asCharacter.project.characters.anna).toEqual({
      id: "anna", display_name: "Anna", expressions: { neutral: "a/anna_neutral.png" },
    });
    expect(asCharacter.project.scenes.s!.steps[0]).toMatchObject({
      type: "show", character: "anna", expression: "neutral", position: { x: 0.3, y: 0.95 },
    });

    // The same picture again: the same character, no second one.
    const again = dropOnMoment(asCharacter.project, "s", asCharacter.stepIndex, { kind: "picture", asset: "a/anna_neutral.png", use: "character" }, usual)!;
    expect(Object.keys(again.project.characters)).toEqual(["anna"]);
  });

  it("selects what was just added, so the stage shows it (#uigudbxq)", () => {
    const character = (id: string) => ({ kind: "character", character: id, expression: "calm", asset: `${id}.png` }) as const;
    const added = (steps: Step[], index: number, id: string) => {
      const edit = dropOnMoment(project(steps), "s", index, character(id), usual)!;
      return { edit, steps: edit.project.scenes.s!.steps };
    };
    // An empty scene, step by step.
    const first = dropOnMoment(project([]), "s", 0, { kind: "background", asset: "day.png" }, usual)!;
    expect(first.stepIndex).toBe(0);
    const mira = added(first.project.scenes.s!.steps, first.stepIndex, "mira");
    expect(mira.steps[mira.edit.stepIndex]).toMatchObject({ type: "show", character: "mira" });
    const anna = added(mira.steps, mira.edit.stepIndex, "anna");
    expect(anna.steps[anna.edit.stepIndex]).toMatchObject({ type: "show", character: "anna" });
    // A moment with a line: on its line, and on an earlier step of it.
    const onLine = added([background, line("s2")], 1, "mira");
    expect(onLine.steps[onLine.edit.stepIndex]).toEqual(line("s2"));
    const onEarlier = added([background, line("s2")], 0, "mira");
    expect(onEarlier.steps[onEarlier.edit.stepIndex]).toMatchObject({ type: "show", character: "mira" });
  });

  it("finds where a moment's setup ends", () => {
    const steps = [line("a"), show, line("c")];
    expect(setupEnd(steps, { start: 1, end: 2 })).toBe(2);
    expect(setupEnd([line("a"), show], { start: 1, end: 1 })).toBe(2);
    expect(setupEnd([], undefined)).toBe(0);
  });

  it("reads the place a character has at a step", () => {
    const steps = [show, line("s2"), { ...show, id: "s3", position: { x: 0.4, y: 1 }, scale: 1 } as Step];
    expect(placementAt(project(steps), "s", 1, "mars")).toEqual({ x: 0.18, y: 0.92, scale: 2 });
    expect(placementAt(project(steps), "s", 2, "mars")).toEqual({ x: 0.4, y: 1, scale: 1 });
    expect(placementAt(project(steps), "s", 2, "anna")).toBeNull();
  });
});

describe("adding a character without pointing at a place (#earapi65)", () => {
  const enter = (character: string, position: unknown, more: object = {}): Step =>
    ({ type: "show", id: `in-${character}`, character, expression: "calm", position, ...more }) as Step;
  const hide = (character: string): Step => ({ type: "hide", id: `out-${character}`, character }) as Step;
  const at = (steps: Step[], index: number, character = "new") => placeWithoutPointing(project(steps), "s", index, character);

  it("takes a free usual place with the usual height and size", () => {
    expect(at([], 0)).toEqual({ x: 0.5, y: 0.92, scale: 1 });
    expect(at([enter("a", "center"), line("l")], 1)).toEqual({ x: 0.82, y: 0.92, scale: 1 });
    expect(at([enter("a", "right"), line("l")], 1).x).toBe(0.5);
    expect(at([enter("a", "center"), enter("b", "right"), line("l")], 2).x).toBe(0.18);
    expect(at([enter("a", "center"), enter("b", "right"), enter("c", "left"), line("l")], 3).x).toBe(0.5);
  });

  it("counts where they stand now: moved, hidden, placed by hand", () => {
    expect(at([enter("a", "center"), line("l"), enter("a", "left"), line("m")], 3).x).toBe(0.5);
    expect(at([enter("a", "center"), line("l"), hide("a"), line("m")], 3).x).toBe(0.5);
    // Height and size don't matter, only how near the column is.
    expect(at([enter("a", { x: 0.45, y: 1.3 }, { scale: 2 }), line("l")], 1).x).toBe(0.82);
    expect(at([enter("a", { x: 0.33 }), line("l")], 1).x).toBe(0.5);
  });

  it("sees who comes in later in the same moment, not in the next one", () => {
    const steps = [enter("a", "right"), enter("b", "center"), line("l"), enter("c", "left"), line("m")];
    expect(at(steps, 0).x).toBe(0.18);
  });

  it("leaves a character who is on the stage where it is, with its size", () => {
    const steps = [enter("a", "center"), enter("b", { x: 0.7, y: 1 }, { scale: 1.4 }), line("l"), line("m")];
    expect(at(steps, 3, "b")).toEqual({ x: 0.7, y: 1, scale: 1.4 });
    expect(at(steps, 0, "b")).toEqual({ x: 0.7, y: 1, scale: 1.4 });
    // Gone and back: a new entrance.
    expect(at([...steps, hide("b"), line("n")], 5, "b")).toEqual({ x: 0.82, y: 0.92, scale: 1 });
  });

  it("counts those who came over from the scenes leading in", () => {
    const lead = (steps: Step[]) => ({ id: "x", title: "X", steps, exit: { type: "end" } });
    const both = {
      scenes: {
        first: lead([enter("a", "center"), enter("b", "right"), line("l")]),
        second: lead([hide("b"), line("m")]),
        s: lead([line("n"), hide("a"), line("o")]),
      },
    } as unknown as Project;
    const chain = ["first", "second"];
    expect(placeWithoutPointing(both, "s", 0, "new", chain).x).toBe(0.82);
    expect(placeWithoutPointing(both, "s", 0, "a", chain).x).toBe(0.5);
    expect(placeWithoutPointing(both, "s", 2, "new", chain).x).toBe(0.5);
    // A player that opens every scene on a clean stage.
    expect(placeWithoutPointing(both, "s", 0, "new").x).toBe(0.5);
  });

  it("keeps the layers when the expression changes in the moment that shows the character", () => {
    const steps = [enter("a", "right", { scale: 1.2 }), enter("b", "center"), line("l")];
    const item = { kind: "character", character: "a", expression: "happy", asset: "a.png" } as const;
    const edit = dropOnMoment(project(steps), "s", 2, item, at(steps, 2, "a"))!;
    expect(edit.project.scenes.s!.steps).toEqual([{ ...steps[0], expression: "happy" }, ...steps.slice(1)]);
  });
});

describe("answer buttons when conditions hide answers (#pgk9hyws)", () => {
  const rect = { x: 0.2, y: 0.3, w: 0.6, h: 0.1 };
  /** The buttons a player draws for the answers with these numbers. */
  const drawn = (shown: number[], field: (index: number) => string | undefined): VisualElementHit[] => [
    { id: "game.choices", source: "theme", rect },
    ...shown.map((index, place) => ({ id: `game.choice.${place}`, source: "theme" as const, child_of: "game.choices", rect, field: field(index) })),
  ];
  const homes = {
    step: (index: number) => `options[${index}].label`,
    "scene end": (index: number) => `exit.options[${index}].text`,
  };
  const answersOf = (hits: VisualElementHit[]) =>
    answerHits(hits).flatMap((hit) => {
      const target = storyTarget(hit);
      return target?.kind === "answer" ? [[target.index, hit.answer_place]] : [];
    });

  for (const [home, field] of Object.entries(homes)) {
    it(`${home}: each button is the answer its field names, and keeps its place`, () => {
      expect(answersOf(drawn([0, 1, 2], field))).toEqual([[0, 0], [1, 1], [2, 2]]);
      expect(answersOf(drawn([1, 2], field))).toEqual([[1, 0], [2, 1]]);
      expect(answersOf(drawn([0, 2], field))).toEqual([[0, 0], [2, 1]]);
      expect(answersOf(drawn([2], field))).toEqual([[2, 0]]);
    });
  }

  it("a button without a readable field is not an answer, whatever its id says", () => {
    expect(answersOf(drawn([0, 1], () => undefined))).toEqual([]);
    expect(answersOf(drawn([0, 1], () => "options[].label"))).toEqual([]);
    expect(answersOf(drawn([0, 1], (index) => (index === 0 ? undefined : homes.step(index))))).toEqual([[1, 1]]);
  });

  it("leaves everything else as the player reported it", () => {
    expect(answerHits(hits)).toEqual(hits);
    expect(answerHits(drawn([], homes.step)).map((hit) => hit.id)).toEqual(["game.choices"]);
  });
});

describe("characters who stayed from the scene before (#wwv3udgy)", () => {
  const show = (id: string, character: string) => ({ type: "show", id, character, expression: "neutral", position: "center" });
  const hide = (id: string, character: string) => ({ type: "hide", id, character });
  const line = (id: string) => ({ type: "line", id, text: "x" });
  const project = {
    meta: { start_scene: "a", variables: [] }, characters: {},
    scenes: {
      a: { id: "a", title: "A", steps: [show("a1", "mira"), show("a2", "anna"), { type: "jump", id: "j", to: "b", when: { all: [] } }, hide("a3", "mira")], exit: { type: "end" } },
      b: { id: "b", title: "B", steps: [line("b1"), show("b2", "anna"), line("b3")], exit: { type: "end" } },
    },
  } as never as Parameters<typeof carriedCharacters>[0];

  it("are those on the stage at the moment of leaving whom this scene has not shown itself", () => {
    expect(carriedCharacters(project, "b", 0, ["a:j"])).toEqual(["mira", "anna"]);
    expect(carriedCharacters(project, "b", 2, ["a:j"])).toEqual(["mira"]);
    expect(carriedCharacters(project, "b", 0, ["a"])).toEqual(["anna"]);
    expect(carriedCharacters(project, "b", 0, [])).toEqual([]);
  });

  it("a new one takes a place that is free at the moment of leaving", () => {
    const one = structuredClone(project) as any;
    one.scenes.a.steps.splice(1, 1);
    expect(placeWithoutPointing(one, "b", 0, "leo", ["a:j"]).x).not.toBe(0.5);
    expect(placeWithoutPointing(one, "b", 0, "leo", ["a"]).x).toBe(0.5);
  });

  it("Remove from the stage adds a leaving step first and keeps the moment selected", () => {
    const edit = removeCarried(project, "b", 2, "mira")!;
    expect(edit.project.scenes.b.steps[0]).toMatchObject({ type: "hide", character: "mira" });
    expect(edit.project.scenes.b.steps[edit.stepIndex].id).toBe("b3");
    expect(carriedCharacters(edit.project, "b", edit.stepIndex, ["a:j"])).toEqual([]);
    expect(project.scenes.b.steps).toHaveLength(3);
  });
});
