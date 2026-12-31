import { afterEach, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import { expressionLabel } from "./expressionLabel";

afterEach(() => setCurrentLocale("en"));

it("only the usual expression has a word of the editor's", () => {
  expect(expressionLabel("neutral")).toBe("neutral");
  setCurrentLocale("ru");
  expect(expressionLabel("neutral")).toBe("обычная");
  expect(expressionLabel("smile")).toBe("smile");
});
