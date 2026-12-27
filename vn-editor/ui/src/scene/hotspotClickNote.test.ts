import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import { hotspotClickNote, isHotspotVisit, visitedZone, type ZoneLike, type ZonesStepLike } from "./hotspotClickNote";

afterEach(() => setCurrentLocale("en"));

const titles: Record<string, string> = { talk: "Talking with Anna", hall: "Hallway" };
const title = (id: string) => titles[id] ?? id;
const manual: ZonesStepLike = { type: "hotspots", complete: "manual" };
const allRequired: ZonesStepLike = { type: "hotspots", complete: "all_required" };
const done = { step_complete: true, required_left: 0 };
const notDone = (left: number) => ({ step_complete: false, required_left: left });
const line = { type: "line" };

function both(zone: ZoneLike, step: ZonesStepLike, visit: { step_complete: boolean; required_left: number }) {
  setCurrentLocale("en");
  const en = hotspotClickNote(zone, step, visit, title);
  setCurrentLocale("ru");
  const ru = hotspotClickNote(zone, step, visit, title);
  return { en, ru };
}

describe("hotspotClickNote (#zaukrwkt)", () => {
  it("goto names the scene as the editor does", () => {
    expect(both({ id: "door", then: { goto: "talk" } }, manual, done)).toEqual({
      en: "In the game: goes to “Talking with Anna”",
      ru: "В игре: переход к «Talking with Anna»",
    });
  });

  it("effects, then the action — one line; a goto leaves the zones, so once is left out", () => {
    const zone: ZoneLike = { id: "key", effects: [{ variable: "key", value: true }], then: { goto: "hall" }, once: true };
    expect(both(zone, manual, done)).toEqual({
      en: "In the game: “key” becomes yes, then goes to “Hallway”",
      ru: "В игре: «key» станет да, затем переход к «Hallway»",
    });
  });

  it("once is said only while the player stays on the zones", () => {
    const zone: ZoneLike = { id: "a", effects: [{ variable: "seen", value: true }], then: "continue", once: true };
    expect(both(zone, allRequired, notDone(2))).toEqual({
      en: "In the game: “seen” becomes yes, then done, required hotspots left: 2, the hotspot disappears",
      ru: "В игре: «seen» станет да, затем зона пройдена, осталось обязательных: 2, зона исчезнет",
    });
  });

  it("one or two effects show their values; three or more are counted", () => {
    const two: ZoneLike = { id: "a", effects: [{ variable: "flag", value: false }, { variable: "score", value: 3 }], then: { goto: "talk" } };
    expect(both(two, manual, done)).toEqual({
      en: "In the game: “flag” becomes no, “score” becomes 3, then goes to “Talking with Anna”",
      ru: "В игре: «flag» станет нет, «score» станет 3, затем переход к «Talking with Anna»",
    });
    const named: ZoneLike = { id: "a", effects: [{ variable: "mood", value: "calm" }], then: { goto: "talk" } };
    expect(both(named, manual, done).ru).toBe("В игре: «mood» станет «calm», затем переход к «Talking with Anna»");
    expect(hotspotClickNote(named, manual, done, title, () => "Настроение")).toContain("«Настроение» станет «calm»");
    expect(both(named, manual, done).en).toBe("In the game: “mood” becomes “calm”, then goes to “Talking with Anna”");
    const effects = (count: number) => Array.from({ length: count }, (_, i) => ({ variable: `v${i}`, value: i }));
    expect(both({ id: "a", effects: effects(3), then: { goto: "talk" } }, manual, done)).toEqual({
      en: "In the game: changes 3 variables, then goes to “Talking with Anna”",
      ru: "В игре: меняет 3 переменные, затем переход к «Talking with Anna»",
    });
    expect(both({ id: "a", effects: effects(5), then: { goto: "talk" } }, manual, done).ru).toBe("В игре: меняет 5 переменных, затем переход к «Talking with Anna»");
    expect(both({ id: "a", effects: effects(21), then: { goto: "talk" } }, manual, done).ru).toBe("В игре: меняет 21 переменную, затем переход к «Talking with Anna»");
  });

  it("continue (or no action) that completes the step: the story continues, once is left out", () => {
    for (const then of ["continue", null, undefined] as const) {
      expect(both({ id: "a", then, once: true }, manual, done)).toEqual({
        en: "In the game: the story continues",
        ru: "В игре: история идёт дальше",
      });
    }
  });

  it("a step still waiting: required zones left, or other zones", () => {
    expect(both({ id: "a", required: true } as ZoneLike, allRequired, notDone(1))).toEqual({
      en: "In the game: done, required hotspots left: 1",
      ru: "В игре: зона пройдена, осталось обязательных: 1",
    });
    expect(both({ id: "a", once: true }, allRequired, notDone(0))).toEqual({
      en: "In the game: done, the story waits for other hotspots, the hotspot disappears",
      ru: "В игре: зона пройдена, история ждёт другие зоны, зона исчезнет",
    });
  });

  it("examine counts lines, or steps when not all of them are lines", () => {
    const examine = (steps: { type: string }[]): ZoneLike => ({ id: "a", then: { examine: { steps } } });
    expect(both(examine([line]), manual, done)).toEqual({
      en: "In the game: shows 1 line, then back to the hotspots",
      ru: "В игре: показывает 1 реплику, потом снова зоны",
    });
    expect(both(examine([line, line, line]), manual, done).ru).toBe("В игре: показывает 3 реплики, потом снова зоны");
    expect(both(examine(Array(5).fill(line)), manual, done)).toEqual({
      en: "In the game: shows 5 lines, then back to the hotspots",
      ru: "В игре: показывает 5 реплик, потом снова зоны",
    });
    const mixed = [line, { type: "camera" }];
    expect(both(examine(mixed), manual, done)).toEqual({
      en: "In the game: shows 2 steps, then back to the hotspots",
      ru: "В игре: показывает 2 шага, потом снова зоны",
    });
    expect(both(examine([{ type: "camera" }]), manual, done).ru).toBe("В игре: показывает 1 шаг, потом снова зоны");
    expect(both(examine(Array(5).fill({ type: "camera" })), manual, done).ru).toBe("В игре: показывает 5 шагов, потом снова зоны");
  });

  it("examine on the last required zone moves the story on, so once is left out", () => {
    const zone: ZoneLike = { id: "a", then: { examine: { steps: [line, line] } }, once: true };
    expect(both(zone, allRequired, done)).toEqual({
      en: "In the game: shows 2 lines, then the story continues",
      ru: "В игре: показывает 2 реплики, потом история идёт дальше",
    });
    // Still zones left: back to them, and the zone disappears.
    expect(both(zone, allRequired, notDone(1)).en).toBe("In the game: shows 2 lines, then back to the hotspots, the hotspot disappears");
  });
});

describe("the player's report of a zone click", () => {
  const visit = { type: "vn-preview-hotspot-visit", scene: "rooftop", step: 2, hotspot_id: "door", step_complete: false, required_left: 1 };

  it("is checked before use", () => {
    expect(isHotspotVisit(visit)).toBe(true);
    expect(isHotspotVisit({ ...visit, view_id: "side" })).toBe(true);
    expect(isHotspotVisit({ ...visit, type: "vn-debug-state" })).toBe(false);
    expect(isHotspotVisit({ ...visit, required_left: "1" })).toBe(false);
    expect(isHotspotVisit(null)).toBe(false);
  });

  it("finds the zone in the view the player showed", () => {
    const step: ZonesStepLike = {
      type: "hotspots",
      views: [{ id: "front", hotspots: [{ id: "door" }] }, { id: "side", hotspots: [{ id: "door", once: true }] }],
    };
    expect(visitedZone(step, { ...visit, view_id: "side" })).toEqual({ id: "door", once: true });
    expect(visitedZone({ type: "hotspots", hotspots: [{ id: "door" }] }, visit)).toEqual({ id: "door" });
    expect(visitedZone({ type: "hotspots", hotspots: [{ id: "sign" }] }, visit)).toBeNull();
    expect(visitedZone({ type: "line" }, visit)).toBeNull();
    expect(visitedZone(undefined, visit)).toBeNull();
  });
});
