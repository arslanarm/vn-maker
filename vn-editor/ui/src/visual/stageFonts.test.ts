import { describe, expect, it } from "vitest";
import { MAX_STAGE_FONT_BYTES, STAGE_FALLBACK_FONT, StageFonts, type RegisterFace } from "./stageFonts";

const faces = { regular: "assets/r.ttf", bold: "assets/b.ttf", italic: null, bold_italic: null };

function setup(content: Record<string, { hash: string; size?: number }>) {
  const sent: string[] = [];
  const client = {
    font: async (file: string, have?: string) => {
      const font = content[file];
      if (!font) return null;
      if (have === font.hash) return { hash: font.hash, bytes: null };
      sent.push(`${file} ${font.hash}`);
      return { hash: font.hash, bytes: new ArrayBuffer(font.size ?? 4) };
    },
  };
  const page: string[] = [];
  const register: RegisterFace = async (family, _bytes, { weight, style }) => {
    const face = `${family} ${weight} ${style}`;
    page.push(face);
    return () => page.splice(page.indexOf(face), 1);
  };
  return { client, sent, page, fonts: new StageFonts(register) };
}

describe("stage fonts", () => {
  it("gets each font once and keeps it across preview reloads", async () => {
    const { client, sent, page, fonts } = setup({ "assets/r.ttf": { hash: "1" }, "assets/b.ttf": { hash: "2" } });
    const first = await fonts.family(client, faces);
    const reloaded = { font: client.font };
    expect(await fonts.family(reloaded, faces)).toBe(first);
    expect(sent).toEqual(["assets/r.ttf 1", "assets/b.ttf 2"]);
    expect(page).toEqual(["vn-stage-1 400 normal", "vn-stage-1 700 normal"]);
    expect(first).toBe(`vn-stage-1, ${STAGE_FALLBACK_FONT}`);
  });

  it("replaces a font whose file changed under the same name", async () => {
    const content = { "assets/r.ttf": { hash: "1" }, "assets/b.ttf": { hash: "2" } };
    const { client, sent, page, fonts } = setup(content);
    const before = await fonts.family(client, faces);
    content["assets/r.ttf"] = { hash: "9" };
    expect(await fonts.family(client, faces)).not.toBe(before);
    expect(sent).toEqual(["assets/r.ttf 1", "assets/b.ttf 2", "assets/r.ttf 9"]);
    expect(page).toEqual(["vn-stage-2 400 normal", "vn-stage-2 700 normal"]);
  });

  it("lists the fonts the player takes missing letters from after the game's own", async () => {
    const content = { "assets/r.ttf": { hash: "1" }, "assets/g.otf": { hash: "2" }, "assets/l.ttf": { hash: "3" } };
    const { client, page, fonts } = setup(content);
    const more = { ...faces, bold: null, fallbacks: ["assets/g.otf", "assets/lost.ttf", "assets/l.ttf"] };
    expect(await fonts.family(client, more)).toBe(`vn-stage-1, vn-stage-1-0, vn-stage-1-2, ${STAGE_FALLBACK_FONT}`);
    expect(page).toEqual(["vn-stage-1 400 normal", "vn-stage-1-0 400 normal", "vn-stage-1-2 400 normal"]);
    // A new letter in the line changes the packed font, not its name.
    content["assets/l.ttf"] = { hash: "9" };
    expect(await fonts.family(client, more)).toContain("vn-stage-2-2");
    expect(page).toEqual(["vn-stage-2 400 normal", "vn-stage-2-0 400 normal", "vn-stage-2-2 400 normal"]);
  });

  it("asks once more when the player did not answer in time", async () => {
    const { client, page, fonts } = setup({ "assets/r.ttf": { hash: "1" } });
    const asked: string[] = [];
    let late = true;
    const slow = {
      font: async (file: string, have?: string) => {
        asked.push(file);
        // The first request for the regular face runs out of time.
        if (file === "assets/r.ttf" && late) {
          late = false;
          return null;
        }
        return client.font(file, have);
      },
    };
    expect(await fonts.family(slow, { ...faces, bold: null })).toBe(`vn-stage-1, ${STAGE_FALLBACK_FONT}`);
    expect(asked).toEqual(["assets/r.ttf", "assets/r.ttf"]);
    expect(page).toEqual(["vn-stage-1 400 normal"]);
  });

  it("falls back to the editor's UI font for a too large, missing or broken font", async () => {
    const large = setup({ "assets/r.ttf": { hash: "1", size: MAX_STAGE_FONT_BYTES + 1 } });
    expect(await large.fonts.family(large.client, faces)).toBe(STAGE_FALLBACK_FONT);
    expect(large.page).toEqual([]);
    const missing = setup({});
    expect(await missing.fonts.family(missing.client, faces)).toBe(STAGE_FALLBACK_FONT);
    const { client } = setup({ "assets/r.ttf": { hash: "1" } });
    const broken = new StageFonts(async () => {
      throw new Error("not a font");
    });
    expect(await broken.family(client, faces)).toBe(STAGE_FALLBACK_FONT);
  });
});
