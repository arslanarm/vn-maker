import { describe, expect, it } from "vitest";
import { mayRefocus } from "./focusLater";

describe("mayRefocus (#vt8v45a8)", () => {
  const body = { id: "body" } as unknown as Element;
  const card = { id: "card" } as unknown as Element;
  const other = { id: "other" } as unknown as Element;

  it("refocuses while the focus is still on the card that got the key, or was lost", () => {
    expect(mayRefocus(card, card, body)).toBe(true);
    expect(mayRefocus(body, card, body)).toBe(true);
    expect(mayRefocus(null, card, body)).toBe(true);
  });

  it("leaves a newer focus alone", () => {
    expect(mayRefocus(other, card, body)).toBe(false);
  });
});
