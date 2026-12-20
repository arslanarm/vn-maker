// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { titleIsTruncated, TruncatedTitle } from "./TruncatedTitle";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  delete (HTMLElement.prototype as unknown as { scrollWidth?: number }).scrollWidth;
  delete (HTMLElement.prototype as unknown as { clientWidth?: number }).clientWidth;
});

describe("TruncatedTitle", () => {
  it("treats only a real overflow as truncation", () => {
    expect(titleIsTruncated(181, 180)).toBe(true);
    expect(titleIsTruncated(180.4, 180)).toBe(false);
    expect(titleIsTruncated(120, 180)).toBe(false);
  });

  it("adds the full title on hover only when the title is cut off", () => {
    let scrollWidth = 240;
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get: () => scrollWidth });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 180 });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(createElement(TruncatedTitle, { text: "Ваша первая новелла", testId: "t" })));
    const title = host.querySelector<HTMLElement>('[data-testid="t"]')!;
    expect(title.textContent).toBe("Ваша первая новелла");
    expect(title.getAttribute("title")).toBe("Ваша первая новелла");
    expect(title.getAttribute("role")).toBe("heading");
    expect(title.tabIndex).toBe(0);

    act(() => root!.unmount());
    root = null;
    scrollWidth = 120;
    root = createRoot(host);
    act(() => root!.render(createElement(TruncatedTitle, { text: "VN", testId: "t" })));
    const short = host.querySelector('[data-testid="t"]')!;
    expect(short.getAttribute("title")).toBeNull();
    expect(short.getAttribute("role")).toBe("heading");
    expect(short.getAttribute("tabindex")).toBeNull();
  });
});
