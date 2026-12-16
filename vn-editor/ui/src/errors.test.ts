import { afterEach, describe, expect, it, vi } from "vitest";
import { errorMessage, previewErrorInfo } from "./errors";
import { setCurrentLocale } from "./i18n";

afterEach(() => setCurrentLocale("en"));

describe("errorMessage", () => {
  it("reads Error, string and Tauri CommandError forms", () => {
    expect(errorMessage(new Error("disk full"))).toBe("disk full");
    expect(errorMessage("plain text")).toBe("plain text");
    expect(errorMessage({ code: "io.open", message: "raw backend message", details: "/tmp/missing" })).toBe(
      "The project folder couldn’t be opened. It may have been moved or deleted. Locate the folder again and try opening it.",
    );
    expect(errorMessage({ error: "wrapped failure" })).toBe("wrapped failure");
  });

  it("keeps legacy/unknown CommandError messages instead of mapping them to another catalog text", () => {
    expect(errorMessage({ code: "conflict", message: "An export is already running." })).toBe(
      "An export is already running.",
    );
    expect(errorMessage({ code: "not_found", message: "No export has run yet." })).toBe(
      "No export has run yet.",
    );
    expect(errorMessage({ code: "io", message: "Cannot start the build: denied" })).toBe(
      "Cannot start the build: denied",
    );
    expect(errorMessage({ code: "unsupported", message: "Unknown template target." })).toBe(
      "Unknown template target.",
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(errorMessage({ code: "legacy_code" })).toBe(
        "Something went wrong (code: legacy_code).",
      );
      expect(logged).toHaveBeenCalledWith({ code: "legacy_code" });
    } finally {
      logged.mockRestore();
    }
    setCurrentLocale("ru");
    expect(errorMessage({ code: "conflict", message: "An export is already running." })).toBe(
      "An export is already running.",
    );
  });

  it("never shows JSON or [object Object] for unknown objects", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const coded = { code: "io.save", details: { path: "/tmp/x" } };
      expect(errorMessage(coded)).toBe(
        "The project couldn’t be saved. Check that the project folder is writable and try again.",
      );
      expect(errorMessage({})).toBe("Something went wrong.");
      expect(logged).toHaveBeenLastCalledWith({});
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(errorMessage(cyclic)).toBe("Something went wrong.");
      expect(logged).toHaveBeenLastCalledWith(cyclic);
      expect(errorMessage([1, 2])).toBe("Something went wrong.");
      expect(errorMessage(42)).toBe("42");
      expect(errorMessage(null)).toBe("null");
      setCurrentLocale("ru");
      expect(errorMessage({ code: "io.save" })).toBe(
        "Проект не удалось сохранить. Проверьте, доступна ли папка проекта для записи, и попробуйте снова.",
      );
      expect(errorMessage({})).toBe("Что-то пошло не так.");
    } finally {
      logged.mockRestore();
    }
  });
});

describe("previewErrorInfo", () => {
  it("extracts plain messages from strings, Error, {message} and {error}", () => {
    expect(previewErrorInfo("Preview template is missing.")).toEqual({
      message: "Preview template is missing.",
      openProblems: false,
      source: null,
    });
    expect(previewErrorInfo(new Error("Cannot open preview")).message).toBe(
      "Cannot open preview",
    );
    expect(previewErrorInfo({ message: "disk full" }).message).toBe("disk full");
    expect(previewErrorInfo({ error: "wrapped" }).message).toBe("wrapped");
    expect(previewErrorInfo({ error: { message: "nested" } }).message).toBe("nested");
    expect(previewErrorInfo({ code: "io", message: "write failed" })).toMatchObject({
      message: "write failed",
      openProblems: false,
    });
  });

  it("turns CommandError validation and pack failures into Problems messages", () => {
    expect(
      previewErrorInfo({ code: "validation", message: "invalid project snapshot" }),
    ).toMatchObject({ message: expect.stringMatching(/Project has problems/), openProblems: true, source: "project" });
    expect(
      previewErrorInfo("theme has 1 blocking problem(s): title.decorations[0].position.y must be between 0 and 1 (got -0.3)."),
    ).toMatchObject({ message: expect.stringMatching(/Theme has problems/), openProblems: true, source: "theme" });
    expect(
      previewErrorInfo("project has 2 blocking problem(s): scene x is unreachable"),
    ).toMatchObject({ message: expect.stringMatching(/Project has problems/), openProblems: true, source: "project" });
    expect(previewErrorInfo("screens has 1 blocking problem(s): duplicate id")).toMatchObject({
      message: expect.stringMatching(/Screens have problems/),
      openProblems: true,
      source: "screens",
    });
    expect(previewErrorInfo("theme.json: unknown field `foo` at line 3")).toEqual({
      message: "theme.json: unknown field `foo` at line 3",
      openProblems: false,
      source: null,
    });
    expect(previewErrorInfo("screens.json: unknown field `bar` at line 3")).toEqual({
      message: "screens.json: unknown field `bar` at line 3",
      openProblems: false,
      source: null,
    });
  });

  it("classifies structured validator issues for project, theme and screens", () => {
    const themeIssue = {
      severity: "error",
      kind: "theme_value",
      field: "title.decorations[0].position.y",
      message: "title.decorations[0].position.y must be between 0 and 1 (got -0.3).",
    };
    const object = { code: "validation", message: "preview validation failed", issues: [themeIssue] };
    expect(previewErrorInfo(object)).toMatchObject({
      message: "Theme has problems — open Problems to fix them.",
      openProblems: true,
      source: "theme",
    });
    expect(previewErrorInfo([themeIssue])).toMatchObject({ source: "theme", openProblems: true });
    expect(JSON.stringify(previewErrorInfo(JSON.stringify(object)))).not.toContain("title.decorations");
    expect(JSON.stringify(previewErrorInfo(object))).not.toContain("field");
    expect(
      previewErrorInfo({
        issues: [{ severity: "error", kind: "screens_invalid", field: "jukebox", message: "bad track" }],
      }),
    ).toMatchObject({ message: expect.stringMatching(/Screens have problems/), source: "screens" });
    expect(
      previewErrorInfo({
        details: {
          issues: [{ severity: "error", kind: "missing_start_scene", field: "meta.start_scene", message: "missing" }],
        },
      }),
    ).toMatchObject({ message: expect.stringMatching(/Project has problems/), source: "project" });
  });

  it("translates validation messages to Russian and back", () => {
    setCurrentLocale("ru");
    expect(previewErrorInfo({ code: "validation", issues: [{ kind: "theme_value", message: "bad" }] }).message)
      .toBe("В теме есть проблемы — откройте «Проблемы», чтобы исправить их.");
    expect(previewErrorInfo("screens has 1 blocking problem(s): broken").message).toBe(
      "В экранах есть проблемы — откройте «Проблемы», чтобы исправить их.",
    );
    setCurrentLocale("en");
    expect(previewErrorInfo({ code: "validation", message: "bad project" }).message).toBe(
      "Project has problems — open Problems to fix them.",
    );
  });

  it("never returns [object Object] for odd shapes or non-validation errors", () => {
    for (const input of [{}, [], { message: { nested: true } }, null, undefined, Symbol("x"), () => 1]) {
      const result = previewErrorInfo(input);
      expect(result.message).not.toContain("[object Object]");
      expect(result.message.length).toBeGreaterThan(0);
    }
    const swap = previewErrorInfo("Preview swap failed: invalid JSON");
    expect(swap).toEqual({
      message: "Preview swap failed: invalid JSON",
      openProblems: false,
      source: null,
    });
    expect(previewErrorInfo({ code: "validation", message: "invalid preview generation id" }).openProblems).toBe(false);
  });
});
