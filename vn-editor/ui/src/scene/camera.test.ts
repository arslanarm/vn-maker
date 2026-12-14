import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import { setCurrentLocale } from "../i18n";
import { createStep, stepSummary } from "./model";

const project: Project = {
  meta: { format_version: 5, title: "T", game_id: "t", start_scene: "s", variables: [] },
  characters: {},
  scenes: {},
};
const scene: Scene = {
  id: "s",
  title: "S",
  graph_pos: { x: 0, y: 0 },
  steps: [],
  exit: { type: "end" },
};

describe("camera steps", () => {
  it("creates camera and camera_shake steps with safe defaults", () => {
    const camera = createStep("camera", project, scene);
    expect(camera).toMatchObject({ type: "camera", zoom: 1, x: 0.5, y: 0.5, duration_ms: 0, wait: false });
    const shake = createStep("camera_shake", project, scene);
    expect(shake).toMatchObject({ type: "camera_shake", strength: 0.5, duration_ms: 300 });
  });

  it("formats localized camera step summaries", () => {
    setCurrentLocale("en");
    expect(
      stepSummary({ type: "camera", id: "c", zoom: 2, x: 0.3, y: 0.6, duration_ms: 800, easing: "ease_in_out" }),
    ).toBe("Camera ×2 → (0.3, 0.6), 800 ms");
    expect(
      stepSummary({ type: "camera_shake", id: "sh", strength: 0.4, duration_ms: 250 }),
    ).toBe("Camera shake 0.4 · 250 ms");
    setCurrentLocale("ru");
    expect(
      stepSummary({ type: "camera", id: "c", zoom: 2, x: 0.3, y: 0.6, duration_ms: 800 }),
    ).toBe("Камера ×2 → (0.3, 0.6), 800 мс");
    setCurrentLocale("en");
  });
});
