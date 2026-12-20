import { describe, expect, it } from "vitest";
import { aimText, backgroundToFrame, frameToBackground, cameraFrameRect, cameraFromFrameRect, cameraOfStep, clampCamera, clampToView, moveFrame, nudgeCamera, tidyCamera, withCamera, zoomFromCorner, zoomText, USUAL_CAMERA } from "./cameraFrame";
import zoneVectors from "./zone-camera-vectors.json";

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

describe("zone coordinates: picture <-> game frame (#4nnjevcw)", () => {
  // The player's `hotspots::world_to_screen`, written out separately so the
  // editor's maths is checked against it, not against itself.
  const player = (p: { x: number; y: number }, camera: { zoom: number; x: number; y: number }, bg: { width: number; height: number } | null, frame: { width: number; height: number }) => {
    const cam = clampToView(camera, bg, frame);
    const scale = bg ? Math.max(frame.width / bg.width, frame.height / bg.height) : 1;
    const ww = bg ? bg.width * scale : frame.width;
    const wh = bg ? bg.height * scale : frame.height;
    return { x: (frame.width * 0.5 + (p.x * ww - cam.x * ww) * cam.zoom) / frame.width, y: (frame.height * 0.5 + (p.y * wh - cam.y * wh) * cam.zoom) / frame.height };
  };
  const frame = { width: 1280, height: 720 };
  const wide = { width: 1920, height: 1080 };
  const tall = { width: 1000, height: 1000 };
  const cases = [
    { name: "zoom 1", camera: { zoom: 1, x: 0.5, y: 0.5 }, bg: wide },
    { name: "×1.48 off-centre", camera: { zoom: 1.48, x: 0.38, y: 0.42 }, bg: wide },
    { name: "×3 at the edge (clamped)", camera: { zoom: 3, x: 0.99, y: 0.01 }, bg: tall },
    { name: "×2 without a background", camera: { zoom: 2, x: 0.3, y: 0.7 }, bg: null },
  ];
  const pointers = [{ x: 0, y: 0 }, { x: 0.1, y: 0.2 }, { x: 0.34, y: 0.6 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }];

  for (const { name, camera, bg } of cases) {
    it(`${name}: pointer -> picture -> game frame lands on the pointer`, () => {
      for (const pointer of pointers) {
        const stored = frameToBackground(pointer, camera, bg, frame);
        const shown = player(stored, camera, bg, frame);
        expect(shown.x).toBeCloseTo(pointer.x, 9);
        expect(shown.y).toBeCloseTo(pointer.y, 9);
        const back = backgroundToFrame(stored, camera, bg, frame);
        expect(back.x).toBeCloseTo(pointer.x, 9);
        expect(back.y).toBeCloseTo(pointer.y, 9);
      }
    });
  }

  it("zoom 1 on a picture of the frame's shape changes nothing", () => {
    const same = frameToBackground({ x: 0.1, y: 0.34 }, USUAL_CAMERA, wide, frame);
    expect(same.x).toBeCloseTo(0.1, 12);
    expect(same.y).toBeCloseTo(0.34, 12);
  });

  it("QA F1: a zone drawn at x 0.10..0.34 under ×1.48 is stored inside the camera's window", () => {
    const camera = { zoom: 1.48, x: 0.38, y: 0.42 };
    const left = frameToBackground({ x: 0.1, y: 0.5 }, camera, wide, frame).x;
    const right = frameToBackground({ x: 0.34, y: 0.5 }, camera, wide, frame).x;
    // The window is 1/1.48 of the picture wide, starting at 0.38 - 0.5/1.48.
    const windowLeft = 0.38 - 0.5 / 1.48;
    expect(left).toBeCloseTo(windowLeft + 0.1 / 1.48, 9);
    expect(right).toBeCloseTo(windowLeft + 0.34 / 1.48, 9);
  });

  it("the edge camera is clamped first, like the player", () => {
    const camera = { zoom: 3, x: 0.99, y: 0.01 };
    const corner = frameToBackground({ x: 1, y: 0 }, camera, tall, frame);
    // A square picture covering 1280×720 is 1280×1280: the window's top-right
    // corner sits on the picture's top-right corner.
    expect(corner.x).toBeCloseTo(1, 9);
    expect(corner.y).toBeCloseTo(0, 9);
  });
});

describe("the shared zone/camera vectors (also checked by vn-player, #4nnjevcw)", () => {
  for (const vector of zoneVectors.cases) {
    it(`${vector.name}: frame rect and points -> the expected picture values`, () => {
      const { camera, background, frame } = vector;
      const r = vector.frame_rect;
      const a = frameToBackground({ x: r.x, y: r.y }, camera, background, frame);
      const b = frameToBackground({ x: r.x + r.w, y: r.y + r.h }, camera, background, frame);
      expect(a.x).toBeCloseTo(vector.picture_rect.x, 5);
      expect(a.y).toBeCloseTo(vector.picture_rect.y, 5);
      expect(b.x - a.x).toBeCloseTo(vector.picture_rect.w, 5);
      expect(b.y - a.y).toBeCloseTo(vector.picture_rect.h, 5);
      vector.frame_points.forEach((point, i) => {
        const stored = frameToBackground(point, camera, background, frame);
        expect(stored.x).toBeCloseTo(vector.picture_points[i].x, 5);
        expect(stored.y).toBeCloseTo(vector.picture_points[i].y, 5);
      });
    });
  }
});

describe("zone coordinates: more cameras and frames (#4nnjevcw)", () => {
  const wide = { width: 1920, height: 1080 };
  it("×2: picture -> frame -> picture is the same point", () => {
    const camera = { zoom: 2, x: 0.6, y: 0.45 };
    for (const p of [{ x: 0.3, y: 0.3 }, { x: 0.55, y: 0.6 }, { x: 0.9, y: 0.1 }]) {
      const back = frameToBackground(backgroundToFrame(p, camera, wide, { width: 1280, height: 720 }), camera, wide, { width: 1280, height: 720 });
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
  });

  it("a 4:3 preview shows the same picture point elsewhere; the stored point does not change", () => {
    const camera = { zoom: 1.48, x: 0.7, y: 0.4 };
    const stored = { x: 0.5, y: 0.35 };
    const sixteen = backgroundToFrame(stored, camera, wide, { width: 1280, height: 720 });
    const four = backgroundToFrame(stored, camera, wide, { width: 960, height: 720 });
    expect(Math.abs(sixteen.x - four.x)).toBeGreaterThan(0.01);
    for (const frame of [{ width: 1280, height: 720 }, { width: 960, height: 720 }]) {
      const back = frameToBackground(backgroundToFrame(stored, camera, wide, frame), camera, wide, frame);
      expect(back.x).toBeCloseTo(stored.x, 9);
      expect(back.y).toBeCloseTo(stored.y, 9);
    }
  });

  it("a zone partly outside the camera's frame is not cut: frame values may leave 0..1", () => {
    const camera = { zoom: 2, x: 0.5, y: 0.5 };
    const frame = { width: 1280, height: 720 };
    // The window is 0.25..0.75 of the picture; this zone starts left of it.
    const corner = { x: 0.1, y: 0.4 };
    const shown = backgroundToFrame(corner, camera, wide, frame);
    expect(shown.x).toBeLessThan(0);
    const back = frameToBackground(shown, camera, wide, frame);
    expect(back.x).toBeCloseTo(0.1, 9);
    expect(back.y).toBeCloseTo(0.4, 9);
  });
});
