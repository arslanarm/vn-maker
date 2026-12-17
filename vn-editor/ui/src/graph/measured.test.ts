import type { Node } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { keepMeasured } from "./measured";

const node = (id: string, x: number, measured?: Node["measured"]): Node => ({
  id,
  position: { x, y: 0 },
  data: {},
  ...(measured ? { measured } : {}),
});

describe("keepMeasured", () => {
  it("keeps known sizes on rebuilt nodes and takes everything else from the project", () => {
    const current = [node("a", 500, { width: 220, height: 180 }), node("gone", 0, { width: 1, height: 1 })];
    expect(keepMeasured([node("a", 0), node("new", 380)], current)).toEqual([
      node("a", 0, { width: 220, height: 180 }),
      node("new", 380),
    ]);
  });
});
