import { expect, it } from "vitest";
import { problemTone } from "./tone";

const of = (...severities: string[]) => problemTone(severities.map((severity) => ({ severity })));

it("a badge is red only with an error among its problems", () => {
  expect(of()).toBeNull();
  expect(of("warning", "warning")).toBe("warning");
  expect(of("warning", "error")).toBe("error");
});
