// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { heldKey, joinHeld, typeAhead } from "./typeAhead";

const key = (over: Partial<KeyboardEvent> & { key: string }) => ({
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  ...over,
});

describe("heldKey (#hjnmsegm)", () => {
  it("holds Enter, and Backspace only when the box has nothing to delete", () => {
    expect(heldKey(key({ key: "Enter" }), false)).toEqual({ kind: "enter", shift: false });
    expect(heldKey(key({ key: "Enter", shiftKey: true }), true)).toEqual({ kind: "enter", shift: true });
    expect(heldKey(key({ key: "Backspace" }), true)).toEqual({ kind: "backspace" });
    expect(heldKey(key({ key: "Backspace" }), false)).toBeNull();
  });

  it("leaves letters to the box and shortcuts and input methods alone", () => {
    expect(heldKey(key({ key: "M" }), true)).toBeNull();
    expect(heldKey(key({ key: "Ж" }), true)).toBeNull();
    expect(heldKey(key({ key: "z", ctrlKey: true }), true)).toBeNull();
    expect(heldKey(key({ key: "Enter", metaKey: true }), true)).toBeNull();
    expect(heldKey(key({ key: "Enter", isComposing: true }), true)).toBeNull();
    expect(heldKey(key({ key: "Escape" }), true)).toBeNull();
  });
});

describe("joinHeld", () => {
  it("joins letters between Enters and Backspaces, in order, and drops empty ones", () => {
    expect(joinHeld([
      { kind: "text", text: "a" },
      { kind: "text", text: "" },
      { kind: "text", text: "b" },
      { kind: "enter", shift: false },
      { kind: "text", text: "c" },
      { kind: "backspace" },
      { kind: "text", text: "d" },
    ])).toEqual([
      { kind: "text", text: "ab" },
      { kind: "enter", shift: false },
      { kind: "text", text: "c" },
      { kind: "backspace" },
      { kind: "text", text: "d" },
    ]);
  });
});

describe("typeAhead", () => {
  afterEach(() => typeAhead.take());

  const box = () => document.querySelector<HTMLTextAreaElement>('[data-testid="stage-type-ahead"]')!;
  const type = (text: string) => {
    box().value += text;
    box().dispatchEvent(new Event("input", { bubbles: true }));
  };
  const press = (k: string) => {
    const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
    box().dispatchEvent(event);
    return event;
  };

  it("takes the focus at once and holds letters in any script, Enters and Backspaces in order", () => {
    typeAhead.start();
    expect(document.activeElement).toBe(box());
    type("Mira ");
    type("Ж");
    const enter = press("Enter");
    expect(enter.defaultPrevented).toBe(true);
    type("x");
    press("Backspace"); // deletes "x" in the box itself
    box().value = "";
    press("Backspace"); // nothing left in the box: the letter before
    expect(typeAhead.take()).toEqual([
      { kind: "text", text: "Mira Ж" },
      { kind: "enter", shift: false },
      { kind: "backspace" },
    ]);
    expect(document.querySelector('[data-testid="stage-type-ahead"]')).toBeNull();
    expect(typeAhead.holding).toBe(false);
  });

  it("keeps keys left from a replay before newer ones", () => {
    typeAhead.start([{ kind: "text", text: "left" }]);
    type("!");
    typeAhead.start([{ kind: "text", text: "-" }]);
    expect(typeAhead.take()).toEqual([{ kind: "text", text: "-left!" }]);
  });

  it("after release keeps what was held until a field takes it", () => {
    typeAhead.start();
    type("ab");
    typeAhead.release();
    expect(typeAhead.holding).toBe(false);
    expect(typeAhead.take()).toEqual([{ kind: "text", text: "ab" }]);
  });
});
