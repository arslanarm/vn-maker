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
