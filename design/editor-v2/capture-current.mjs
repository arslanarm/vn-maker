// Screenshots of today's editor (browser mock) for the "before" part of the design page.
// Needs the mock server: cd vn-editor/ui && npm run build:mock && npm run preview
// Usage: SWARM_PORT_BASE=... node design/editor-v2/capture-current.mjs [out-dir]
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(join(repo, "vn-editor/ui/package.json"))("@playwright/test");
const base = `http://127.0.0.1:${process.env.SWARM_PORT_BASE}`;
const out = resolve(process.argv[2] ?? join(repo, "screenshots/current"));
mkdirSync(out, { recursive: true });

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const browser = await chromium.launch();
const report = [];

async function open(project, locale = "en", size = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport: size });
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  if (project !== "demo") {
    // The mock only knows examples/demo: serve another example under the same URLs.
    const root = join(repo, "examples", project);
    await page.route("**/mock-demo/**", (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname).replace("/mock-demo/", "");
      if (path === "index.json")
        return route.fulfill({ json: { files: walk(root).map((f) => relative(root, f)) } });
      const file = join(root, path);
      return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
    });
  }
  await page.goto(base);
  return page;
}
async function shot(page, name) {
  await page.waitForTimeout(800);
  await page.evaluate(() => document.fonts.ready);
  const frames = await page.evaluate(() =>
    [...document.querySelectorAll("iframe")]
      .map((f) => f.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => [Math.round(r.width), Math.round(r.height)]),
  );
  const inputs = await page.locator("main input:visible, main select:visible, main textarea:visible").count();
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  report.push({ name, frames, inputs, pageHeight: height });
  await page.screenshot({ path: join(out, `${name}.png`) });
}
const rail = (page, name) => page.locator("nav.rail button", { hasText: name }).click();
const settle = (page) => page.waitForTimeout(700);

for (const project of ["demo", "last-sunbeam"]) {
  const page = await open(project);
  if (project === "demo") await shot(page, "demo-0-welcome");
  await page.getByRole("button", { name: "Open demo project" }).click();
  const scene = page.locator(".list button.scene").first();
  await scene.click();
  await settle(page);
  await shot(page, `${project}-1-scenes`);
  const lineStep = page.locator(".steps li, .step").filter({ hasText: /line/i }).first();
  if (await lineStep.count()) {
    await lineStep.click();
    await settle(page);
    await shot(page, `${project}-2-scenes-line-step`);
  }
  await page.getByRole("button", { name: "Branching graph" }).click();
  await settle(page);
  await shot(page, `${project}-3-graph`);
  for (const [i, tab] of ["Screens", "Assets", "Characters", "Project", "Problems", "Export"].entries()) {
    await rail(page, tab);
    await settle(page);
    await shot(page, `${project}-${4 + i}-${tab.toLowerCase()}`);
    if (tab !== "Screens") continue;
    for (const sub of ["Styles", "Content"]) {
      const button = page.getByRole("button", { name: sub, exact: true }).first();
      if (!(await button.count())) continue;
      await button.click();
      await settle(page);
      await shot(page, `${project}-4-screens-${sub.toLowerCase()}`);
    }
    const design = page.getByRole("button", { name: "Design", exact: true }).first();
    if (await design.count()) await design.click();
    const toggle = page.getByTestId("visual-edit-toggle");
    if (await toggle.count()) {
      await toggle.click();
      await settle(page);
      await shot(page, `${project}-4-screens-edit-on-preview`);
    }
  }
  await page.close();
}
console.log(JSON.stringify(report, null, 1));
await browser.close();
