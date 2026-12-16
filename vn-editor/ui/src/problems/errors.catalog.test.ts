import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  APP_ERROR_MESSAGES,
  ISSUE_MESSAGES,
  TARGET_ACTIONS,
  presentError,
  presentIssue,
  targetActionLabel,
  type PlainLocale,
} from "./present";
import {
  app_error_manifest,
  initSync,
  issue_code_manifest,
  none_target_exceptions,
} from "../wasm/vn_core_wasm.js";
import type { Issue } from "../gen/Issue";
import type { FixTarget } from "../gen/FixTarget";
import type { FixTargetKind } from "../gen/FixTargetKind";
import fixtureIssues from "./__fixtures__/issues.json";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});

interface ManifestEntry {
  code: string;
  kind: string;
  reason?: string | null;
  target_kind: FixTargetKind;
}

const manifest = JSON.parse(issue_code_manifest()) as ManifestEntry[];
const appManifest = JSON.parse(app_error_manifest()) as Array<{ code: string }>;
const noneExceptions = JSON.parse(none_target_exceptions()) as Array<[string, string]>;
const kinds: FixTargetKind[] = [
  "story_field",
  "story_scene",
  "theme_field",
  "theme_reset",
  "screens_field",
  "screens_element",
  "asset",
  "project_field",
  "export_target",
  "project_folder",
  "none",
];

const sampleValues: Record<string, string> = {
  scene: "Rooftop",
  step: "3",
  id: "sample_id",
  character: "Anna",
  expression: "smile",
  variable: "met_anna",
  target: "hallway",
  value: "42",
  actual: "7",
  expected: "number",
  allowed: "16:9, 4:3",
  kind: "fade",
  min: "1",
  max: "10",
  length: "201",
  style: "bold",
  placeholder: "NAME",
  zoom: "2",
  detail: "sample",
  frames: "7 frames",
};

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

function sampleParams(code: string, locale: PlainLocale): Record<string, string> {
  const template = ISSUE_MESSAGES[code];
  const text = locale === "ru" ? template.ru : template.en;
  const params: Record<string, string> = {};
  for (const key of placeholders(text)) params[key] = sampleValues[key] ?? "sample";
  if (text.includes("{frames}")) params.actual = "7";
  return params;
}

function sampleTarget(kind: FixTargetKind): FixTarget {
  switch (kind) {
    case "story_field":
      return { kind, sceneId: "start", stepIndex: 0, field: "asset" };
    case "story_scene":
      return { kind, sceneId: "start" };
    case "theme_field":
      return { kind, path: "screen.base_width" };
    case "theme_reset":
      return { kind };
    case "screens_field":
      return { kind, path: "help[0].title" };
    case "screens_element":
      return { kind, elementId: "splash.text.0" };
    case "asset":
      return { kind, assetPath: "assets/images/bg.png" };
    case "project_field":
      return { kind, field: "start_scene" };
    case "export_target":
      return { kind, target: "web" };
    case "project_folder":
      return { kind };
    case "none":
      return { kind, reason: "global" };
  }
}

function forbiddenCheck(message: string, issue: Issue, code: string): void {
  expect(message).not.toContain("undefined");
  expect(message).not.toMatch(/\{[a-zA-Z_]\w*\}/);
  expect(message).not.toMatch(/assets\//);
  expect(message).not.toMatch(/serde|os error|theme\.json|screens\.json/i);
  expect(message).not.toContain(code);
  if (/[.[/]/.test(issue.field)) expect(message).not.toContain(issue.field);
}

describe("plain error catalog coverage", () => {
  it("covers every manifest code with en/ru templates and matching placeholders", () => {
    const codes = manifest.map((entry) => entry.code).sort();
    expect(Object.keys(ISSUE_MESSAGES).sort()).toEqual(codes);
    for (const entry of manifest) {
      const template = ISSUE_MESSAGES[entry.code];
      expect(template, entry.code).toBeDefined();
      expect(template.en.trim().length, entry.code).toBeGreaterThan(0);
      expect(template.ru.trim().length, entry.code).toBeGreaterThan(0);
      expect(placeholders(template.en), entry.code).toEqual(placeholders(template.ru));
      for (const locale of ["en", "ru"] as const) {
        const params = sampleParams(entry.code, locale);
        const issue: Issue = {
          severity: "warning",
          kind: entry.kind as Issue["kind"],
          reason: entry.reason ?? undefined,
          scene: "start",
          step: 0,
          field: "theme.dialogue.box.layout.width",
          message: "raw backend message",
          params,
          target: sampleTarget(entry.target_kind),
        };
        const presented = presentIssue(issue, locale);
        expect(presented.code, entry.code).toBe(entry.code);
        expect(presented.message.trim().length, `${entry.code} ${locale}`).toBeGreaterThan(0);
        forbiddenCheck(presented.message, issue, entry.code);
        if (entry.target_kind === "none") {
          expect(presented.action, entry.code).toBeUndefined();
        } else {
          expect(presented.action?.label, entry.code).toBe(
            targetActionLabel(issue.target, locale),
          );
        }
        expect(presented.details.code).toBe(entry.code);
        expect(presented.details.path).toBe(issue.field);
        expect(presented.details.raw).toBe(issue.message);
      }
    }
  });

  it("has a label, handler and en/ru text for every FixTarget kind", () => {
    for (const kind of kinds) {
      const entry = TARGET_ACTIONS[kind];
      expect(entry, kind).toBeDefined();
      expect(entry.en.trim().length, kind).toBeGreaterThan(0);
      expect(entry.ru.trim().length, kind).toBeGreaterThan(0);
      expect(entry.handler.trim().length, kind).toBeGreaterThan(0);
      expect(entry.en).not.toBe(entry.ru);
    }
    expect(TARGET_ACTIONS.none.handler).toBe("ignoreTarget");
  });

  it("presents export/preview app errors with plain counts, actions and raw details", () => {
    const validation = presentError(
      {
        code: "export.validation",
        params: { count: "2" },
        target: { kind: "theme_field", path: "screen.base_width" },
        raw: "theme has 2 blocking problem(s): raw path",
      },
      "en",
    );
    expect(validation.message).toContain("2 problems");
    expect(validation.action?.label).toBe("Open Problems");
    expect(validation.details.raw).toContain("raw path");
    expect(validation.message).not.toContain("raw path");

    const ru = presentError(
      {
        code: "export.validation",
        params: { count: "2" },
        target: { kind: "theme_field", path: "screen.base_width" },
      },
      "ru",
    );
    expect(ru.message).toContain("2 проблемы");
    expect(
      presentError(
        { code: "export.validation", params: { count: "1" }, target: { kind: "theme_field", path: "x" } },
        "ru",
      ).message,
    ).toContain("1 проблему");
    expect(ru.action?.label).toContain("Проблемы");

    const outdated = presentError(
      {
        code: "export.outdated_template",
        target: { kind: "export_target", target: "linux", action: "build_templates" },
        raw: "supports format v7, project v8",
      },
      "en",
    );
    expect(outdated.action?.label).toBe("Build templates");
    expect(outdated.details.raw).toContain("format v7");
    expect(outdated.message).not.toContain("format v7");

    const release = presentError(
      { code: "export.outdated_template", target: { kind: "export_target", target: "web", action: "reinstall" } },
      "ru",
    );
    expect(release.action?.label).toContain("Переустановить");

    const preview = presentError(
      {
        code: "preview.start",
        target: { kind: "project_field", field: "start_scene" },
        raw: "unknown scene `start`",
      },
      "ru",
    );
    expect(preview.action?.label).toContain("Стартовая сцена");
    expect(preview.message).toContain("стартовая сцена");
    expect(preview.message).not.toContain("unknown scene");
  });

  it("formats Russian frame counts with proper plurals for 1/2/5/21", () => {
    const samples: Array<[number, string]> = [
      [1, "1 кадр"],
      [2, "2 кадра"],
      [5, "5 кадров"],
      [21, "21 кадр"],
    ];
    for (const [count, expected] of samples) {
      const issue: Issue = {
        severity: "warning",
        kind: "animation_frames",
        reason: "frame_count",
        field: "assets/images/a.anim.json",
        message: "raw",
        params: { actual: String(count), path: "assets/images/a.anim.json" },
        target: { kind: "asset", assetPath: "assets/images/a.anim.json" },
      };
      expect(presentIssue(issue, "ru").message).toContain(expected);
    }
    const en = presentIssue(
      {
        severity: "warning",
        kind: "animation_frames",
        reason: "frame_count",
        field: "x",
        message: "raw",
        params: { actual: "1" },
        target: { kind: "asset", assetPath: "x" },
      },
      "en",
    );
    expect(en.message).toContain("1 frame;");
  });

  it("has a fixture for every manifest reason (bare family kinds excepted)", () => {
    const fixtureCodes = new Set(
      (fixtureIssues as unknown as Issue[]).map((issue) =>
        issue.reason ? `${issue.kind}.${issue.reason}` : issue.kind,
      ),
    );
    const familyKinds = new Set(manifest.filter((entry) => entry.reason).map((entry) => entry.kind));
    for (const entry of manifest) {
      if (!entry.reason && familyKinds.has(entry.kind)) continue;
      expect(fixtureCodes.has(entry.code), `missing fixture for ${entry.code}`).toBe(true);
    }
  });

  it("renders every real fixture issue en/ru without raw technical text or empty slots", () => {
    const manifestCodes = new Set(manifest.map((entry) => entry.code));
    for (const raw of fixtureIssues as unknown as Issue[]) {
      const code = raw.reason ? `${raw.kind}.${raw.reason}` : raw.kind;
      expect(manifestCodes.has(code), code).toBe(true);
      for (const locale of ["en", "ru"] as const) {
        const presented = presentIssue(raw, locale);
        expect(presented.message.trim().length, `${code} ${locale}`).toBeGreaterThan(0);
        forbiddenCheck(presented.message, raw, code);
        expect(presented.message, `${code} ${locale}`).not.toContain("“”");
        expect(presented.message, `${code} ${locale}`).not.toContain("«»");
        expect(presented.message, `${code} ${locale}`).not.toContain('""');
        expect(presented.message, `${code} ${locale}`).not.toMatch(/ {2,}/);
        expect(presented.message, `${code} ${locale}`).not.toMatch(/ \.(?:\s|$)/);
        if (raw.target.kind !== "none") expect(presented.action, code).toBeDefined();
      }
    }
  });

  it("falls back to the kind template for a future reason", () => {
    const future = {
      severity: "error",
      kind: "theme_value",
      reason: "future_reason",
      scene: null,
      step: null,
      field: "screen.base_width",
      message: "raw backend message",
      params: {},
      target: { kind: "theme_field", path: "screen.base_width" },
    } as unknown as Issue;
    expect(presentIssue(future, "en").message).toBe("A theme value is invalid. Check the highlighted setting.");
    expect(presentIssue(future, "ru").message).toBe("Недопустимое значение темы. Проверьте выделенную настройку.");
  });

  it("registers every non-issue AppError code in the manifest and keeps en/ru parity", () => {
    expect(appManifest.map((entry) => entry.code).sort()).toEqual(
      Object.keys(APP_ERROR_MESSAGES).sort(),
    );
    for (const [code, template] of Object.entries(APP_ERROR_MESSAGES)) {
      expect(template.en.trim().length, code).toBeGreaterThan(0);
      expect(template.ru.trim().length, code).toBeGreaterThan(0);
      expect(placeholders(template.en), code).toEqual(placeholders(template.ru));
      const sampleParams: Record<string, string> = { count: "2", problems: "2 problems" };
      for (const key of placeholders(template.en)) {
        sampleParams[key] ??= sampleValues[key] ?? "sample";
      }
      for (const locale of ["en", "ru"] as const) {
        const presented = presentError({ code, params: sampleParams }, locale);
        forbiddenCheck(presented.message, {
          severity: "error",
          kind: "missing_asset",
          scene: null,
          step: null,
          field: "unused",
          message: "",
          params: {},
          target: { kind: "none", reason: "global" },
        }, code);
      }
    }
    for (const [code, reason] of noneExceptions) {
      expect(manifest.some((entry) => entry.code === code), code).toBe(true);
      expect(reason.trim().length, code).toBeGreaterThan(0);
    }
    const exportError = presentError(
      {
        code: "export.outdated_template",
        raw: "Templates are outdated...",
        path: "template.json",
      },
      "ru",
    );
    expect(exportError.message).toContain("Файлы плеера устарели");
    expect(exportError.details.code).toBe("export.outdated_template");
    expect(exportError.details.raw).toContain("Templates are outdated");
    expect(exportError.action).toBeUndefined();
    const previewError = presentError(
      {
        code: "preview.start",
        target: { kind: "story_scene", sceneId: "start" },
        message: "Could not start the story: unknown scene `start`",
      },
      "en",
    );
    expect(previewError.action?.label).toBe("Open scene");
    expect(previewError.details.raw).toContain("unknown scene");
  });
});
