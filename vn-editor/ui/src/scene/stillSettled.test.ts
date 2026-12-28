import { describe, expect, it } from "vitest";
import { stillRequestKey, stillSettled } from "./stillSettled";

describe("stillSettled", () => {
  it("settles only on the request that was sent", () => {
    const sent = stillRequestKey(["{}", "rooftop", "s1", 2]);
    expect(stillSettled(stillRequestKey(["{}", "rooftop", "s1", 2]), sent)).toBe(true);
    expect(stillSettled(stillRequestKey(["{\"a\":1}", "rooftop", "s1", 2]), sent)).toBe(false);
    expect(stillSettled(stillRequestKey(["{}", "rooftop", "s1", 3]), sent)).toBe(false);
  });

  it("is not settled before anything was sent", () => {
    expect(stillSettled(stillRequestKey([]), "")).toBe(false);
  });

  it("keeps the parts apart", () => {
    expect(stillRequestKey(["ab", "c"])).not.toBe(stillRequestKey(["a", "bc"]));
  });
});

import { pointerMayDrag } from "./stillSettled";

describe("the still waits only on pointers that may drag (#nxnj7eyy F3)", () => {
  const element = (tagName: string, inSelect = false) => ({ tagName, closest: (selector: string) => (selector === "select" && inSelect ? {} : null) });
  it("never waits on a drop-down list, its options or what is inside it", () => {
    expect(pointerMayDrag(element("select"))).toBe(false);
    expect(pointerMayDrag(element("OPTION"))).toBe(false);
    expect(pointerMayDrag(element("span", true))).toBe(false);
  });
  it("never waits on a press the stage does not take while its frames are old (#qra592sy)", () => {
    const pressed = { tagName: "DIV", closest: (selector: string) => (selector === ".stage-overlay.paused" ? {} : null) };
    expect(pointerMayDrag(pressed)).toBe(false);
  });
  it("waits on anything else, a row that may be dragged", () => {
    expect(pointerMayDrag(element("div"))).toBe(true);
    expect(pointerMayDrag(element("BUTTON"))).toBe(true);
    expect(pointerMayDrag(null)).toBe(true);
  });
});
