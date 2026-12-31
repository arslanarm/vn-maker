import { describe, expect, it } from "vitest";
import { fileKind } from "../assets/fileKind";
import { baseName, planFileDrop } from "./fileDrop";

describe("files dropped on the stage", () => {
  it("tells pictures and sounds by name, or by type while a browser drags them", () => {
    expect(fileKind({ name: "anna_neutral.PNG" })).toBe("image");
    expect(fileKind({ name: "door_close.ogg" })).toBe("audio");
    expect(fileKind({ name: "anna.gif" })).toBe("image");
    expect(fileKind({ name: "notes.pdf" })).toBe("other");
    expect(fileKind({ type: "image/jpeg" })).toBe("image");
    expect(fileKind({ type: "audio/mpeg" })).toBe("audio");
    expect(fileKind({ type: "" })).toBe("other");
  });

  it("puts one file on the moment and only imports several", () => {
    expect(planFileDrop([{ name: "bg_park.png" }])).toEqual({ kind: "picture" });
    expect(planFileDrop([{ name: "/home/a/sfx/door_close.ogg" }])).toEqual({ kind: "sound", name: "door close" });
    expect(planFileDrop([{ type: "audio/ogg" }])).toEqual({ kind: "sound", name: null });
    expect(planFileDrop([{ name: "a.png" }, { name: "b.ogg" }])).toEqual({ kind: "import", count: 2, pictures: true });
    expect(planFileDrop([{ name: "a.ogg" }, { name: "b.ogg" }])).toEqual({ kind: "import", count: 2, pictures: false });
    expect(planFileDrop([{ name: "a.png" }, { name: "b.png" }, { name: "c.png" }])).toEqual({ kind: "import", count: 3, pictures: true });
  });

  it("leaves out files the stage can't use", () => {
    expect(planFileDrop([{ name: "Own.ttf" }, { name: "OFL.txt" }])).toEqual({ kind: "none" });
    expect(planFileDrop([{ name: "notes.txt" }])).toEqual({ kind: "none" });
    expect(planFileDrop([{ name: "notes.txt" }, { name: "bg.png" }])).toEqual({ kind: "picture" });
    expect(planFileDrop([])).toEqual({ kind: "none" });
  });

  it("names a file without its folder or ending", () => {
    expect(baseName("C:\\sounds\\door_close.ogg")).toBe("door close");
    expect(baseName("rain.mp3")).toBe("rain");
  });
});
