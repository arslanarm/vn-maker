// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorNotice } from "./ErrorNotice";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

describe("ErrorNotice", () => {
  it("shows the presenter message with a closed copyable DetailsFold for structured errors", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    act(() => root!.render(<ErrorNotice error={{ code: "asset.import.not_kind", params: { name: "cover.png", kind: "audio" }, raw: "cover.png is not a audio file" }} testId="err" />));
    const box = host.querySelector('[data-testid="err"]')!;
    expect(box.textContent).toContain("isn’t an audio file");
    const fold = box.querySelector("details")!;
    expect(fold.open).toBe(false);
    await act(async () => { (fold.querySelector('[data-testid="details-copy"]') as HTMLButtonElement).click(); });
    expect(writeText.mock.calls[0][0]).toContain("code: asset.import.not_kind");
  });
});
