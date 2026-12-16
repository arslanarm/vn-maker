import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync, issue_code_manifest } from "../wasm/vn_core_wasm.js";
import type { EditorApi } from "../api/types";
import { createEditorStore } from "./editor";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});

describe("runtime issues stay in the issue-code manifest", () => {
  it("previewStuck and previewWarning use manifest codes and matching targets", () => {
    const manifest = JSON.parse(issue_code_manifest()) as Array<{
      code: string;
      target_kind: string;
    }>;
    const byCode = new Map(manifest.map((entry) => [entry.code, entry.target_kind]));
    const store = createEditorStore({} as EditorApi);
    store.getState().previewStuck("start");
    store.getState().previewWarning("audio warning");
    const issues = store.getState().runtimeIssues;
    expect(issues.map((issue) => issue.reason)).toEqual(["runtime_stuck", "runtime_warning"]);
    for (const issue of issues) {
      const code = issue.reason ? `${issue.kind}.${issue.reason}` : issue.kind;
      expect(byCode.get(code), `missing manifest code ${code}`).toBe(issue.target.kind);
    }
    expect(issues[0].target).toEqual({ kind: "story_scene", sceneId: "start" });
    expect(issues[1].target).toEqual({ kind: "none", reason: "global" });
  });
});
