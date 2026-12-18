import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  characterForPicture,
  characterIdFor,
  chosenUse,
  guessPictureUse,
  nameFromFile,
  shapeOfPixels,
  type PictureShape,
} from "./pictureUse";

/** Size and edge transparency of a PNG (8-bit) or a JPEG, without a library. */
function shapeOfFile(path: string): PictureShape {
  const data = readFileSync(path);
  if (data[0] === 0xff && data[1] === 0xd8) {
    for (let at = 2; at < data.length; ) {
      const marker = data[at + 1];
      const length = data.readUInt16BE(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7), clearEdge: 0 };
      }
      at += 2 + length;
    }
    throw new Error(`no JPEG size in ${path}`);
  }
  let at = 8;
  let width = 0;
  let height = 0;
  let type = 0;
  let palette: Buffer | null = null;
  let clear: Buffer | null = null;
  const idat: Buffer[] = [];
  while (at < data.length) {
    const length = data.readUInt32BE(at);
    const kind = data.toString("ascii", at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      expect(body[8]).toBe(8);
      type = body[9];
    } else if (kind === "PLTE") palette = body;
    else if (kind === "tRNS") clear = body;
    else if (kind === "IDAT") idat.push(body);
    at += 12 + length;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]!;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const value = raw[y * (stride + 1) + 1 + x];
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const corner = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      const paeth = () => {
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        return a <= b && a <= c ? left : b <= c ? up : corner;
      };
      const add = [0, left, up, (left + up) >> 1, paeth()][filter];
      pixels[y * stride + x] = (value + add) & 0xff;
    }
  }
  const alpha = (x: number, y: number) => {
    const i = y * stride + x * channels;
    if (type === 6) return pixels[i + 3];
    if (type === 4) return pixels[i + 1];
    if (type === 3) return clear && pixels[i] < clear.length ? clear[pixels[i]] : 255;
    return 255;
  };
  void palette;
  return shapeOfPixels(width, height, alpha);
}

const ROOT = join(__dirname, "../../../../examples");
const STAGE = 16 / 9;

describe("guessing what a picture is for", () => {
  for (const example of ["demo", "last-sunbeam"]) {
    it(`guesses every picture of ${example}`, () => {
      const folder = join(ROOT, example, "assets/images");
      const files = readdirSync(folder).filter((name) => /\.(png|jpe?g)$/i.test(name) && !name.startsWith("theme_"));
      expect(files.length).toBeGreaterThan(3);
      for (const name of files) {
        const expected = name.startsWith("bg_") ? "background" : "character";
        expect([name, guessPictureUse(shapeOfFile(join(folder, name)), STAGE)]).toEqual([name, expected]);
      }
    });
  }

  it("a cut-out is a character, a full frame is a background, a narrow picture is a character", () => {
    expect(guessPictureUse({ width: 1920, height: 1080, clearEdge: 0 }, STAGE)).toBe("background");
    expect(guessPictureUse({ width: 1920, height: 1080, clearEdge: 0.6 }, STAGE)).toBe("character");
    expect(guessPictureUse({ width: 600, height: 1000, clearEdge: 0 }, STAGE)).toBe("character");
    expect(guessPictureUse(null, STAGE)).toBe("background");
  });

  it("Shift takes the other one", () => {
    expect(chosenUse("background", true)).toBe("character");
    expect(chosenUse("character", true)).toBe("background");
    expect(chosenUse("character", false)).toBe("character");
  });

  it("reads see-through edges", () => {
    const ring = shapeOfPixels(10, 10, (x, y) => (x === 0 || y === 0 || x === 9 || y === 9 ? 0 : 255));
    expect(ring.clearEdge).toBe(1);
    expect(shapeOfPixels(10, 10, () => 255).clearEdge).toBe(0);
  });
});

describe("a character from a picture", () => {
  const project = {
    characters: {
      anna: { id: "anna", display_name: "Anna", expressions: { neutral: "assets/images/anna_neutral.png" } },
      anna_smile: { id: "anna_smile", display_name: "x", expressions: {} },
    },
  };

  it("takes the name from the whole file name", () => {
    expect(nameFromFile("assets/images/anna_neutral.png")).toBe("Anna neutral");
    expect(nameFromFile("pics/Mars-Proud.webp")).toBe("Mars Proud");
    expect(nameFromFile("x/_.png")).toBe("Character");
  });

  it("makes a free id the project accepts", () => {
    expect(characterIdFor(project, "a/mira_neutral.png")).toBe("mira_neutral");
    expect(characterIdFor(project, "a/anna_smile.png")).toBe("anna_smile_2");
    expect(characterIdFor(project, "a/2 Cats.png")).toBe("c_2_cats");
    expect(characterIdFor(project, "a/Котик.png")).toBe("character");
    expect(characterIdFor(project, "a/Котик.png")).toMatch(/^[a-z0-9_]+$/);
  });

  it("reuses the character who already wears the picture", () => {
    expect(characterForPicture(project, "assets/images/anna_neutral.png")).toEqual({ character: "anna", expression: "neutral", created: null });
    expect(characterForPicture(project, "assets/images/mira_neutral.png")).toEqual({
      character: "mira_neutral",
      expression: "neutral",
      created: { id: "mira_neutral", display_name: "Mira neutral", expressions: { neutral: "assets/images/mira_neutral.png" } },
    });
  });
});
