import init, {
  validate_project as wasmValidateProject,
  validate_theme as wasmValidateTheme,
} from "../wasm/vn_core_wasm.js";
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
} from "./types";

const DEMO_PATH = "demo";
let wasmReady: Promise<unknown> | null = null;
let snapshot: ProjectSnapshot | null = null;
let recent: RecentProject[] = [];
let lastPath: string | null = null;

async function ensureWasm() {
  if (!wasmReady) wasmReady = init();
  await wasmReady;
}

function fileKind(path: string): AssetEntry["kind"] {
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
    throw new Error(value.error ?? "The validator returned an error.");
  }
  return value;
}

async function validate(
  project: Project,
  theme: Theme | null,
  assets: AssetEntry[],
): Promise<ValidationReport> {
  await ensureWasm();
  const paths = assets.map((asset) => asset.path);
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
      ? ({ theme_version: 1, screen: { base_width: baseWidth, base_height: baseHeight } } as Theme)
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
    if (!snapshot) throw new Error("Open a project first.");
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
  async exportTargets() {
    return [
      { target: "linux", available: false, reason: "Export template for Linux is missing (mock)." },
      { target: "windows", available: false, reason: "Export template for Windows is missing (mock)." },
      { target: "web", available: true },
      { target: "macos", available: false, reason: "Export template for macOS is missing (mock)." },
    ] satisfies TargetInfo[];
  },
  async fontStatus() {
    return { source: "placeholder", path: "/mock/assets-cache/fonts/NotoSansCJKsc-subset.otf" } satisfies FontStatus;
  },
  async exportProject(req, onProgress) {
    if (!snapshot) throw new Error("Open a project first.");
    onProgress?.("Validating the story");
    onProgress?.("Writing the web build");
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
  async previewStart(req) {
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
}

export function mockLastPath() {
  return lastPath;
}
