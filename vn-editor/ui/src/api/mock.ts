import init, {
  validate_project as wasmValidateProject,
  validate_theme as wasmValidateTheme,
} from "../wasm/vn_core_wasm.js";
import { t } from "../i18n";
import type { Issue } from "../gen/Issue";
import type { Project } from "../gen/Project";
import type {
  AssetEntry,
  EditorApi,
  EditorInfo,
  ProjectSnapshot,
  RecentProject,
  SaveResult,
  Theme,
  ValidationReport,
  ExportReport,
  FontStatus,
  TargetInfo,
  AssetSource,
  DeleteReport,
  ImportReport,
  RenameReport,
} from "./types";

const DEMO_PATH = "demo";
let wasmReady: Promise<unknown> | null = null;
let snapshot: ProjectSnapshot | null = null;
let recent: RecentProject[] = [];
let lastPath: string | null = null;
// Root credits files for validation only (never shown in the Assets grid).
let creditsPaths: string[] = [];
let savedProject: Project | null = null;
const previews = new Map<string, string>();
const contents = new Map<string, number[]>();

function fail(code: string, message: string): never {
  throw { code, message };
}

async function ensureWasm() {
  if (!wasmReady) wasmReady = init();
  await wasmReady;
}

function fileKind(path: string): AssetEntry["kind"] {
  if (path.endsWith(".anim.json")) return "animation";
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (["ogg", "mp3", "wav"].includes(ext)) return "audio";
  if (["ttf", "otf"].includes(ext)) return "font";
  if (["txt", "md"].includes(ext)) return "licence";
  return "other";
}

function parseIssues(json: string): Issue[] {
  const value = JSON.parse(json) as Issue[] | { error?: string };
  if (!Array.isArray(value)) {
    throw new Error(value.error ?? t("error.validator"));
  }
  return value;
}

async function validate(
  project: Project,
  theme: Theme | null,
  assets: AssetEntry[],
): Promise<ValidationReport> {
  await ensureWasm();
  const paths = [...assets.map((asset) => asset.path), ...creditsPaths];
  const issues = parseIssues(wasmValidateProject(JSON.stringify(project), paths));
  const themeIssues = theme
    ? parseIssues(wasmValidateTheme(JSON.stringify(theme), paths))
    : [];
  return { issues, theme_issues: themeIssues, runtime_stuck: null };
}

async function loadDemo(): Promise<ProjectSnapshot> {
  const index = (await (
    await fetch("/mock-demo/index.json")
  ).json()) as { files: string[] };
  const read = async (path: string) =>
    (await fetch(`/mock-demo/${path}`)).text();
  const meta = JSON.parse(await read("project.json"));
  const characters: Project["characters"] = {};
  const scenes: Project["scenes"] = {};
  for (const path of index.files) {
    if (path.startsWith("characters/") && path.endsWith(".json")) {
      const character = JSON.parse(await read(path));
      characters[character.id] = character;
    }
    if (path.startsWith("scenes/") && path.endsWith(".json")) {
      const scene = JSON.parse(await read(path));
      scenes[scene.id] = scene;
    }
  }
  const project: Project = { meta, characters, scenes };
  const theme = index.files.includes("theme.json")
    ? JSON.parse(await read("theme.json"))
    : null;
  const assets: AssetEntry[] = index.files
    .filter((path) => path.startsWith("assets/"))
    .map((path) => ({ path, kind: fileKind(path), bytes: 0 }));
  creditsPaths = ["CREDITS.md", "ASSETS.md"].filter((path) => index.files.includes(path));
  const report = await validate(project, theme, assets);
  return {
    project,
    theme,
    assets,
    issues: [...report.issues, ...report.theme_issues],
  };
}

function slug(title: string): string {
  const value = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return value || "game";
}

async function emptySnapshot(
  title: string,
  baseWidth: number,
  baseHeight: number,
): Promise<ProjectSnapshot> {
  const id = slug(title);
  const project: Project = {
    meta: {
      format_version: 2,
      title: title.trim() || "Untitled",
      game_id: `mock_${id}`,
      start_scene: "start",
      variables: [],
    },
    characters: {},
    scenes: {
      start: {
        id: "start",
        title: "Start",
        graph_pos: { x: 0, y: 0 },
        steps: [],
        exit: { type: "end" },
      },
    },
  };
  const theme =
    baseWidth !== 1280 || baseHeight !== 720
      ? ({ theme_version: 2, screen: { base_width: baseWidth, base_height: baseHeight } } as Theme)
      : null;
  const report = await validate(project, theme, []);
  return {
    project,
    theme,
    assets: [],
    issues: [...report.issues, ...report.theme_issues],
  };
}

const info: EditorInfo = {
  version: "mock",
  data_dir: "/mock",
  templates_dir: "/mock/templates",
  mock: true,
};

/// Canonical file list for a snapshot (shared by the mock save and tests).
export function projectFileList(
  project: Project,
  theme: Theme | null,
): string[] {
  return [
    "project.json",
    ...Object.keys(project.characters).map((id) => `characters/${id}.json`),
    ...Object.keys(project.scenes).map((id) => `scenes/${id}.json`),
    ...(theme ? ["theme.json"] : []),
  ];
}

export const mockApi: EditorApi = {
  async info() {
    return info;
  },
  async audioPreviewSupport() {
    return { available: true, reason: null };
  },
  async recentProjects() {
    return recent;
  },
  async recentRemove(path) {
    recent = recent.filter((entry) => entry.path !== path);
  },
  async projectOpen(path) {
    if (!snapshot) snapshot = await loadDemo();
    lastPath = path || DEMO_PATH;
    if (!recent.some((entry) => entry.path === DEMO_PATH)) {
      recent = [
        {
          path: DEMO_PATH,
          title: snapshot.project.meta.title,
          last_opened: Math.floor(Date.now() / 1000),
        },
        ...recent,
      ];
    }
    return snapshot;
  },
  async projectCreate(req) {
    snapshot = await emptySnapshot(req.title, req.base_width, req.base_height);
    lastPath = slug(req.title);
    recent = [
      {
        path: lastPath,
        title: snapshot.project.meta.title,
        last_opened: Math.floor(Date.now() / 1000),
      },
      ...recent.filter((entry) => entry.path !== lastPath),
    ];
    return snapshot;
  },
  async projectSave(req) {
    if (!snapshot) fail("not_found", t("error.openFirst"));
    savedProject = req.project;
    snapshot = {
      ...snapshot,
      project: req.project,
      theme: req.theme,
      issues: snapshot.issues,
    };
    return { written: projectFileList(req.project, req.theme), removed: [] } satisfies SaveResult;
  },
  async projectReveal() {
    /* no filesystem in the browser mock */
  },
  async assetsList() {
    return snapshot?.assets ?? [];
  },
  async assetsImport(req) {
    if (!snapshot) fail("not_found", t("error.openFirst"));
    const report: ImportReport = { imported: [], skipped: [], errors: [], licences: 0 };
    const folder =
      req.kind === "image"
        ? "assets/images"
        : req.kind === "audio"
          ? "assets/audio"
          : "assets/fonts";
    const accepted =
      req.kind === "image"
        ? ["png", "jpg", "jpeg", "webp", "gif"]
        : req.kind === "audio"
          ? ["ogg", "mp3", "wav"]
          : ["ttf", "otf"];
    const fonts: AssetSource[] = [];
    const licences: AssetSource[] = [];
    for (const source of req.sources) {
      if (source.kind !== "bytes" || !source.name || !source.bytes) {
        report.errors.push(t("error.mockBrowserFiles"));
        continue;
      }
      const ext = source.name.split(".").pop()?.toLowerCase() ?? "";
      if (req.kind === "font") {
        if (["ttf", "otf"].includes(ext)) fonts.push(source);
        else if (["txt", "md"].includes(ext)) licences.push(source);
        else report.errors.push(t("error.notFontOrLicence", { name: source.name }));
        continue;
      }
      if (!accepted.includes(ext)) {
        report.errors.push(t("error.notFileKind", { name: source.name, kind: req.kind }));
        continue;
      }
      addMockAsset(folder, source.name, source.bytes, report);
    }
    if (req.kind === "font") {
      if (fonts.length === 0) return { ...report, errors: [...report.errors, t("error.fontFileNeeded")] };
      if (licences.length === 0) return { ...report, errors: [...report.errors, t("error.fontLicenceNeeded")] };
      report.licences = licences.length;
      const merged = mergeLicences(licences);
      for (const font of fonts) {
        const path = addMockAsset(folder, font.name!, font.bytes!, report);
        if (path) {
          const stem = path.split("/").pop()!.replace(/\.[^.]+$/, "");
          addMockAsset(folder, `${stem}_LICENSE.txt`, merged, report);
        }
      }
    }
    return report;
  },
  async assetsDelete(req) {
    if (!snapshot) fail("not_found", t("error.openFirst"));
    const references = mockReferences(snapshot.project, req.asset);
    if (references.length > 0 && !req.force) return { removed: false, references };
    const url = previews.get(req.asset);
    if (url) URL.revokeObjectURL(url);
    previews.delete(req.asset);
    contents.delete(req.asset);
    snapshot.assets = snapshot.assets.filter((asset) => asset.path !== req.asset);
    return { removed: true, references };
  },
  async assetsRename(req) {
    if (!snapshot) fail("not_found", t("error.openFirst"));
    const references = mockReferences(snapshot.project, req.asset);
    const folder = req.asset.split("/").slice(0, -1).join("/");
    const newPath = `${folder}/${req.new_name}`;
    if (snapshot.assets.some((asset) => asset.path === newPath)) {
      fail("conflict", t("error.alreadyExists", { path: newPath }));
    }
    const asset = snapshot.assets.find((item) => item.path === req.asset);
    if (!asset) fail("not_found", t("error.notFound", { path: req.asset }));
    asset.path = newPath;
    const url = previews.get(req.asset);
    if (url) {
      previews.delete(req.asset);
      previews.set(newPath, url);
    }
    const content = contents.get(req.asset);
    if (content) {
      contents.delete(req.asset);
      contents.set(newPath, content);
    }
    return { asset: newPath, references };
  },
  async assetPreview(path) {
    const content = contents.get(path);
    if (content) {
      return URL.createObjectURL(
        new Blob([new Uint8Array(content)], { type: "application/octet-stream" }),
      );
    }
    return previews.get(path) ?? `/mock-demo/${path}`;
  },
  async validateProject(req) {
    return validate(req.project, req.theme, snapshot?.assets ?? []);
  },
  async pickFolder() {
    return null;
  },
  async pickImportFiles() {
    return [];
  },
  async pickSaveFolder() {
    return null;
  },
  async buildTemplates() {
    throw new Error(t("error.buildOnlySource"));
  },
  async exportTargets() {
    return [
      { target: "linux", available: false, reason: t("error.templateMissing", { target: "Linux" }) },
      { target: "windows", available: false, reason: t("error.templateMissing", { target: "Windows" }) },
      { target: "web", available: true },
      { target: "macos", available: false, reason: t("error.templateMissing", { target: "macOS" }) },
    ] satisfies TargetInfo[];
  },
  async fontStatus() {
    return { source: "placeholder", path: "/mock/assets-cache/fonts/NotoSansCJKsc-subset.otf" } satisfies FontStatus;
  },
  async exportProject(req, onProgress) {
    if (!snapshot) fail("not_found", t("error.openFirst"));
    onProgress?.(t("progress.validating"));
    onProgress?.(t("progress.writingWeb"));
    return {
      target: req.target,
      output: `/mock/exports/${slug(snapshot.project.meta.title)}-${req.target}`,
      game_name: snapshot.project.meta.title,
      bundle_size: 2_500_000,
      warnings: [],
    } satisfies ExportReport;
  },
  async revealExport() {
    /* no filesystem in the browser mock */
  },
  async previewStill(_req: { scene: string; step_id?: string; play?: boolean; project_json?: string; theme_json?: string | null; generation?: string }) {
    return { url: "/mock-player/index.html?still=1&audio=0", mock: true };
  },
  async previewStillCleanup() {
    /* no filesystem/cache in the browser mock */
  },
  async previewStart(req) {
    if (!snapshot || !snapshot.project.scenes[req.start_scene]) {
      fail(
        "validation",
        `Cannot start preview: scene "${req.start_scene}" was not found in the project.`,
      );
    }
    const scene = encodeURIComponent(req.start_scene);
    const step = req.start_step ? `&step=${encodeURIComponent(req.start_step)}` : "";
    return { url: `/mock-player/index.html?scene=${scene}${step}`, mock: true };
  },
};

/// Test hook: install a snapshot without fetching the demo or starting wasm.
export function seedMock(value: ProjectSnapshot | null) {
  snapshot = value;
}

/// Test hook: reset the in-memory mock state between vitest cases.
export function resetMock() {
  snapshot = null;
  recent = [];
  lastPath = null;
  creditsPaths = [];
  savedProject = null;
  previews.clear();
  contents.clear();
}

export function mockSavedProject(): Project | null {
  return savedProject;
}

export function mockAssetText(path: string): string | null {
  const bytes = contents.get(path);
  return bytes ? new TextDecoder().decode(new Uint8Array(bytes)) : null;
}

function mergeLicences(licences: AssetSource[]): number[] {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  for (const licence of licences) {
    chunks.push(encoder.encode(`==== ${licence.name} ====\n`));
    chunks.push(new Uint8Array(licence.bytes ?? []));
  }
  const total = chunks.reduce((size, chunk) => size + chunk.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return Array.from(merged);
}

export function mockLastPath() {
  return lastPath;
}

function addMockAsset(
  folder: string,
  name: string,
  bytes: number[],
  report: ImportReport,
): string | null {
  if (!snapshot) return null;
  if (!name || name.includes("/") || name.includes("\\") || name.includes(":")) {
    report.errors.push(`${name} is not a bare file name.`);
    return null;
  }
  const stem = name.replace(/\.[^.]+$/, "");
  const ext = name.includes(".") ? `.${name.split(".").pop()}` : "";
  let path = `${folder}/${name}`;
  let index = 2;
  while (snapshot.assets.some((asset) => asset.path === path)) {
    path = `${folder}/${stem}_${index}${ext}`;
    index += 1;
  }
  contents.set(path, bytes);
  snapshot.assets = [
    ...snapshot.assets,
    { path, kind: fileKind(path), bytes: bytes.length },
  ].sort((a, b) => a.path.localeCompare(b.path));
  report.imported.push(path);
  return path;
}

function mockReferences(project: Project, asset: string): string[] {
  const refs: string[] = [];
  for (const [id, character] of Object.entries(project.characters)) {
    for (const [expression, path] of Object.entries(character.expressions)) {
      if (path === asset) refs.push(`character \`${id}\`, expression \`${expression}\``);
    }
  }
  for (const [sceneId, scene] of Object.entries(project.scenes)) {
    scene.steps.forEach((step, index) => {
      const path = "asset" in step ? step.asset : undefined;
      if (path === asset) refs.push(`scene \`${sceneId}\`, step ${index + 1} (${step.type})`);
    });
  }
  return refs;
}
