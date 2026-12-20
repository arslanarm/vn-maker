import { describe, expect, it } from "vitest";
import { aimText, cameraFrameRect, cameraFromFrameRect, cameraOfStep, clampCamera, clampToView, moveFrame, nudgeCamera, tidyCamera, withCamera, zoomFromCorner, zoomText, USUAL_CAMERA } from "./cameraFrame";

const frame = { width: 1280, height: 720 };

describe("clampToView", () => {
  // The same cases as vn-player `camera::clamp_to_view`.
  const corner = { zoom: 2, x: 0, y: 0 };
  it("keeps the view inside a picture of the frame's shape", () => {
    const view = clampToView(corner, { width: 1000, height: 500 }, { width: 1000, height: 500 });
    expect(view.x).toBeCloseTo(0.25, 9);
    expect(view.y).toBeCloseTo(0.25, 9);
  });
  it("uses the cover size of wider and taller pictures", () => {
    const wide = clampToView(corner, { width: 2000, height: 500 }, { width: 1000, height: 500 });
    expect(wide.x).toBeCloseTo(0.125, 9);
    expect(wide.y).toBeCloseTo(0.25, 9);
    const tall = clampToView(corner, { width: 500, height: 1000 }, { width: 1000, height: 500 });
    expect(tall.x).toBeCloseTo(0.25, 9);
    expect(tall.y).toBeCloseTo(0.0625, 9);
  });
  it("treats no background as the frame", () => {
    const bare = clampToView(corner, null, frame);
    expect(bare.x).toBeCloseTo(0.25, 9);
    expect(bare.y).toBeCloseTo(0.25, 9);
  });
  it("keeps zoom within 1..8 and repairs nonsense", () => {
    expect(clampCamera({ zoom: 20, x: 2, y: -1 })).toEqual({ zoom: 8, x: 1, y: 0 });
    expect(clampCamera({ zoom: Number.NaN, x: Number.NaN, y: 0.3 })).toEqual({ zoom: 1, x: 0.5, y: 0.3 });
  });
});

describe("the frame on the stage", () => {
  it("is the whole stage at the usual camera", () => {
    expect(cameraFrameRect(USUAL_CAMERA, null, frame)).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  });
  it("is the frame divided by the zoom, centred on the focus", () => {
    const rect = cameraFrameRect({ zoom: 2, x: 0.5, y: 0.5 }, null, frame);
    expect(rect).toEqual({ x: 320, y: 180, width: 640, height: 360 });
  });
  it("round-trips through the camera values, also on a wider picture", () => {
    const background = { width: 2560, height: 1080 };
    for (const camera of [
      { zoom: 1.75, x: 0.4, y: 0.6 },
      { zoom: 3, x: 0.7, y: 0.3 },
      { zoom: 1, x: 0.5, y: 0.5 },
    ]) {
      const back = cameraFromFrameRect(cameraFrameRect(camera, background, frame), background, frame);
      const expected = clampToView(camera, background, frame);
      expect(back.zoom).toBeCloseTo(expected.zoom, 2);
      expect(back.x).toBeCloseTo(expected.x, 3);
      expect(back.y).toBeCloseTo(expected.y, 3);
    }
  });
});

describe("dragging the frame", () => {
  it("aims the camera and stops at the picture's edge", () => {
    const start = { zoom: 2, x: 0.5, y: 0.5 };
    expect(moveFrame(start, 128, 0, null, frame)).toEqual({ zoom: 2, x: 0.6, y: 0.5 });
    expect(moveFrame(start, 5000, -5000, null, frame)).toEqual({ zoom: 2, x: 0.75, y: 0.25 });
  });
  it("cannot aim an unzoomed camera", () => {
    expect(moveFrame(USUAL_CAMERA, 200, 100, null, frame)).toEqual(USUAL_CAMERA);
  });
});

describe("dragging a corner", () => {
  it("zooms with the opposite corner held and the game's shape kept", () => {
    // Pull the bottom-right corner from (1280, 720) to (640, 360): half the size.
    const camera = zoomFromCorner(USUAL_CAMERA, "se", { x: 640, y: 360 }, null, frame);
    expect(camera).toEqual({ zoom: 2, x: 0.25, y: 0.25 });
    const rect = cameraFrameRect(camera, null, frame);
    expect(rect.x).toBeCloseTo(0, 6);
    expect(rect.y).toBeCloseTo(0, 6);
    expect(rect.width / rect.height).toBeCloseTo(1280 / 720, 6);
  });
  it("follows the farther of the two pointer distances", () => {
    // Pulled mostly downwards: the height decides.
    const camera = zoomFromCorner(USUAL_CAMERA, "nw", { x: 1200, y: 360 }, null, frame);
    expect(camera.zoom).toBe(2);
  });
  it("stops at 8× and at the whole picture", () => {
    expect(zoomFromCorner(USUAL_CAMERA, "se", { x: 1, y: 1 }, null, frame).zoom).toBe(8);
    expect(zoomFromCorner({ zoom: 2, x: 0.5, y: 0.5 }, "se", { x: 4000, y: 4000 }, null, frame)).toEqual(USUAL_CAMERA);
  });
});

describe("arrow keys", () => {
  it("move the aim by 1% or 10%, within the picture", () => {
    const start = { zoom: 2, x: 0.5, y: 0.5 };
    expect(nudgeCamera(start, 1, 0, false, null, frame)).toEqual({ zoom: 2, x: 0.51, y: 0.5 });
    expect(nudgeCamera(start, 0, -1, true, null, frame)).toEqual({ zoom: 2, x: 0.5, y: 0.4 });
    expect(nudgeCamera(start, 0, -9, true, null, frame)).toEqual({ zoom: 2, x: 0.5, y: 0.25 });
  });
});

describe("camera step values", () => {
  it("keeps where the camera was for a field the step leaves out", () => {
    expect(cameraOfStep({ zoom: 2 }, { zoom: 1.5, x: 0.3, y: 0.7 })).toEqual({ zoom: 2, x: 0.3, y: 0.7 });
    expect(cameraOfStep({}, null)).toEqual(USUAL_CAMERA);
    expect(cameraOfStep({ zoom: 20, x: -1 }, null)).toEqual({ zoom: 8, x: 0, y: 0.5 });
  });
  it("writes the frame's numbers into the step and says them plainly", () => {
    expect(withCamera({ id: "c", type: "camera", duration_ms: 600 }, { zoom: 1.75, x: 0.4, y: 0.6 }))
      .toEqual({ id: "c", type: "camera", duration_ms: 600, zoom: 1.75, x: 0.4, y: 0.6 });
    expect(zoomText(1.75)).toBe("×1.75");
    expect(aimText(0.405)).toBe("40.5%");
    expect(zoomText(1.75, "ru")).toBe("×1,75");
    expect(aimText(0.405, "ru")).toBe("40,5%");
  });
});

describe("tidy camera numbers", () => {
  it("rounds an aim at the edge toward the middle, never past the limit (story check: 'may be clamped')", () => {
    // Zoom 1.47 on a frame-sized picture: the limit is 0.5 / 1.47 = 0.34014.
    const camera = tidyCamera({ zoom: 1.4699, x: 0.3401, y: 0.66 }, null, frame);
    expect(camera.zoom).toBe(1.47);
    expect(camera.x).toBeGreaterThanOrEqual(0.5 / 1.47);
    expect(camera.x).toBe(0.341);
    expect(camera.y).toBeLessThanOrEqual(1 - 0.5 / 1.47);
    expect(tidyCamera({ zoom: 2, x: 0.25, y: 0.75 }, null, frame)).toEqual({ zoom: 2, x: 0.25, y: 0.75 });
  });
  it("keeps every corner drag inside the limits", () => {
    for (const pointer of [{ x: 0, y: 0 }, { x: 300, y: 170 }, { x: 977, y: 33 }, { x: 1279, y: 719 }]) {
      for (const corner of ["nw", "ne", "sw", "se"] as const) {
        const camera = zoomFromCorner(USUAL_CAMERA, corner, pointer, null, frame);
        const half = 0.5 / camera.zoom;
        expect(camera.x).toBeGreaterThanOrEqual(half - 1e-9);
        expect(camera.x).toBeLessThanOrEqual(1 - half + 1e-9);
        expect(camera.y).toBeGreaterThanOrEqual(half - 1e-9);
        expect(camera.y).toBeLessThanOrEqual(1 - half + 1e-9);
      }
    }
  });
});
