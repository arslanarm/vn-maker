// Copy examples/demo into public/mock-demo for the browser mock build and write
// an index.json listing every file (relative to the demo root).
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ui = resolve(here, "..");
const repo = resolve(ui, "../..");
const demo = join(repo, "examples/demo");
const dest = join(ui, "public/mock-demo");

function walk(dir, root, out) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, root, out);
    else out.push(path.slice(root.length + 1).split("\\").join("/"));
  }
}

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(demo, dest, { recursive: true });
const files = [];
walk(dest, dest, files);
writeFileSync(join(dest, "index.json"), JSON.stringify({ files }, null, 2) + "\n");
console.log(`seeded mock demo: ${files.length} files -> ${dest}`);

// Seed pristine tutorial variants into public/mock-tutorial/<variant>.
const tutorial = join(repo, "examples/tutorial");
if (existsSync(tutorial)) {
  for (const variant of readdirSync(tutorial)) {
    const src = join(tutorial, variant);
    if (!statSync(src).isDirectory() || !existsSync(join(src, "project.json"))) continue;
    const dest = join(ui, "public/mock-tutorial", variant);
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dest, { recursive: true });
    cpSync(src, dest, { recursive: true });
    const tutorialFiles = [];
    walk(dest, dest, tutorialFiles);
    writeFileSync(join(dest, "index.json"), JSON.stringify({ files: tutorialFiles }, null, 2) + "\n");
    console.log(`seeded mock tutorial ${variant}: ${tutorialFiles.length} files -> ${dest}`);
  }
}
