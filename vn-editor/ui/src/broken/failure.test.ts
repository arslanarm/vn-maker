import { describe, expect, it } from "vitest";
import { AGAIN_MS, brokenAgain, errorText, noteRetry } from "./failure";

describe("a broken screen", () => {
  it("is broken again only soon after a try in the same place", () => {
    expect(brokenAgain("map", 1000)).toBe(false);
    noteRetry("map", 1000);
    expect(brokenAgain("map", 1000 + AGAIN_MS - 1)).toBe(true);
    expect(brokenAgain("scenes", 1001)).toBe(false);
    expect(brokenAgain("map", 1000 + AGAIN_MS)).toBe(false);
  });

  it("tells the error once, whatever browser and whatever was thrown", () => {
    const error = new Error("no such scene");
    error.stack = "Error: no such scene\n    at draw";
    expect(errorText(error, "\n    at Map")).toBe("Error: no such scene\n    at draw\n\nat Map");
    // WebKit's stack has no message.
    error.stack = "draw@app.js:1";
    expect(errorText(error, "")).toBe("Error: no such scene\ndraw@app.js:1");
    expect(errorText("just words", "")).toBe("just words");
  });
});
