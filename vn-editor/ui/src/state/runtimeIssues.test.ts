import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  initSync,
  issue_code_manifest,
  none_target_exceptions,
} from "../wasm/vn_core_wasm.js";
import type { EditorApi } from "../api/types";
import { createEditorStore } from "./editor";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});

describe("runtime issues stay in the issue-code manifest", () => {
  it("previewStuck and structured preview warnings use manifest codes and matching targets", () => {
    const manifest = JSON.parse(issue_code_manifest()) as Array<{
      code: string;
      target_kind: string;
    }>;
    const byCode = new Map(manifest.map((entry) => [entry.code, entry.target_kind]));
    const noneExceptions = new Set(
      (JSON.parse(none_target_exceptions()) as Array<[string, string]>).map(([code]) => code),
    );
    const store = createEditorStore({} as EditorApi);
    store.getState().previewStuck("start");
    store.getState().previewWarning("generic warning");
    store.getState().previewWarning({
      message: "could not decode image",
      code: "missing_asset.runtime_image_failed",
      assetPath: "assets/images/bg.png",
    });
    store.getState().previewWarning({
      message: "no OGG decoder",
      code: "missing_asset.runtime_audio_missing",
      assetPath: "assets/audio/theme.ogg",
    });
    const issues = store.getState().runtimeIssues;
    expect(issues.map((issue) => issue.reason)).toEqual([
      "runtime_stuck",
      "runtime_warning",
      "runtime_image_failed",
      "runtime_audio_missing",
    ]);
    for (const issue of issues) {
      const code = issue.reason ? `${issue.kind}.${issue.reason}` : issue.kind;
      const expected = byCode.get(code);
      expect(expected, `missing manifest code ${code}`).toBeDefined();
      expect(
        issue.target.kind === expected || (issue.target.kind === "none" && noneExceptions.has(code)),
        `target ${issue.target.kind} for ${code} (manifest ${expected})`,
      ).toBe(true);
    }
    expect(issues[0].target).toEqual({ kind: "story_scene", sceneId: "start" });
    expect(issues[1].target).toEqual({ kind: "none", reason: "global" });
    expect(issues[2].target).toEqual({ kind: "asset", assetPath: "assets/images/bg.png" });
    expect(issues[3].target).toEqual({ kind: "asset", assetPath: "assets/audio/theme.ogg" });
  });
});
