// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import type { Theme } from "../api/types";
import { useEditor } from "../store";
import { setCurrentLocale } from "../i18n";
import { LineForm, type LineStepData } from "./LineForm";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  setCurrentLocale("en");
});

const project = {
  meta: { format_version: 9, title: "Probe", game_id: "probe", start_scene: "s", variables: [] },
  characters: { anna: { id: "anna", display_name: "Anna", expressions: { neutral: "assets/anna.png" }, talk: {} } },
  scenes: { s: { id: "s", title: "S", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } } },
} as unknown as Project;

function render(initial: LineStepData, variant: "panel" | "substep" = "panel") {
  const seen: { step: LineStepData | null } = { step: null };
  function Harness() {
    const [step, setStep] = useState<LineStepData>(initial);
    seen.step = step;
    return createElement(LineForm, {
      project,
      sceneId: "s",
      step,
      variant,
      fieldPrefix: variant === "substep" ? "hotspots[0].then.examine.steps[0]." : "",
      onChange: (next: Step) => setStep(next as LineStepData),
    });
  }
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  useEditor.setState({
    snapshot: { project, theme: { captions: { styles: { default: {} } } } as unknown as Theme, screens: null, assets: [], issues: [] },
    path: "probe",
    tab: "scenes",
  });
  act(() => root!.render(createElement(Harness)));
  return { container: host, seen };
}

const caption: LineStepData = { type: "line", id: "cap", text: "", presentation: "caption", caption_style: "default" } as LineStepData;
const box: LineStepData = { type: "line", id: "box", text: "Hi", speaker: "anna" } as LineStepData;

describe("LineForm rows", () => {
  it("renders Show as and Caption style once for a caption in the stage panel", () => {
    const { container } = render(caption, "panel");
    expect(container.querySelectorAll('[role="radiogroup"][aria-label="Show as"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="stage-caption-style"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="stage-panel-speaker"]')).toHaveLength(0);
  });

  it("renders Show as once for a dialogue line and no Caption style", () => {
    const { container } = render(box, "panel");
    expect(container.querySelectorAll('[role="radiogroup"][aria-label="Show as"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="stage-caption-style"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="stage-panel-speaker"]')).toHaveLength(1);
  });

  it("keeps one pair for a caption line sub-step while typing ten characters", () => {
    const { container, seen } = render(caption, "substep");
    const area = container.querySelector<HTMLTextAreaElement>('[data-testid="substep-line-text"]')!;
    expect(container.querySelectorAll('[role="radiogroup"][aria-label="Show as"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="stage-caption-style"]')).toHaveLength(1);
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(area, "Ten chars!");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(seen.step?.text).toBe("Ten chars!");
    expect(container.querySelectorAll('[role="radiogroup"][aria-label="Show as"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="stage-caption-style"]')).toHaveLength(1);
  });

  it("renders Show as once for a dialogue line sub-step", () => {
    const { container } = render(box, "substep");
    expect(container.querySelectorAll('[role="radiogroup"][aria-label="Show as"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="stage-caption-style"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="substep-line-speaker"]')).toHaveLength(1);
  });
});
