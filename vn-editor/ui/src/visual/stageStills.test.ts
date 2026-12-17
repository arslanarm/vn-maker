import { describe, expect, it } from "vitest";
import { StageStills } from "./stageStills";

/** A player whose picture is the moment's content. */
function fakePlayer(content: Record<string, string>) {
  const log: string[] = [];
  let active = 0;
  let maxActive = 0;
  const still = async ({ step, have }: { step: string; have?: string }) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await Promise.resolve();
    active -= 1;
    const key = content[step];
    if (!key) return null;
    log.push(have === key ? `${step} unchanged` : `${step} sent`);
    return { key, bytes: have === key ? null : new TextEncoder().encode(key).buffer as ArrayBuffer };
  };
  return { log, still, max: () => maxActive };
}
const read = (bytes: ArrayBuffer | null) => bytes && new TextDecoder().decode(bytes);

describe("moment stills", () => {
  it("asks for one at a time and joins equal waiting requests", async () => {
    const player = fakePlayer({ a: "A", b: "B" });
    const stills = new StageStills(player);
    const all = await Promise.all(["a", "b", "b"].map((step) => stills.get({ scene: "s", step })));
    expect(all.map(read)).toEqual(["A", "B", "B"]);
    expect(player.max()).toBe(1);
    expect(player.log).toEqual(["a sent", "b sent"]);
  });

  it("gets only changed content again", async () => {
    const content: Record<string, string> = { a: "A", b: "B" };
    const player = fakePlayer(content);
    const stills = new StageStills(player);
    await stills.get({ scene: "s", step: "a" });
    await stills.get({ scene: "s", step: "b" });
    content.b = "B2";
    expect(read(await stills.get({ scene: "s", step: "a" }))).toBe("A");
    expect(read(await stills.get({ scene: "s", step: "b" }))).toBe("B2");
    expect(player.log).toEqual(["a sent", "b sent", "a unchanged", "b sent"]);
  });

  it("goes on after a moment that cannot be drawn", async () => {
    const stills = new StageStills(fakePlayer({ a: "A" }));
    const [gone, a] = await Promise.all([
      stills.get({ scene: "s", step: "gone" }),
      stills.get({ scene: "s", step: "a" }),
    ]);
    expect([gone, read(a)]).toEqual([null, "A"]);
  });
});
