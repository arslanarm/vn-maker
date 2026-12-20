// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { initInputModality } from "./inputModality";

describe("input modality", () => {
  it("marks pointer input and clears it on the next key", () => {
    const doc = document.implementation.createHTMLDocument("test");
    const stop = initInputModality(doc);
    expect(doc.documentElement.classList.contains("pointer-input")).toBe(false);
    doc.dispatchEvent(new Event("pointerdown"));
    expect(doc.documentElement.classList.contains("pointer-input")).toBe(true);
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(doc.documentElement.classList.contains("pointer-input")).toBe(true);
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    expect(doc.documentElement.classList.contains("pointer-input")).toBe(false);
    stop();
    doc.dispatchEvent(new Event("pointerdown"));
    expect(doc.documentElement.classList.contains("pointer-input")).toBe(false);
    const second = initInputModality(doc);
    doc.dispatchEvent(new Event("mousedown"));
    expect(doc.documentElement.classList.contains("pointer-input")).toBe(true);
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(doc.documentElement.classList.contains("pointer-input")).toBe(true);
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    expect(doc.documentElement.classList.contains("pointer-input")).toBe(false);
    second();
  });
});
