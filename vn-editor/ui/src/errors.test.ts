import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors";

describe("errorMessage", () => {
  it("reads Error, string and Tauri CommandError forms", () => {
    expect(errorMessage(new Error("disk full"))).toBe("disk full");
    expect(errorMessage("plain text")).toBe("plain text");
    expect(errorMessage({ code: "validation", message: "Scene missing" })).toBe(
      "Scene missing",
    );
  });

  it("falls back to JSON for unknown objects and String for primitives", () => {
    expect(errorMessage({ code: "io", details: { path: "/tmp/x" } })).toContain(
      '"code":"io"',
    );
    expect(errorMessage(42)).toBe("42");
    expect(errorMessage(null)).toBe("null");
  });
});
