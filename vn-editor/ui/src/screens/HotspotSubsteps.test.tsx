// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorApi } from "../api/types";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import { createStep } from "../scene/model";
import { useEditor } from "../store";
import { HOTSPOT_SUBSTEP_TYPES } from "../visual/HotspotFields";
import { StepForm } from "./SceneEditor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scene: Scene = { id: "s", title: "S", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } };
const other: Scene = { id: "t", title: "T", graph_pos: { x: 10, y: 0 }, steps: [], exit: { type: "end" } };
const project = {
  meta: {
    format_version: 5,
    title: "Probe",
    game_id: "probe",
    start_scene: "s",
    variables: [{ id: "flag", kind: "bool", default: false }],
  },
  characters: {
    anna: { id: "anna", display_name: "Anna", expressions: { neutral: "assets/anna.png" }, talk: {} },
  },
  scenes: { s: scene, t: other },
} as unknown as Project;

describe("hotspot examine sub-step forms", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useEditor.setState({
      snapshot: { project, theme: null, screens: null, assets: [], issues: [] },
      api: { assetPreview: vi.fn(async () => ""), previewStill: vi.fn(async () => ({ url: "", mock: true })) } as unknown as EditorApi,
      infoMock: true,
      path: "probe",
      tab: "scenes",
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  for (const type of HOTSPOT_SUBSTEP_TYPES) {
    it(`renders a non-empty form for the "${type}" sub-step`, () => {
      const step = createStep(type, project, scene);
      act(() => {
        root.render(createElement(StepForm, {
          project,
          scene,
          step,
          assets: [],
          theme: null,
          onChange: () => undefined,
          fieldPrefix: "hotspots[0].then.examine.steps[0].",
        }));
      });
      expect(container.querySelector("input, select, textarea, button")).not.toBeNull();
      if (type === "line") {
        expect(container.querySelector('[data-issue-field="hotspots[0].then.examine.steps[0].speaker"]')).not.toBeNull();
        expect(container.querySelector('[data-issue-field="hotspots[0].then.examine.steps[0].text"]')).not.toBeNull();
      }
    });
  }
});
