// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreErrorBanner } from "./StoreErrorBanner";
import { I18nProvider, useI18n } from "../I18nProvider";
import { setCurrentLocale } from "../i18n";
import { apiErrorFields, presentStoreError, textErrorFields } from "../state/storeError";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; setCurrentLocale("en"); });

const startError = {
  code: "preview.start",
  target: { kind: "project_field", field: "start_scene" },
  raw: "unknown scene \"gone\"",
  message: "Cannot start preview: raw",
};

describe("store error source", () => {
  it("keeps the source so the message follows the locale", () => {
    setCurrentLocale("en");
    const fields = apiErrorFields(startError);
    expect(fields.error).toContain("The preview couldn’t start");
    setCurrentLocale("ru");
    const view = presentStoreError(fields.errorSource);
    expect(view.message).toContain("Превью не запустилось");
    expect(view.action?.label).toBe("Открыть «Проект» → «Стартовая сцена»");
    expect(view.details?.code).toBe("preview.start");
  });

  it("wraps the presented message and re-renders i18n texts", () => {
    const wrapped = apiErrorFields({ code: "io.save", params: {} }, { wrap: "assets.renameSaveFailed" });
    setCurrentLocale("ru");
    expect(presentStoreError(wrapped.errorSource).message).toContain("Проект не удалось сохранить");
    const text = textErrorFields("error.needScene");
    setCurrentLocale("en");
    expect(presentStoreError(text.errorSource).message).not.toBe(text.error);
  });

  it("uses the fallback text for errors without a catalog entry", () => {
    const fields = apiErrorFields("player exploded", { fallback: "Plain fallback" });
    expect(fields.error).toBe("Plain fallback");
    expect(presentStoreError(fields.errorSource).details).toBeUndefined();
  });
});

describe("StoreErrorBanner", () => {
  let switchLocale: ((locale: "en" | "ru") => void) | null = null;
  function LocaleHandle() { switchLocale = useI18n().setLocale; return null; }
  function render(onDismiss = vi.fn()) {
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    const { errorSource } = apiErrorFields(startError);
    act(() => root!.render(<I18nProvider><LocaleHandle /><StoreErrorBanner source={errorSource} onDismiss={onDismiss} /></I18nProvider>));
    return host.querySelector('[data-testid="error-banner"]')!;
  }

  it("renders text · action · closed Details · Dismiss in that order", () => {
    const banner = render();
    const kinds = Array.from(banner.children).map((child) =>
      child.classList.contains("error-notice-message") ? "text"
        : child.getAttribute("data-testid") === "error-banner-action" ? "action"
        : child.tagName === "DETAILS" ? "details" : "dismiss");
    expect(kinds).toEqual(["text", "action", "details", "dismiss"]);
    expect(banner.querySelector("button[data-testid=error-banner-action]")!.textContent).toBe("Open Project → Start scene");
    const fold = banner.querySelector("details")!;
    expect(fold.open).toBe(false);
    expect(fold.textContent).toContain("code: preview.start");
    expect(banner.querySelector(".error-notice-message")!.textContent).not.toContain("Cannot start preview");
  });

  it("re-renders in Russian when the locale switches", () => {
    const banner = render();
    act(() => switchLocale!("ru"));
    expect(banner.querySelector(".error-notice-message")!.textContent).toContain("Превью не запустилось");
    expect(banner.querySelector("summary")!.textContent).toBe("Подробности для сообщения об ошибке");
  });
});
