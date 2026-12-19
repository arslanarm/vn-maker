// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCurrentLocale } from "../i18n";
import { FormatControls } from "./StageFormat";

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

function render(context: "line" | "answer") {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(FormatControls, {
    state: {},
    edit: vi.fn(),
    wait: 0,
    words: true,
    variant: "panel",
    context,
  })));
  return host;
}

describe("FormatControls contexts", () => {
  it("keeps bold, colour, size, font and movement for answers, without speed or pause", () => {
    const panel = render("answer");
    const buttons = [...panel.querySelectorAll('[role="radio"]')].map((radio) => radio.textContent);
    expect(buttons).toContain("Still");
    expect(buttons).toContain("Shake");
    expect(buttons).toContain("Wave");
    expect(panel.textContent).not.toContain("Typing speed");
    expect(panel.querySelector('[aria-label="Pause before the next word"]')).toBeNull();
    expect(panel.querySelector('[aria-label="Bold"]')).not.toBeNull();
    expect(panel.querySelector('[aria-label="Letter colour"]')).not.toBeNull();
    expect(panel.querySelector('[aria-label="Letter size"]')).not.toBeNull();
    expect(panel.querySelector('[aria-label="Font"]')).not.toBeNull();
  });

  it("keeps typing speed and pause for lines", () => {
    const panel = render("line");
    expect(panel.textContent).toContain("Typing speed");
    expect(panel.querySelector('[aria-label="Pause before the next word"]')).not.toBeNull();
  });
});
