import { expect, test } from "@playwright/test";

test("throwaway failure to prove CI runs the editor e2e", () => {
  expect(true).toBe(false);
});
