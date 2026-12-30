import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(),
}));

import { tauriApi } from "./real";
import { setCurrentLocale } from "../i18n";

describe("style client wrappers", () => {
  beforeEach(() => {
    invoke.mockReset();
    setCurrentLocale("en");
  });

  it("calls style_save with the style and the window's words, and returns file name or cancelled", async () => {
    invoke.mockResolvedValueOnce("night.vnstyle.json");
    await expect(tauriApi.styleSave('{"style_version":1}')).resolves.toBe(
      "night.vnstyle.json",
    );
    expect(invoke).toHaveBeenCalledWith("style_save", { style_json: '{"style_version":1}', title: "Save the style", filter: "VN-Maker style" });
    invoke.mockResolvedValueOnce("cancelled");
    await expect(tauriApi.styleSave("{}")).resolves.toBe("cancelled");
  });

  it("imports a style result or null and lists bundled presets", async () => {
    const result = {
      preset: { style_version: 1, id: "night", name: "Night", license: "MIT", theme: {} },
      issues: [],
    };
    invoke.mockResolvedValueOnce(result);
    await expect(tauriApi.styleImport()).resolves.toEqual(result);
    expect(invoke).toHaveBeenCalledWith("style_import", { title: "Choose a style file", filter: "VN-Maker style" });
    invoke.mockResolvedValueOnce(null);
    await expect(tauriApi.styleImport()).resolves.toBeNull();
    invoke.mockResolvedValueOnce([result.preset]);
    await expect(tauriApi.bundledStylePresets()).resolves.toEqual([result.preset]);
    expect(invoke).toHaveBeenCalledWith("bundled_style_presets");
  });

  it("localizes every failure code in en and ru and never throws raw objects", async () => {
    for (const code of ["style.too_large", "style.parse", "style.forbidden_key", "style.cancelled", "style.exists"]) {
      setCurrentLocale("en");
      invoke.mockRejectedValueOnce({ code, message: "raw host message" });
      let err = await tauriApi.styleSave("{}").catch((error: unknown) => error);
      expect(err).toMatchObject({ code });
      expect((err as { message: string }).message).not.toBe("raw host message");
      expect((err as { message: string }).message).not.toContain("[object Object]");
      const english = (err as { message: string }).message;

      setCurrentLocale("ru");
      invoke.mockRejectedValueOnce({ code, message: "raw host message" });
      err = await tauriApi.styleSave("{}").catch((error: unknown) => error);
      expect((err as { message: string }).message).not.toBe(english);
      expect((err as { message: string }).message).toMatch(/[А-Яа-яЁё]/);
    }
    setCurrentLocale("en");
    invoke.mockRejectedValueOnce({
      code: "style.missing_asset",
      issues: [
        {
          kind: "theme_missing_asset",
          field: "dialogue.box.image",
          params: { asset: "assets/images/missing.png" },
        },
      ],
    });
    const err = await tauriApi.styleImport().catch((error: unknown) => error);
    expect(err).toMatchObject({
      code: "style.missing_asset",
      message: expect.stringContaining("This style uses an image or sound"),
    });
    expect((err as { message: string }).message).not.toContain("assets/images/missing.png");
  });
});
