import { describe, expect, it } from "vitest";
import { cloneScreens, emptyScreens, patchScreensData, screensHaveContent } from "./screens";

describe("screens plain-data helpers", () => {
  it("knows when there is no screens content", () => {
    expect(screensHaveContent(null)).toBe(false);
    expect(screensHaveContent(emptyScreens())).toBe(false);
    expect(screensHaveContent({
      screens_version: 1,
      extras_order: ["jukebox", "achievements", "credits"],
    })).toBe(false);
    expect(screensHaveContent({ screens_version: 1, jukebox: { tracks: [
      { id: "t", title: "T", asset: "assets/audio/theme.ogg" },
    ] } })).toBe(true);
    expect(screensHaveContent({ screens_version: 1, splash: [{ id: "s", text: "Hi" }] })).toBe(true);
  });

  it("patches immutably with plain data and clones nested values", () => {
    const original = { screens_version: 1, jukebox: { tracks: [
      { id: "t", title: "T", asset: "assets/audio/theme.ogg", loop: true },
    ] } };
    const patched = patchScreensData(original, {
      jukebox: { tracks: [{ id: "t", title: "T", asset: "assets/audio/other.ogg", loop: false }] },
    });
    expect(patched.jukebox?.tracks?.[0].asset).toBe("assets/audio/other.ogg");
    expect(original.jukebox.tracks[0].asset).toBe("assets/audio/theme.ogg");

    const viaFunction = patchScreensData(patched, (screens) => ({
      ...screens,
      splash: [{ id: "s", text: "Hello" }],
    }));
    expect(viaFunction.splash?.[0].text).toBe("Hello");
    expect(patched.splash).toBeUndefined();
    expect(viaFunction).not.toBe(patched);
    expect(cloneScreens(viaFunction)).toEqual(viaFunction);
    expect(cloneScreens(viaFunction)).not.toBe(viaFunction);
  });
});
