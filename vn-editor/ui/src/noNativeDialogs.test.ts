import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const NATIVE = new Set(["confirm", "alert", "prompt"]);
const GLOBALS = new Set(["window", "globalThis", "self", "parent", "top"]);

/** Lines that use the browser's confirm/alert/prompt, comments not counted. */
function nativeDialogs(name: string, text: string): string[] {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const isGlobal = (node: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return isGlobal(node.expression);
    return ts.isIdentifier(node) && GLOBALS.has(node.text);
  };
  const add = (node: ts.Node) => found.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && NATIVE.has(node.expression.text)) add(node);
    if (ts.isPropertyAccessExpression(node) && NATIVE.has(node.name.text) && isGlobal(node.expression)) add(node);
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      && NATIVE.has(node.argumentExpression.text) && isGlobal(node.expression)) add(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "wasm" ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
  });
}

describe("the browser's own dialogs", () => {
  // In Tauri window.confirm returns a promise, so `if (window.confirm(…))` is
  // always true. Ask with askConfirm (src/confirm.ts).
  it("are not used anywhere in the editor", () => {
    const files = sources(SRC);
    expect(files.length).toBeGreaterThan(100);
    expect(files.flatMap((path) => nativeDialogs(relative(SRC, path), readFileSync(path, "utf8")))).toEqual([]);
  });

  it("are found however they are called", () => {
    const text = [
      'confirm("a");',
      'if (!window.confirm("a")) stop();',
      'globalThis["alert"]("a");',
      '(window as Window).prompt?.("a");',
      "const ask = window.confirm;",
      "// window.confirm() in a comment",
      'store.confirm("a"); askConfirm({}); const alert = 1;',
    ].join("\n");
    expect(nativeDialogs("a.ts", text)).toEqual(["a.ts:1", "a.ts:2", "a.ts:3", "a.ts:4", "a.ts:5"]);
  });
});
