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
import { initSync, issue_code_manifest } from "../wasm/vn_core_wasm.js";
import type { Issue } from "../gen/Issue";
import type { FixTarget } from "../gen/FixTarget";
import type { FixTargetKind } from "../gen/FixTargetKind";
import fixtureIssues from "./__fixtures__/issues.json";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});

interface ManifestEntry {
  code: string;
  kind?: string | null;
  reason?: string | null;
  target_kind: FixTargetKind;
}

const fullManifest = JSON.parse(issue_code_manifest()) as ManifestEntry[];
const manifest = fullManifest.filter(
  (entry): entry is ManifestEntry & { kind: string } => typeof entry.kind === "string",
);
const appManifest = fullManifest
  .filter((entry) => !entry.kind)
  .map((entry) => ({ code: entry.code, target_kind: entry.target_kind }));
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
  name: "cover.png",
  kind_text: "an audio file",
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

  it("presents P4 export/preview app errors with plain counts and actions", () => {
    const en = presentError(
      { code: "export.validation", params: { count: "2" }, raw: "raw backend" },
      "en",
    );
    expect(en.message).toContain("2 problems");
    expect(en.action?.label).toBe("Open Problems");
    expect(en.details.raw).toBe("raw backend");

    expect(
      presentError({ code: "export.validation", params: { count: "1" } }, "ru").message,
    ).toContain("1 проблему");
    const previewValidation = presentError(
      { code: "preview.validation", params: { count: "2" }, details: "raw" },
      "en",
    );
    expect(previewValidation.message).toContain("2 problems");
    expect(previewValidation.action?.label).toBe("Open Problems");

    const build = presentError(
      {
        code: "export.outdated_template",
        target: { kind: "export_target", target: "linux", action: "build_templates" },
        details: "supports format v7, project v8",
      },
      "en",
    );
    expect(build.action?.label).toBe("Build templates");
    expect(build.details.raw).toContain("format v7");

    const reinstall = presentError(
      {
        code: "export.outdated_template",
        target: { kind: "export_target", target: "web", action: "reinstall" },
      },
      "ru",
    );
    expect(reinstall.action?.label).toContain("Переустановить");

    const start = presentError(
      {
        code: "preview.start",
        target: { kind: "project_field", field: "start_scene" },
        details: "unknown scene `start`",
      },
      "ru",
    );
    expect(start.action?.label).toContain("Стартовая сцена");
    expect(start.message).toContain("стартовая сцена");

    for (const [code, enText, ruText] of [
      ["export.busy", "already running", "уже выполняется"],
      ["export.none_yet", "No export has run", "Экспорт ещё не выполнялся"],
    ] as const) {
      expect(presentError({ code }, "en").message).toContain(enText);
      expect(presentError({ code }, "ru").message).toContain(ruText);
    }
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

  it("uses readable variable names in messages with the id as fallback", () => {
    const issues = fixtureIssues as unknown as Issue[];
    const trusted = issues.find(
      (issue) =>
        issue.kind === "type_mismatch" &&
        issue.params?.variable === "named_bad",
    );
    expect(trusted).toBeDefined();
    for (const locale of ["en", "ru"] as const) {
      const message = presentIssue(trusted!, locale).message;
      expect(message).toContain("Trusted");
      expect(message).not.toContain("named_bad");
    }
    const codeOf = (issue: Issue) => (issue.reason ? `${issue.kind}.${issue.reason}` : issue.kind);
    const empty = issues.find((issue) => codeOf(issue) === "variable_name.empty");
    expect(empty).toBeDefined();
    expect(presentIssue(empty!, "en").message).toContain("named_empty");
    const duplicate = issues.find((issue) => codeOf(issue) === "variable_name.duplicate");
    expect(duplicate).toBeDefined();
    expect(presentIssue(duplicate!, "en").message).toContain("Trust");
    expect(presentIssue(duplicate!, "ru").message).toContain("Trust");
  });

  it("names the character in character placement messages", () => {
    const placement = (fixtureIssues as unknown as Issue[]).find(
      (issue) => issue.kind === "character_placement",
    );
    expect(placement).toBeDefined();
    for (const locale of ["en", "ru"] as const) {
      expect(presentIssue(placement!, locale).message).toContain("Anna");
    }
  });

  it("presents non-issue AppErrors and keeps en/ru parity in the error catalog", () => {
    expect(Object.keys(APP_ERROR_MESSAGES).sort()).toEqual(
      appManifest.map((entry) => entry.code).sort(),
    );
    for (const entry of appManifest) {
      const template = APP_ERROR_MESSAGES[entry.code];
      expect(template, entry.code).toBeDefined();
      expect(template.en.trim().length, entry.code).toBeGreaterThan(0);
      expect(template.ru.trim().length, entry.code).toBeGreaterThan(0);
      expect(placeholders(template.en), entry.code).toEqual(placeholders(template.ru));
      for (const locale of ["en", "ru"] as const) {
        const text = locale === "ru" ? template.ru : template.en;
        const params: Record<string, string> = {};
        for (const key of placeholders(text)) params[key] = sampleValues[key] ?? "sample";
        if (entry.code === "asset.import.not_kind") {
          params.name = "cover.png";
          params.kind = "audio";
        }
        const target = sampleTarget(entry.target_kind);
        const presented = presentError(
          { code: entry.code, message: "raw backend message", params, target },
          locale,
        );
        expect(presented.message.trim().length, `${entry.code} ${locale}`).toBeGreaterThan(0);
        expect(presented.message, `${entry.code} ${locale}`).not.toContain("undefined");
        expect(presented.message, `${entry.code} ${locale}`).not.toMatch(/\{[a-zA-Z_]\w*\}/);
        expect(presented.message, `${entry.code} ${locale}`).not.toContain("“”");
        expect(presented.message, `${entry.code} ${locale}`).not.toContain("«»");
        expect(presented.message, `${entry.code} ${locale}`).not.toContain('""');
        expect(presented.message, `${entry.code} ${locale}`).not.toMatch(/ {2,}/);
        expect(presented.message, `${entry.code} ${locale}`).not.toMatch(
          /\/tmp\/|assets\/|theme\.json|screens\.json|project\.json|serde|os error|pid \d/i,
        );
        if (entry.code === "export.validation" || entry.code === "preview.validation") {
          expect(presented.action?.label, entry.code).toBe(
            locale === "ru" ? "Открыть «Проблемы»" : "Open Problems",
          );
        } else if (entry.target_kind === "none") {
          expect(presented.action, entry.code).toBeUndefined();
        } else {
          expect(presented.action?.label, entry.code).toBe(targetActionLabel(target, locale));
        }
        expect(presented.details.raw).toBe("raw backend message");
      }
    }
    expect(presentError({ code: "asset.import.not_kind", params: { name: "cover.png", kind: "audio" } }, "en").message)
      .toBe("“cover.png” isn’t an audio file. Choose another file.");
    expect(presentError({ code: "asset.import.not_kind", params: { name: "cover.png", kind: "audio" } }, "ru").message)
      .toBe("«cover.png» не является аудиофайлом. Выберите другой файл.");
    expect(presentError({ code: "recovery.other_window", params: { pid: "4321" } }, "en").message)
      .not.toContain("4321");
    const exportError = presentError(
      {
        code: "export.outdated_template",
        raw: "Templates are outdated...",
        path: "template.json",
      },
      "ru",
    );
    expect(exportError.message).toContain("Файлы плеера устарели");
    const layers = { code: "export.outdated_template_layers", target: { kind: "export_target", target: "linux", action: "build_templates" } } as const;
    expect(presentError(layers, "ru").message).toContain("в игре персонаж выходил бы вперёд, когда меняется эмоция, место или размер");
    expect(presentError(layers, "en").message).toContain("a character would come to the front when their emotion, place or size changes");
    expect(presentError(layers, "en").action?.label).toBe("Build templates");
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
