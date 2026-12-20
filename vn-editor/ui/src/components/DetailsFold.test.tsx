// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DetailsFold, showErrorDetails } from "./DetailsFold";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

describe("DetailsFold", () => {
  it("shows only in an error context, never in an ordinary panel", () => {
    expect(showErrorDetails("error", true)).toBe(true);
    expect(showErrorDetails("panel", true)).toBe(false);
    expect(showErrorDetails("error", false)).toBe(false);
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    act(() => root!.render(<DetailsFold details={{ code: "hotspot", path: "scenes.s.steps[0].hotspots[0]" }} context="panel" />));
    expect(host.querySelector('[data-testid="details-fold"]')).toBeNull();
  });

  it("is closed by default and copies code/path/raw text", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    act(() => root!.render(<DetailsFold details={{ code: "missing_asset", path: "steps[1].asset", raw: "missing file" }} />));
    const details = host.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")!.textContent).toContain("Details for bug reports");
    await act(async () => { (details.querySelector('[data-testid="details-copy"]') as HTMLButtonElement).click(); });
    expect(writeText).toHaveBeenCalledTimes(1);
    const text = writeText.mock.calls[0][0];
    expect(text).toContain("code: missing_asset");
    expect(text).toContain("path: steps[1].asset");
    expect(text).toContain("raw: missing file");
  });
});
