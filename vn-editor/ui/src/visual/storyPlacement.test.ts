import { describe, expect, it } from "vitest";
import {
  boxAt,
  clampPlacement,
  dragCharacter,
  dropPlacement,
  freeUsualX,
  newCharacterBox,
  screenToStage,
  nudgePlacement,
  resizeCharacter,
  scaleKeepingFeet,
  shownFeet,
  type Placement,
  type SpriteBox,
} from "./storyPlacement";

const stage = { w: 1280, h: 720 };

/** Like Mars: 12% empty under the paws and an off-centre drawing. */
function mars(placement: Placement, zoom = 1): SpriteBox {
  const h = 0.8 * placement.scale * zoom;
  const w = h * 0.4;
  const rect = { x: 0.5 + (placement.x - 0.5) * zoom - w / 2, y: 0.5 + (placement.y - 0.5) * zoom - h, w, h };
  return {
    placement,
    rect,
    visible: { x: rect.x + w * 0.2, y: rect.y + h * 0.3, w: w * 0.7, h: h * 0.58 },
  };
}

const usual = { x: 0.5, y: 0.92, scale: 1 };

describe("visible rectangle and x/y/scale", () => {
  it.each([1, 1.6])("boxAt matches what the player draws (camera zoom %s)", (zoom) => {
    const moved = { x: 0.31, y: 1.1, scale: 1.7 };
    const predicted = boxAt(mars(usual, zoom), moved);
    const real = mars(moved, zoom);
    for (const key of ["x", "y", "w", "h"] as const) {
      expect(predicted.rect[key]).toBeCloseTo(real.rect[key], 9);
      expect(predicted.visible![key]).toBeCloseTo(real.visible![key], 9);
    }
  });

  it.each([0.1, 0.5, 1.3, 2, 3])("keeps the visible feet in place at scale %s", (scale) => {
    for (const zoom of [1, 1.6]) {
      const before = mars(usual, zoom);
      const after = mars(scaleKeepingFeet(before, scale), zoom);
      expect(after.placement.scale).toBe(scale);
      // Stored numbers are rounded: less than a fifth of a pixel.
      expect(Math.abs(shownFeet(after).x - shownFeet(before).x) * stage.w).toBeLessThan(0.2);
      expect(Math.abs(shownFeet(after).y - shownFeet(before).y) * stage.h).toBeLessThan(0.2);
    }
  });

  it("uses the whole picture when the player could not read it", () => {
    const whole = { ...mars(usual), visible: null };
    expect(scaleKeepingFeet(whole, 2)).toEqual({ x: 0.5, y: 0.92, scale: 2 });
  });

  it("limits sizes to 10–300% without shrinking a bigger character", () => {
    expect(scaleKeepingFeet(mars(usual), 9).scale).toBe(3);
    expect(scaleKeepingFeet(mars(usual), 0).scale).toBe(0.1);
    expect(scaleKeepingFeet(mars({ ...usual, scale: 4 }), 3.5).scale).toBe(3.5);
    expect(clampPlacement({ x: -9, y: 9, scale: 1 })).toEqual({ x: -0.5, y: 3, scale: 1 });
  });
});

describe("dragging", () => {
  it("snaps to the usual places and marks only those guides", () => {
    const start = mars({ x: 0.4, y: 0.7, scale: 1 });
    const { placement, guides } = dragCharacter(start, { x: 0.097, y: 0.217 }, { stage });
    expect(placement).toEqual({ x: 0.5, y: 0.92, scale: 1 });
    expect(guides.filter((guide) => guide.snapped).map((guide) => guide.axis)).toEqual(["x", "y"]);
    expect(guides.map((guide) => guide.position)).toEqual([
      expect.closeTo(0.18), expect.closeTo(0.5), expect.closeTo(0.82), expect.closeTo(0.92),
    ]);
  });

  it("moves freely with Alt and away from the usual places", () => {
    const start = mars({ x: 0.4, y: 0.7, scale: 1 });
    expect(dragCharacter(start, { x: 0.097, y: 0 }, { stage, off: true }).placement.x).toBe(0.497);
    const free = dragCharacter(start, { x: -0.1, y: 0.05 }, { stage });
    expect(free.placement).toEqual({ x: 0.3, y: 0.75, scale: 1 });
    expect(free.guides.some((guide) => guide.snapped)).toBe(false);
  });

  it("follows the pointer under a zoomed camera", () => {
    const start = mars({ x: 0.4, y: 0.7, scale: 1 }, 2);
    const { placement } = dragCharacter(start, { x: 0.1, y: 0.04 }, { stage, off: true });
    expect(placement).toEqual({ x: 0.45, y: 0.72, scale: 1 });
  });
});

describe("resizing", () => {
  it("follows a dragged corner", () => {
    const box = mars(usual);
    const after = resizeCharacter(box, "ne", {
      x: (box.visible!.w / 2) * 0.5, y: -box.visible!.h * 0.5,
    }, { stage });
    expect(after.placement.scale).toBeCloseTo(1.5, 3);
    const shown = boxAt(box, after.placement);
    expect(shown.visible!.y).toBeCloseTo(box.visible!.y - box.visible!.h * 0.5, 3);
  });

  it("grows outwards from the lower corners too", () => {
    const box = mars(usual);
    const left = resizeCharacter(box, "sw", { x: -box.visible!.w / 4, y: 0 }, { stage });
    expect(left.placement.scale).toBeCloseTo(1.5, 3);
  });

  it("snaps to 100% and to other characters, not with Alt", () => {
    const box = mars({ ...usual, scale: 0.8 });
    const to = (scale: number) => ({
      x: (-box.visible!.w / 2) * (scale / 0.8 - 1),
      y: -box.visible!.h * (scale / 0.8 - 1),
    });
    const near100 = resizeCharacter(box, "nw", to(1.015), { stage });
    expect(near100).toMatchObject({ snappedTo: 1, placement: { scale: 1 } });
    const nearOther = resizeCharacter(box, "nw", to(1.31), { stage, otherScales: [1.3] });
    expect(nearOther.snappedTo).toBe(1.3);
    expect(resizeCharacter(box, "nw", to(1.015), { stage, off: true }).snappedTo).toBeNull();
  });
});

describe("arrow keys", () => {
  it("moves by 1 or 10 pixels of the game", () => {
    const step = nudgePlacement(usual, "ArrowLeft", false, stage)!;
    expect((usual.x - step.x) * 1280).toBeCloseTo(1, 0);
    expect((nudgePlacement(usual, "ArrowDown", true, stage)!.y - usual.y) * 720).toBeCloseTo(10, 0);
    expect(nudgePlacement(usual, "Enter", false, stage)).toBeNull();
  });
});

describe("dropping", () => {
  // A 2:1 background on a 16:9 stage, zoomed 1.5 times and aimed off centre.
  const zoom = 1.5;
  const wide = 1.125 * zoom;
  const camera = { zoom, background: { x: -0.4, y: -0.2, w: wide, h: zoom } };

  it("finds the same place on the stage that the player draws", () => {
    const box = newCharacterBox({ x: 0.3, y: 0.92, scale: 1 }, 0.5, 16 / 9, camera);
    const feet = shownFeet(box);
    const back = screenToStage(feet, camera);
    expect(back.x).toBeCloseTo(0.3, 9);
    expect(back.y).toBeCloseTo(0.92, 9);
    expect(box.rect.h).toBeCloseTo(0.8 * zoom, 9);
    // The middle of the stage is the middle of the background.
    const middle = screenToStage({ x: -0.4 + wide / 2, y: -0.2 + zoom / 2 }, camera);
    expect(middle.x).toBeCloseTo(0.5, 9);
    expect(middle.y).toBeCloseTo(0.5, 9);
  });

  it("stands a dropped character at the usual height, snapped to a column", () => {
    const plain = { zoom: 1, background: null };
    expect(dropPlacement({ x: 0.51, y: 0.2 }, plain, { stage })).toEqual(usual);
    expect(dropPlacement({ x: 0.65, y: 0.2 }, plain, { stage })).toEqual({ ...usual, x: 0.65 });
  });
});

describe("a free usual place", () => {
  it("fills the centre, then the right, then the left", () => {
    expect(freeUsualX([])).toBe(0.5);
    expect(freeUsualX([0.5])).toBe(0.82);
    expect(freeUsualX([0.82])).toBe(0.5);
    expect(freeUsualX([0.18])).toBe(0.5);
    expect(freeUsualX([0.5, 0.82])).toBe(0.18);
    expect(freeUsualX([0.5, 0.18])).toBe(0.82);
  });

  it("shares the place with the fewest characters when all are taken", () => {
    expect(freeUsualX([0.18, 0.5, 0.82])).toBe(0.5);
    expect(freeUsualX([0.18, 0.5, 0.5, 0.82])).toBe(0.82);
    expect(freeUsualX([0.18, 0.5, 0.5, 0.82, 0.82])).toBe(0.18);
  });

  it("counts a character placed by hand at the usual place it is nearest to", () => {
    expect(freeUsualX([0.35])).toBe(0.82);
    expect(freeUsualX([0.33])).toBe(0.5);
    expect(freeUsualX([0.65])).toBe(0.82);
    expect(freeUsualX([0.67])).toBe(0.5);
    expect(freeUsualX([0.5, 0.67])).toBe(0.18);
  });

  it("does not count one at the very edge or off the stage", () => {
    expect(freeUsualX([0.5, 0.99])).toBe(0.82);
    expect(freeUsualX([0.5, 0.82, 0.01, -0.2])).toBe(0.18);
  });
});
