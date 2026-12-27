import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  characterForPicture,
  characterIdFor,
  expressionFromFile,
  chosenUse,
  guessPictureUse,
  pictureName,
  siblingPictures,
  splitPictureName,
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
const pictures = (...files: string[]) => files.map((file) => ({ path: `a/${file}`, kind: "image" as const, bytes: 1 }));
const nobody = { characters: {} };
/** The character made from `file` with only these pictures in the Library. */
const madeFrom = (file: string, ...others: string[]) => characterForPicture(nobody, `a/${file}`, pictures(file, ...others)).created!;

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

  it("makes a free id the project accepts", () => {
    expect(characterIdFor(project, "mira")).toBe("mira");
    expect(characterIdFor(project, "anna")).toBe("anna_2");
    expect(characterIdFor(project, "2 Cats")).toBe("c_2_cats");
    expect(characterIdFor(project, "Котик")).toBe("character");
  });

  it("splits the name only for a set of pictures or a plain mood", () => {
    const name = (file: string, ...others: string[]) => {
      const { display_name, expressions } = madeFrom(file, ...others);
      return [display_name, ...Object.keys(expressions)];
    };
    expect(name("old_man.png")).toEqual(["Old man", "neutral"]);
    expect(name("school_girl.png")).toEqual(["School girl", "neutral"]);
    expect(name("old_man.png", "old_smile.png")).toEqual(["Old", "man"]);
    expect(name("mira_neutral.png")).toEqual(["Mira", "neutral"]);
    expect(name("mira_Default.png")).toEqual(["Mira", "default"]);
    expect(name("mira_neutral.png", "mira-sad.png")).toEqual(["Mira", "neutral"]);
    expect(name("mira_happy.png", "Mira-Sad.png")).toEqual(["Mira", "happy"]);
    // A picture without a mood, or of someone else, makes no set.
    expect(name("mira_happy.png", "mira.png", "mira_2.png", "miranda_sad.png")).toEqual(["Mira happy", "neutral"]);
    expect(name("Мира_улыбка.png", "Мира_грусть.png")).toEqual(["Мира", "ulybka"]);
    expect(name("_.png")).toEqual(["Character", "neutral"]);
  });

  it("gives the whole file name when the short name is taken", () => {
    const library = pictures("mira_neutral.png", "mira_smile.png", "mira_sad.png");
    // Two files dropped together: the first is Mira.
    const first = characterForPicture(nobody, "a/mira_neutral.png", library).created!;
    const second = characterForPicture({ characters: { [first.id]: first } }, "a/mira_smile.png", library).created!;
    expect([first.display_name, second.display_name]).toEqual(["Mira", "Mira smile"]);
    expect(second).toEqual({ id: "mira_smile", display_name: "Mira smile", expressions: { smile: "a/mira_smile.png" } });
    const known = { characters: { m: { id: "m", display_name: "mira", expressions: {} } } };
    expect(characterForPicture(known, "a/mira_sad.png", library).created?.display_name).toBe("Mira sad");
  });

  it("reuses the character who already wears the picture", () => {
    expect(characterForPicture(project, "assets/images/anna_neutral.png", [])).toEqual({ character: "anna", expression: "neutral", created: null });
    expect(characterForPicture(project, "assets/images/mira_neutral.png", [])).toEqual({
      character: "mira",
      expression: "neutral",
      created: { id: "mira", display_name: "Mira", expressions: { neutral: "assets/images/mira_neutral.png" } },
    });
  });
});

describe("name and mood in a picture's file name", () => {
  it("splits at the last separator, and only when both sides are words", () => {
    const cases: Array<[string, string, string | null]> = [
      ["mira_neutral.png", "mira", "neutral"],
      ["anna_school_smile.png", "anna_school", "smile"],
      ["mira-smile.png", "mira", "smile"],
      ["Mira smile.png", "Mira", "smile"],
      ["Мира_улыбка.png", "Мира", "улыбка"],
      ["анна_в_школе_грусть.webp", "анна_в_школе", "грусть"],
      ["mira.png", "mira", null],
      ["mira_.png", "mira_", null],
      ["mira_2.png", "mira_2", null],
      ["mira (1).png", "mira (1)", null],
      ["_smile.png", "_smile", null],
      ["2_smile.png", "2_smile", null],
      ["mira__smile.png", "mira", "smile"],
    ];
    for (const [file, who, mood] of cases) {
      expect(splitPictureName(`assets/images/${file}`), file).toEqual({ who, mood });
    }
  });

  it("names the expression after the mood", () => {
    const library = pictures("mira_Smile.png", "mira_sad.png", "Мира_улыбка.png", "Мира_грусть.png", "mira.png", "mira_2.png", "surprised.png", "old_man.png");
    expect(pictureName("a/mira_Smile.png", library)).toEqual({ who: "mira", mood: "Smile" });
    expect(expressionFromFile("a/mira_Smile.png", library)).toBe("smile");
    expect(expressionFromFile("a/Мира_улыбка.png", library)).toBe("ulybka");
    expect(expressionFromFile("a/mira.png", library)).toBe("neutral");
    expect(expressionFromFile("a/mira_2.png", library)).toBe("neutral");
    expect(expressionFromFile("a/surprised.png", library, "surprised")).toBe("surprised");
    expect(expressionFromFile("a/old_man.png", library, "old_man")).toBe("old_man");
  });

  it("offers the other moods of the same name, but none that a character wears", () => {
    const assets = ["mira_neutral.png", "mira_smile.png", "Mira-Sad.png", "mira_2.png", "mira.png", "mira_school_smile.png", "miranda_smile.png", "mira_smile.webp", "mira_worn.png"]
      .map((file) => ({ path: `assets/images/${file}`, kind: "image" as const, bytes: 1 }));
    const project = { characters: { other: { id: "other", display_name: "Other", expressions: { neutral: "assets/images/mira_worn.png" } } } };
    const offered = siblingPictures(project, [...assets, { path: "assets/audio/mira_laugh.ogg", kind: "audio" as const, bytes: 1 }], "assets/images/mira_neutral.png");
    expect(offered.map(({ asset, expression }) => [asset.split("/").pop(), expression]).sort()).toEqual([
      ["Mira-Sad.png", "sad"], ["mira_smile.png", "smile"], ["mira_smile.webp", "smile_2"],
    ]);
    expect(siblingPictures(project, assets, "assets/images/mira.png")).toEqual([]);
  });
});
