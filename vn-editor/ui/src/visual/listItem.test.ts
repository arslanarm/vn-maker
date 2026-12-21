import { describe, expect, it } from "vitest";
import { isListItemElement } from "./listItem";

describe("isListItemElement", () => {
  it("is true for the items of a drawn list", () => {
    for (const id of ["title.button.start", "game.quick.button.save", "extras.jukebox.track.theme"]) {
      expect(isListItemElement(id)).toBe(true);
    }
  });

  it("is false for the groups and other elements", () => {
    for (const id of ["title.buttons", "game.quick.inline", "game.quick.drawer", "extras.jukebox", "help.rows", "game.dialogue.box"]) {
      expect(isListItemElement(id)).toBe(false);
    }
  });
});
