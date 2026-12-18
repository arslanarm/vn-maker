// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { PreviewErrorNotice } from "./PreviewErrorNotice";
import { setCurrentLocale } from "../i18n";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; setCurrentLocale("en"); });

describe("PreviewErrorNotice raw player string", () => {
  for (const [locale, plain] of [["en", "The preview couldn’t start"], ["ru", "Превью не запустилось"]] as const) {
    it(`shows a plain sentence with raw text only in Details (${locale})`, () => {
      setCurrentLocale(locale);
      host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
      act(() => root!.render(<PreviewErrorNotice error="raw player exploded: code 42" testId="preview-err" />));
      const box = host.querySelector('[data-testid="preview-err"]')!;
      const main = box.querySelector("span")!.textContent ?? "";
      expect(main).toContain(plain);
      expect(main).not.toContain("raw player exploded");
      const details = box.querySelector("details")!;
      expect(details.open).toBe(false);
      expect(details.textContent).toContain("raw player exploded: code 42");
    });
  }
});
