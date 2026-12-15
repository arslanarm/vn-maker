import { describe, expect, it } from "vitest";
import { previewQuery, screenForGroup } from "./preview-intent";

describe("theme group -> player preview screen", () => {
  it("maps groups to the matching screen", () => {
    expect(screenForGroup("title")).toBe("title");
    expect(screenForGroup("menus")).toBe("settings");
    expect(screenForGroup("controls")).toBe("settings");
    expect(screenForGroup("saves")).toBe("save");
    expect(screenForGroup("quick_bar")).toBe("game");
    expect(screenForGroup("dialogue")).toBe("game");
  });
  it("adds state only for the game screen", () => {
    expect(previewQuery("game", "no_quicksave")).toBe("screen=game&state=no_quicksave");
    expect(previewQuery("load", "no_quicksave")).toBe("screen=load");
  });
});
