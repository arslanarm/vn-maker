// Compare wasm validation of examples/demo with the native baseline.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const [wasmPath, baselinePath, demoRoot] = process.argv.slice(2);
const expectIssues = process.env.VN_SMOKE_EXPECT_ISSUES === "1";
assert.ok(wasmPath && baselinePath && demoRoot, "usage: smoke.mjs <js> <baseline.jsonl> <demo-dir>");

const wasm = createRequire(import.meta.url)(path.resolve(wasmPath));
const read = (relative) => fs.readFileSync(path.join(demoRoot, relative), "utf8");

const meta = JSON.parse(read("project.json"));
const characters = {};
const scenes = {};
for (const [folder, target] of [["characters", characters], ["scenes", scenes]]) {
    const dir = path.join(demoRoot, folder);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
        if (!name.endsWith(".json")) continue;
        const entity = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
        target[entity.id] = entity;
    }
}

const assets = [];
const walk = (relative) => {
    const absolute = path.join(demoRoot, relative);
    if (!fs.existsSync(absolute)) return;
    for (const name of fs.readdirSync(absolute).sort()) {
        const next = path.posix.join(relative, name);
        if (fs.statSync(path.join(demoRoot, next)).isDirectory()) walk(next);
        else assets.push(next);
    }
};
walk("assets");

const baseline = fs
    .readFileSync(baselinePath, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

const projectIssues = JSON.parse(wasm.validate_project(JSON.stringify({ meta, characters, scenes }), assets));
assert.deepStrictEqual(projectIssues, baseline[0], "project validation matches native");

const themeText = fs.existsSync(path.join(demoRoot, "theme.json")) ? read("theme.json") : "";
const themeIssues = JSON.parse(wasm.validate_theme(themeText, assets));
assert.deepStrictEqual(themeIssues, baseline[1], "theme validation matches native");

const screensText = fs.existsSync(path.join(demoRoot, "screens.json")) ? read("screens.json") : "";
const screensIssues = JSON.parse(
    wasm.validate_screens(screensText, JSON.stringify({ meta, characters, scenes }), assets),
);
assert.deepStrictEqual(screensIssues, baseline[2], "screens validation matches native");

const animBad = JSON.parse(
  wasm.validate_animation_sidecar(
    "assets/images/a.anim.json",
    JSON.stringify({
      animation_version: 1,
      source: { kind: "file", path: "assets/images/a.webp" },
      scale: 0.1,
    }),
    "",
  ),
);
assert.ok(animBad.some((issue) => issue.kind === "animation_invalid"), "wasm validates animation sidecars");

const rich = JSON.parse(wasm.parse_rich_text("Hi {b}B{/b} {w=0.5}{{x}"));
assert.equal(rich.plain_text, "Hi B {x}", "wasm parses rich text runs/escapes/controls");
assert.ok(rich.runs.some((run) => run.text === "B" && run.bold), "wasm returns styled runs");
const richBad = JSON.parse(wasm.validate_rich_text("{foo} {color=red}", false, []));
assert.ok(richBad.some((issue) => issue.kind === "rich_text_unknown_tag"), "wasm validates rich text tags");

const bad = JSON.parse(wasm.validate_project("not json", []));
assert.ok(typeof bad.error === "string", "bad input returns {error}");

if (expectIssues) {
    assert.ok(projectIssues.length >= 4, `fixture should have story issues, got ${projectIssues.length}`);
    assert.ok(themeIssues.length >= 1, `fixture should have theme issues, got ${themeIssues.length}`);
    assert.ok(screensIssues.length >= 1, `fixture should have screens issues, got ${screensIssues.length}`);
}
console.log(`ok: wasm issues match native (project ${projectIssues.length}, theme ${themeIssues.length}, screens ${screensIssues.length})`);
