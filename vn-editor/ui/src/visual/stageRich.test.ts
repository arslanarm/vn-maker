import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync, parse_rich_text } from "../wasm/vn_core_wasm.js";
import type { RichText } from "../rich/rich-text";
import {
  applyStyle,
  letterOffset,
  parseLine,
  replaceText,
  retype,
  runsOf,
  setWait,
  sourceOffset,
  splitLine,
  styleIn,
  textEdit,
  toggleFlag,
  writeLine,
} from "./stageRich";

const doc = (source: string) => {
  const parsed = parseLine(source);
  if (!parsed) throw new Error(`not a stage line: ${source}`);
  return parsed;
};

describe("parseLine and writeLine", () => {
  it("reads letters, formatting and pauses", () => {
    const line = doc("Hi {b}there{/b}{w=0.5} {color=#f00}red{/color} {{x}");
    expect(line.text).toBe("Hi there red {x}");
    expect(line.styles[3]).toEqual({ b: true });
    expect(line.styles[9]).toEqual({ color: "#f00" });
    expect(line.styles[0]).toEqual({});
    expect(line.waits).toEqual([{ at: 8, seconds: 0.5 }]);
  });

  it("multiplies nested sizes and reads motion with and without a strength", () => {
    const line = doc("{size=150%}a{size=120%}b{/size}{/size}{shake}c{/shake}{wave=20}d{/wave}{speed=2}e{/speed}");
    expect(line.styles.map((style) => style.size)).toEqual([150, 180, undefined, undefined, undefined]);
    expect(line.styles[2]).toEqual({ shake: 8 });
    expect(line.styles[3]).toEqual({ wave: 20 });
    expect(line.styles[4]).toEqual({ speed: 2 });
  });

  it("leaves lines it cannot show as formatting to the panel", () => {
    for (const source of ["{foo}x", "{b}x", "x{/b}", "{b}{i}x{/b}{/i}", "{color}x{/color}", "{w}", "{b x"]) {
      if (source === "{b}x") {
        // An unclosed tag closes at the end of the line, as in the player.
        expect(parseLine(source)?.styles[0]).toEqual({ b: true });
        continue;
      }
      expect(parseLine(source), source).toBeNull();
    }
  });

  it("writes back what it read", () => {
    for (const source of [
      "Plain words.",
      "Hi {b}there{/b}{w=0.5} {color=#f00}red{/color} {{x}",
      "{b}one {i}two{/i}{/b} three",
      "{font=title}{size=150%}Big{/size}{/font}",
      "{shake}Wow{/shake} and {wave=20}wave{/wave}",
      "{speed=0.5}slow{/speed}",
      "Two\nlines",
      "Эмодзи 🙂 {b}жирно{/b}",
    ]) {
      expect(writeLine(doc(source))).toBe(source);
    }
  });

  it("writes nested sizes as one size", () => {
    expect(writeLine(doc("{size=150%}a{size=120%}b{/size}{/size}"))).toBe("{size=150%}a{/size}{size=180%}b{/size}");
  });
});

describe("typing", () => {
  it("finds the edit, preferring the caret's side", () => {
    expect(textEdit("aa", "aaa", 1)).toEqual({ start: 0, end: 0, insert: "a" });
    expect(textEdit("aa", "aaa", 3)).toEqual({ start: 2, end: 2, insert: "a" });
    expect(textEdit("Hello", "Help", 3)).toEqual({ start: 3, end: 5, insert: "p" });
    expect(textEdit("ab🙂", "ab🙃")).toEqual({ start: 2, end: 4, insert: "🙃" });
  });

  it("gives new letters the formatting of the letter before them", () => {
    const line = retype(doc("a {b}bold{/b} c"), "a bolder c", 8);
    expect(writeLine(line)).toBe("a {b}bolder{/b} c");
    expect(writeLine(retype(doc("{b}x{/b}y"), "zxy", 1))).toBe("{b}zx{/b}y");
  });

  it("keeps pauses with their letters", () => {
    const line = doc("ab{w=1}cd");
    expect(writeLine(replaceText(line, 0, 0, "X"))).toBe("Xab{w=1}cd");
    expect(writeLine(replaceText(line, 1, 3, ""))).toBe("ad");
    expect(writeLine(replaceText(line, 2, 2, "Y"))).toBe("abY{w=1}cd");
  });
});

describe("formatting a range", () => {
  it("bolds a word and takes it off again", () => {
    const line = doc("one two three");
    const bold = toggleFlag(line, 4, 7, "b");
    expect(writeLine(bold)).toBe("one {b}two{/b} three");
    expect(writeLine(toggleFlag(bold, 4, 7, "b"))).toBe("one two three");
    // Part of a bold word: the whole range becomes bold.
    expect(writeLine(toggleFlag(bold, 2, 5, "b"))).toBe("on{b}e two{/b} three");
  });

  it("sets and removes values", () => {
    const line = applyStyle(doc("say it loud"), 7, 11, { color: "#ff0000", size: 150 });
    expect(writeLine(line)).toBe("say it {size=150%}{color=#ff0000}loud{/color}{/size}");
    expect(writeLine(applyStyle(line, 7, 11, { size: null }))).toBe("say it {color=#ff0000}loud{/color}");
    expect(writeLine(applyStyle(line, 7, 11, { size: 100 }))).toBe("say it {color=#ff0000}loud{/color}");
  });

  it("lets a letter move one way at a time", () => {
    const shaking = applyStyle(doc("abc"), 0, 3, { shake: 8 });
    expect(writeLine(applyStyle(shaking, 1, 2, { wave: 10 }))).toBe("{shake}a{/shake}{wave}b{/wave}{shake}c{/shake}");
  });

  it("reports what the selection shares", () => {
    const line = doc("{b}ab{/b}{b}{i}c{/i}{/b}d");
    expect(styleIn(line, 0, 3)).toEqual({ b: true, i: "mixed" });
    expect(styleIn(line, 0, 4)).toEqual({ b: "mixed", i: "mixed" });
    // A caret reads the letter before it.
    expect(styleIn(line, 3, 3)).toEqual({ b: true, i: true });
  });

  it("adds and removes a pause", () => {
    expect(writeLine(setWait(doc("ab"), 1, 0.5))).toBe("a{w=0.5}b");
    expect(writeLine(setWait(doc("a{w=0.5}b"), 1, 0))).toBe("ab");
  });

  it("draws runs of the same formatting", () => {
    expect(runsOf(doc("a{b}bc{/b}d")).map((run) => [run.start, run.end])).toEqual([[0, 1], [1, 3], [3, 4]]);
  });
});

describe("Enter", () => {
  it("splits a line in two, without the spaces at the cut", () => {
    const [first, second] = splitLine(doc("Hello {b}there friend{/b}{w=1} now"), 12);
    expect(writeLine(first)).toBe("Hello {b}there{/b}");
    expect(writeLine(second)).toBe("{b}friend{/b}{w=1} now");
  });

  it("makes an empty next line at the end", () => {
    const [first, second] = splitLine(doc("Done."), 5);
    expect(writeLine(first)).toBe("Done.");
    expect(second.text).toBe("");
  });
});

describe("caret and source offsets", () => {
  const source = "a {b}bc{/b} {{d";
  it("puts a letter after the tags in front of it", () => {
    expect(sourceOffset(source, 0)).toBe(0);
    expect(sourceOffset(source, 2)).toBe(5);
    expect(sourceOffset(source, 4)).toBe(11);
    expect(sourceOffset(source, 5)).toBe(12);
    expect(sourceOffset(source, 6)).toBe(14);
    expect(sourceOffset(source, 7)).toBe(source.length);
  });

  it("counts letters before a place in the source", () => {
    expect(letterOffset(source, 0)).toBe(0);
    expect(letterOffset(source, 5)).toBe(2);
    expect(letterOffset(source, 7)).toBe(4);
    expect(letterOffset(source, 14)).toBe(6);
    for (let letter = 0; letter <= 7; letter += 1) expect(letterOffset(source, sourceOffset(source, letter))).toBe(letter);
  });
});

describe("the same reading as the player", () => {
  initSync({ module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)) });
  const lines = [
    "Hi {b}there{/b}{w=0.5} {color=#f00}red{/color} {{x}",
    "{size=150%}a{size=120%}b{/size}{/size}{shake}c{/shake}{wave=20}d{/wave}",
    "{font=title}{b}{i}Big{/i}{/b}{/font} {u}under{/u} {s}gone{/s}",
    "Эмодзи 🙂 {b}жирно{/b}\nвторая строка",
  ];
  it("reads the letters and formatting vn-core reads, also after writing", () => {
    for (const source of lines) {
      for (const written of [source, writeLine(doc(source))]) {
        const core = JSON.parse(parse_rich_text(written)) as RichText;
        const line = doc(written);
        expect(core.diagnostics).toEqual([]);
        expect(line.text).toBe(core.plain_text);
        let at = 0;
        for (const run of core.runs) {
          for (let index = 0; index < run.text.length; index += 1, at += 1) {
            const style = line.styles[at];
            expect(Boolean(style.b), written).toBe(run.bold);
            expect(Boolean(style.i)).toBe(run.italic);
            expect(Boolean(style.u)).toBe(run.underline);
            expect(Boolean(style.s)).toBe(run.strike);
            expect(style.color).toBe(run.color);
            expect(style.size).toBe(run.size);
            expect(style.font).toBe(run.font);
            expect(style.shake).toBe(run.shake);
            expect(style.wave).toBe(run.wave);
          }
        }
      }
    }
  });
});
