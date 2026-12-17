import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { fontCodepoints, missingChars } from "./fontCoverage";

function bytes(path: string): ArrayBuffer {
  const buf = fs.readFileSync(path);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

describe("font file coverage", () => {
  it("reads the real Liberation Serif cmap and finds missing letters by the file", () => {
    const covered = fontCodepoints(bytes(new URL("../../../../examples/demo/assets/fonts/LiberationSerif-Regular.ttf", import.meta.url).pathname));
    expect(covered.has("m".codePointAt(0)!)).toBe(true);
    expect(covered.has("Ж".codePointAt(0)!)).toBe(true);
    expect(missingChars("Nice view, isn't it?", covered)).toEqual([]);
    expect(missingChars("Nice 😀", covered)).toContain("😀");
  });

  it("rejects garbage as having no letters", () => {
    expect(fontCodepoints(new Uint8Array([1, 2, 3, 4]).buffer).size).toBe(0);
  });
});
