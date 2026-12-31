import { test as base } from "@playwright/test";
import { BROKEN_LOG } from "../src/broken/failure";

export * from "@playwright/test";

/** Playwright's `test` for every spec: it fails when a part of the editor could
 * not be shown (src/broken/Broken.tsx) and the test did not expect that. Without
 * it the screen that replaces an empty window would hide the error from tests.
 * `scripts/check.sh` keeps specs from taking `test` elsewhere. */
export const test = base.extend<{ expectsBroken: boolean; brokenScreens: void }>({
  /** `test.use({ expectsBroken: true })`: this file breaks the editor on purpose. */
  expectsBroken: [false, { option: true }],
  brokenScreens: [async ({ context, expectsBroken }, use) => {
    const broken: string[] = [];
    context.on("console", (message) => {
      if (message.type() === "error" && message.text().startsWith(BROKEN_LOG)) broken.push(message.text());
    });
    await use();
    if (!expectsBroken && broken.length > 0) throw new Error(`A part of the editor could not be shown:\n${broken.join("\n")}`);
  }, { auto: true }],
});
