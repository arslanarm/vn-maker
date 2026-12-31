import init, {
  animated_gif_hint as wasmAnimatedGifHint,
  validate_animation_sidecar as wasmValidateAnimationSidecar,
  validate_project_with_credit_context as wasmValidateProject,
  check_letters as wasmCheckLetters,
  audio_length_ms as wasmAudioLengthMs,
  credits_markdown as wasmCreditsMarkdown,
  font_licence_credit as wasmFontLicenceCredit,
  validate_screens as wasmValidateScreens,
  validate_theme as wasmValidateTheme,
  canonical_screens as wasmCanonicalScreens,
  parse_style as wasmParseStyle,
  validate_style as wasmValidateStyle,
  bundled_style_presets as wasmBundledStylePresets,
  starter_project as wasmStarterProject,
  play_start_stage as wasmPlayStartStage,
  theme_for_player as wasmThemeForPlayer,
} from "../wasm/vn_core_wasm.js";
import { issueBlocksPreview } from "../problems/preview";
import { assetCreditsPage, licencesJson } from "../project/assetCreditsScreen";
import { t } from "../i18n";
import { fontCodepoints } from "../theme/fontCoverage";
import { screensHaveContent } from "../project/screens";
import { creditsHaveText } from "../project/credits";
import type { Issue } from "../gen/Issue";
import type { AppError } from "../problems/present";
import type { FixTarget } from "../gen/FixTarget";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import type {
  AnimationImportRequest,
  AnimationImportResult,
  AnimationInfo,
  AssetEntry,
  EditorApi,
  EditorInfo,
  ProjectSnapshot,
  CreditsText,
  RecentProject,
  RecoveryReadResult,
  RecoverySlices,
  RecoverySnapshot,
  RecoveryWriteResult,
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
  StyleImportResult,
  StoredStyle,
  StylePreset,
  TutorialBaseline,
  TutorialInfo,
  TutorialQuickBarPlacement,
  TutorialStepId,
  TutorialStyleFloor,
} from "./types";
import { localizeStyleError, MAX_STYLE_IMPORT_BYTES } from "./style";

/** The newest project format the mock opens: vn-core's `FORMAT_VERSION`. */
const FORMAT_VERSION = 11;
const DEMO_PATH = "demo";
const TUTORIAL_PATH = "tutorial";
const TUTORIAL_STATE_KEY = "vn-editor-mock-tutorial-state";
const TUTORIAL_COPY_KEY = "vn-editor-mock-tutorial-copy";
const TUTORIAL_STEPS: TutorialStepId[] = [
  "change_line",
  "add_choice",
  "swap_background",
  "change_box_colour",
  "move_quick_bar",
  "apply_style",
  "press_play",
  "export_web",
];
const RECOVERY_PREFIX = "vn-editor-recovery:";
const DISK_OVERRIDE_PREFIX = "vn-editor-mock-disk:";
/** Less than the app has (16 MiB): the browser's storage holds about 5 MB. */
const MAX_RECOVERY_BYTES = 2 * 1024 * 1024;
const MAX_RECOVERY_MIB = String(MAX_RECOVERY_BYTES / (1024 * 1024));
const recoveryMemory = new Map<string, string>();
let wasmReady: Promise<unknown> | null = null;
let snapshot: ProjectSnapshot | null = null;
let recent: RecentProject[] = [];
let lastPath: string | null = null;
/** The other projects "on disk" while one is open. */
const otherProjects = new Map<string, ProjectSnapshot>();

function switchTo(path: string) {
  if (lastPath !== null && lastPath !== path) {
    if (snapshot) otherProjects.set(lastPath, snapshot);
    snapshot = null;
  }
  // With nothing open a test's own snapshot (`seedMock`) may wait here.
  if (lastPath !== path) snapshot = otherProjects.get(path) ?? snapshot;
  lastPath = path;
}
// Root credits files for validation only (never shown in the Assets grid).
let creditsPaths: string[] = [];

const CREDITS_FILES = ["CREDITS.md", "ASSETS.md"] as const;
/** Size the mock reports for its web zip (the real host measures the file). */
export const MOCK_EXPORT_ZIP_BYTES = 3_200_000;

/** The credits files validation sees: the live (unsaved) text decides its own
 * file; the other name counts if it is on "disk". */
function creditsPathsFor(live?: CreditsText | null): string[] {
  return CREDITS_FILES.filter((file) =>
    live && live.file === file ? creditsHaveText(live.text) : creditsPaths.includes(file),
  );
}
let savedProject: Project | null = null;
const previews = new Map<string, string>();
const contents = new Map<string, number[]>();
const animationMeta = new Map<string, AnimationInfo>();
let savedScreens: string | null = null;
let diskHash = "";
let editorInstanceId = newInstanceId();
let lastStyleDownload: { file_name: string; text: string } | null = null;
const mockDiskProjects = new Map<string, string>();
const mockMissingProjects = new Set<string>();
let mockRecoveryWriteFailure: string | null = null;
const MOCK_RESTARTED_KEY = "vn-mock-window-restarted";
let afterRestart = false;

export function mockFailRecoveryWrite(message: string | null) {
  mockRecoveryWriteFailure = message;
}

function newInstanceId(): string {
  const cryptoApi = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function storageGet(key: string): string | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage.getItem(key);
  } catch {
    /* fall through to in-memory storage */
  }
  return recoveryMemory.get(key) ?? null;
}

function storageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, value);
      return;
    }
  } catch (error) {
    throw { code: "io", message: errorMessageText(error) };
  }
  recoveryMemory.set(key, value);
}

function storageRemove(key: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
      return;
    }
  } catch {
    /* ignore */
  }
  recoveryMemory.delete(key);
}

function errorMessageText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function recoveryKey(path: string): string {
  return `${RECOVERY_PREFIX}${path}`;
}

/** Copies set aside, the newest first. */
function asideNumbers(path: string): number[] {
  const prefix = asideKey(path, "");
  const keys = typeof localStorage !== "undefined" ? Object.keys(localStorage) : [...recoveryMemory.keys()];
  return keys.filter((key) => key.startsWith(prefix)).map((key) => Number(key.slice(prefix.length))).sort((a, b) => b - a);
}

function asideKey(path: string, aside: number | string): string {
  return `${RECOVERY_PREFIX}aside:${path}:${aside}`;
}

function earlierCopy(path: string, asides: number[]): { earlier_ms?: number } {
  const earlier = asides.length ? readCopy(asideKey(path, asides[0])) : null;
  return earlier ? { earlier_ms: earlier.recovery.saved_at_ms } : {};
}

function readCopy(key: string): RecoveryReadResult | null {
  const raw = storageGet(key);
  if (raw === null) return null;
  if (new TextEncoder().encode(raw).length > MAX_RECOVERY_BYTES) {
    storageRemove(key);
    return null;
  }
  let parsed: (RecoverySnapshot & { live_instance?: boolean }) | null = null;
  try {
    parsed = JSON.parse(raw) as RecoverySnapshot & { live_instance?: boolean };
  } catch {
    storageRemove(key);
    return null;
  }
  if (
    !parsed ||
    parsed.recovery_version !== 1 ||
    parsed.project_path !== lastPath ||
    typeof parsed.project_title !== "string" ||
    typeof parsed.saved_at_ms !== "number" ||
    !validHash(parsed.base_hash) ||
    !validInstanceId(parsed.editor_instance_id) ||
    !parsed.snapshot ||
    typeof parsed.snapshot.project !== "object" ||
    parsed.snapshot.project === null ||
    parsed.project_title !== parsed.snapshot.project.meta.title
  ) {
    storageRemove(key);
    return null;
  }
  const pid = typeof parsed.pid === "number" ? parsed.pid : null;
  const sameInstance = parsed.editor_instance_id === editorInstanceId;
  const otherAlive = !sameInstance && parsed.live_instance === true;
  const result: RecoveryReadResult = {
    recovery: {
      recovery_version: parsed.recovery_version,
      project_path: parsed.project_path,
      project_title: parsed.project_title,
      saved_at_ms: parsed.saved_at_ms,
      base_hash: parsed.base_hash,
      editor_instance_id: parsed.editor_instance_id,
      pid,
      snapshot: parsed.snapshot,
    },
    disk_changed: parsed.base_hash !== diskHash,
    other_instance_alive: otherAlive,
    own: sameInstance || (afterRestart && !otherAlive),
    ...(otherAlive
      ? { other_instance_id: parsed.editor_instance_id, other_pid: pid }
      : {}),
  };
  return result;
}

function diskOverrideKey(path: string): string {
  return `${DISK_OVERRIDE_PREFIX}${path}`;
}

function fnv1a64Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = (1n << 64n) - 1n;
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

function validHash(value: unknown): value is string {
  return typeof value === "string" && /^fnv1a64:[0-9a-fA-F]{16}$/.test(value);
}

function validInstanceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(value);
}

export function mockSnapshotHash(
  project: Project,
  theme: Theme | null,
  screens: Screens | null,
): string {
  const payload = JSON.stringify({
    files: projectFileList(project, theme, screens),
    project,
    theme,
    screens: screensHaveContent(screens) ? screens : null,
  });
  return `fnv1a64:${fnv1a64Hex(payload)}`;
}

function failTutorial(code: string, message: string): never {
  throw { code, message, target: { kind: "none", reason: "global" }, details: message };
}

function fail(code: string, message: string): never {
  throw { code, message };
}

function appError(
  code: string,
  message: string,
  extra: Partial<Pick<AppError, "params" | "target" | "details">> = {},
): AppError {
  return {
    code,
    message,
    details: extra.details ?? message,
    ...(extra.params ? { params: extra.params } : {}),
    ...(extra.target ? { target: extra.target } : {}),
  };
}

function failApp(
  code: string,
  message: string,
  extra: Partial<Pick<AppError, "params" | "target" | "details">> = {},
): never {
  throw appError(code, message, extra);
}

const noneTarget = (): FixTarget => ({ kind: "none", reason: "global" });
const assetTarget = (assetPath: string): FixTarget => ({ kind: "asset", assetPath });
const projectFolderTarget = (): FixTarget => ({ kind: "project_folder" });

export function mockSetProjectDisk(path: string, text: string | null) {
  if (text === null) mockDiskProjects.delete(path);
  else mockDiskProjects.set(path, text);
}

export function mockSetProjectMissing(path: string, missing: boolean) {
  if (missing) mockMissingProjects.add(path);
  else mockMissingProjects.delete(path);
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

/** The letters the mock's fonts have, as code point ranges: all but the pictures
 * (☕, emoji) in the default font, Cyrillic of every language in the second. */
const MOCK_GAME_LETTERS = JSON.stringify([[0x20, 0x2614], [0x2616, 0x1f2ff]]);
const MOCK_SECOND_LETTERS = JSON.stringify([[0x400, 0x52f]]);

async function validate(
  project: Project,
  theme: Theme | null,
  screens: Screens | null,
  assets: AssetEntry[],
  credits?: CreditsText | null,
): Promise<ValidationReport> {
  await ensureWasm();
  const paths = [...assets.map((asset) => asset.path), ...creditsPathsFor(credits)];
  // Credit context (format v10): theme fonts with licences and animation
  // parts need no credit entry of their own.
  const animations: Record<string, string> = {};
  for (const asset of assets) {
    const text = asset.path.endsWith(".anim.json") ? contents.get(asset.path) : undefined;
    if (text) animations[asset.path] = new TextDecoder().decode(new Uint8Array(text));
  }
  const issues = parseIssues(
    wasmValidateProject(
      JSON.stringify(project),
      theme ? JSON.stringify(theme) : "",
      paths,
      JSON.stringify(animations),
      screens ? JSON.stringify(screens) : "",
    ),
  );
  for (const asset of assets) {
    if (asset.kind === "animation") {
      const text = contents.get(asset.path);
      if (text) {
        const meta = animationMeta.get(asset.path);
        const dims = meta
          ? Array.from({ length: Math.max(1, meta.frame_count) }, () => [meta.width, meta.height])
          : [];
        const sidecarIssues = parseIssues(
          wasmValidateAnimationSidecar(asset.path, new TextDecoder().decode(new Uint8Array(text)), JSON.stringify(dims)),
        );
        issues.push(...sidecarIssues);
      }
    }
  }
  issues.push(
    ...parseIssues(
      wasmCheckLetters(
        JSON.stringify(project),
        theme ? JSON.stringify(theme) : "",
        screens ? JSON.stringify(screens) : "",
        MOCK_GAME_LETTERS,
        MOCK_SECOND_LETTERS,
      ),
    ),
  );
  const themeIssues = theme
    ? parseIssues(wasmValidateTheme(JSON.stringify(theme), paths))
    : [];
  const screensIssues = screens
    ? parseIssues(wasmValidateScreens(JSON.stringify(screens), JSON.stringify(project), paths))
    : [];
  return {
    issues,
    theme_issues: themeIssues,
    screens_issues: screensIssues,
    runtime_stuck: null,
  };
}

async function loadSnapshotFrom(prefix: string): Promise<ProjectSnapshot> {
  const index = (await (await fetch(`${prefix}/index.json`)).json()) as { files: string[] };
  const read = async (path: string) => (await fetch(`${prefix}/${path}`)).text();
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
  const screens: Screens | null = index.files.includes("screens.json")
    ? JSON.parse(await read("screens.json"))
    : null;
  const assets: AssetEntry[] = index.files
    .filter((path) => path.startsWith("assets/"))
    .map((path) => ({ path, kind: fileKind(path), bytes: 0 }));
  await ensureWasm();
  for (const asset of assets) {
    if (asset.kind === "licence") Object.assign(asset, licenceSays(asset.path, Array.from(new TextEncoder().encode(await read(asset.path)))));
  }
  creditsPaths = ["CREDITS.md", "ASSETS.md"].filter((path) => index.files.includes(path));
  const creditsFile = CREDITS_FILES.find((file) => creditsPaths.includes(file));
  const credits: CreditsText = creditsFile
    ? { file: creditsFile, text: await read(creditsFile) }
    : { file: "CREDITS.md", text: "" };
  const report = await validate(project, theme, screens, assets);
  return {
    project,
    theme,
    screens,
    credits,
    assets,
    issues: [...report.issues, ...report.theme_issues, ...report.screens_issues],
    disk_hash: mockSnapshotHash(project, theme, screens),
  };
}

async function loadDemo(): Promise<ProjectSnapshot> {
  return loadSnapshotFrom("/mock-demo");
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
  lang = "en",
): Promise<ProjectSnapshot> {
  const id = slug(title);
  // The same starter words as the desktop editor, from vn-core (QA D1).
  await ensureWasm();
  const starter = JSON.parse(wasmStarterProject(lang, baseWidth, baseHeight)) as { scene_title: string; theme: Theme };
  const project: Project = {
    meta: {
      format_version: FORMAT_VERSION,
      title: title.trim() || "Untitled",
      game_id: `mock_${id}`,
      start_scene: "start",
      variables: [],
    },
    characters: {},
    scenes: {
      start: {
        id: "start",
        title: starter.scene_title,
        graph_pos: { x: 0, y: 0 },
        steps: [],
        exit: { type: "end" },
      },
    },
  };
  const theme: Theme | null = starter.theme;
  const report = await validate(project, theme, null, []);
  return {
    project,
    theme,
    screens: null,
    credits: { file: "CREDITS.md", text: "" },
    assets: [],
    issues: [...report.issues, ...report.theme_issues, ...report.screens_issues],
    disk_hash: mockSnapshotHash(project, theme, null),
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
  screens: Screens | null = null,
): string[] {
  const hasScreens = screensHaveContent(screens);
  return [
    "project.json",
    ...Object.keys(project.characters).map((id) => `characters/${id}.json`),
    ...Object.keys(project.scenes).map((id) => `scenes/${id}.json`),
    ...(theme ? ["theme.json"] : []),
    ...(hasScreens ? ["screens.json"] : []),
  ];
}

/** The browser keeps "My styles" in localStorage, one style file text per name. */
const MY_STYLES_KEY = "vn-editor-my-styles";

function readMyStyles(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(MY_STYLES_KEY) ?? "{}") as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeMyStyles(stored: Record<string, string>) {
  localStorage.setItem(MY_STYLES_KEY, JSON.stringify(stored));
}

/** The import path every style takes: migration, refusal of a newer version,
 * then a check against the project's files. */
function importStyleText(text: string): StyleImportResult {
  const preset = parseStyleJson<StylePreset>(wasmParseStyle(text));
  const canonical = JSON.stringify(preset);
  const assets = [
    ...(snapshot?.assets.map((asset) => asset.path) ?? []),
    ...creditsPaths,
  ];
  const issuesJson = wasmValidateStyle(canonical, assets);
  const issues = JSON.parse(issuesJson) as Issue[] | { error?: string };
  if (!Array.isArray(issues)) throw new Error(issues.error ?? t("error.validator"));
  return { preset, issues };
}

function parseStyleJson<T>(text: string): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw localizeStyleError({ message: text });
  }
  if (value && typeof value === "object" && !Array.isArray(value) && "error" in value) {
    const failure = value as { error: unknown; code?: unknown };
    throw localizeStyleError({
      ...(typeof failure.code === "string" ? { code: failure.code } : {}),
      message: String(failure.error),
    });
  }
  return value as T;
}

async function readStyleFileText(file: Blob & { text?: () => Promise<string> }): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Cannot read style file."));
    reader.readAsText(file);
  });
}

function triggerStyleDownload(fileName: string, text: string) {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function normalizeTutorialLocale(locale?: string): "en" | "ru" {
  return locale === "ru" || locale?.startsWith("ru-") || locale === "ru_RU" ? "ru" : "en";
}

function tutorialPlacement(theme: Theme | null): TutorialQuickBarPlacement {
  const qb = (theme as unknown as { quick_bar?: Record<string, unknown> } | null)?.quick_bar ?? {};
  const positioning = qb.positioning ?? null;
  const position = typeof qb.position === "string" ? qb.position : null;
  const align = typeof qb.align === "string" ? qb.align : null;
  const margin = typeof qb.margin === "number" ? qb.margin : null;
  return { positioning, position, align, margin };
}

/** Baseline values derived from a pristine tutorial snapshot (mock equivalent of host read_baseline). */
export function mockTutorialBaseline(snapshot: ProjectSnapshot): TutorialBaseline {
  const scenes = (snapshot.project as unknown as { scenes?: Record<string, { steps?: Array<Record<string, unknown>> }> }).scenes ?? {};
  const steps = (scene: string) => scenes[scene]?.steps ?? [];
  const find = (scene: string, type: string, id: string) =>
    steps(scene).find((step) => step.type === type && step.id === id) ?? {};
  const intro = find("welcome", "line", "intro_line");
  const bg = find("welcome", "background", "bg");
  const branch = find("workshop", "choice", "branch");
  const theme = (snapshot.theme as unknown as { dialogue?: { box?: { color?: string } } } | null);
  return {
    change_line: { text: String(intro.text ?? "") },
    add_choice: { options: Array.isArray(branch.options) ? branch.options.length : 0 },
    swap_background: { asset: String(bg.asset ?? "") },
    change_box_colour: { color: String(theme?.dialogue?.box?.color ?? "") },
    move_quick_bar: tutorialPlacement(snapshot.theme),
  };
}

interface MockTutorialState {
  tutorial_state_version: 1;
  locale_variant: "en" | "ru";
  source_hash: string;
  completed: TutorialStepId[];
  style_floor: TutorialStyleFloor;
}

function parseTutorialState(raw: string | null): MockTutorialState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<MockTutorialState>;
    if (!value || value.tutorial_state_version !== 1) return null;
    if (value.locale_variant !== "en" && value.locale_variant !== "ru") return null;
    if (typeof value.source_hash !== "string") return null;
    if (!Array.isArray(value.completed)) return null;
    const completed = value.completed.filter((id): id is TutorialStepId => typeof id === "string" && TUTORIAL_STEPS.includes(id as TutorialStepId));
    if (completed.length !== value.completed.length || new Set(completed).size !== completed.length) return null;
    const floor = value.style_floor as Partial<TutorialStyleFloor> | undefined;
    if (!floor || typeof floor !== "object") return null;
    const style_floor: TutorialStyleFloor = {
      box_color: typeof floor.box_color === "string" ? floor.box_color : null,
      quick_bar: floor.quick_bar ?? null,
    };
    return {
      tutorial_state_version: 1,
      locale_variant: value.locale_variant,
      source_hash: value.source_hash,
      completed,
      style_floor,
    };
  } catch {
    return null;
  }
}

function readTutorialState(): MockTutorialState | null {
  return parseTutorialState(storageGet(TUTORIAL_STATE_KEY));
}

function writeTutorialState(state: MockTutorialState): void {
  storageSet(TUTORIAL_STATE_KEY, JSON.stringify(state));
}

function tutorialWorkingSnapshot(): ProjectSnapshot | null {
  const raw = storageGet(diskOverrideKey(TUTORIAL_PATH)) ?? storageGet(TUTORIAL_COPY_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ProjectSnapshot;
    return parsed?.project ? parsed : null;
  } catch {
    return null;
  }
}

function rememberRecent(path: string, title: string): void {
  recent = [
    { path, title, last_opened: Math.floor(Date.now() / 1000) },
    ...recent.filter((entry) => entry.path !== path),
  ];
}

export const mockApi: EditorApi = {
  async info() {
    // Tests stand in for the system's language here (QA D5).
    const osLocale = typeof localStorage !== "undefined" ? localStorage.getItem("vn-mock-os-locale") : null;
    return osLocale ? { ...info, os_locale: osLocale } : info;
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
    if (path === TUTORIAL_PATH) return mockApi.tutorialStart();
    const requested = path || DEMO_PATH;
    if (mockMissingProjects.has(requested)) {
      const raw = `Cannot open \`${requested}\`: not found`;
      failApp("io.open", raw, { target: projectFolderTarget(), details: raw });
    }
    const rawDisk = mockDiskProjects.get(requested);
    if (rawDisk !== undefined) {
      let parsed: { meta?: { format_version?: number } } | null = null;
      try {
        parsed = JSON.parse(rawDisk) as { meta?: { format_version?: number } };
      } catch {
        failApp("format.parse", "project.json: invalid JSON", {
          target: projectFolderTarget(),
          details: rawDisk,
        });
      }
      const found = parsed?.meta?.format_version ?? 0;
      if (found > FORMAT_VERSION) {
        failApp("format.unsupported_version", `project format version ${found} is newer than supported version ${FORMAT_VERSION}`, {
          params: { found: String(found), supported: String(FORMAT_VERSION) },
          target: projectFolderTarget(),
          details: rawDisk,
        });
      }
    }
    switchTo(requested);
    const override = storageGet(diskOverrideKey(requested));
    if (override) {
      try {
        const parsed = JSON.parse(override) as ProjectSnapshot;
        if (parsed?.project) snapshot = parsed;
      } catch {
        storageRemove(diskOverrideKey(requested));
      }
    }
    if (!snapshot) snapshot = await loadDemo();
    diskHash = mockSnapshotHash(snapshot.project, snapshot.theme, snapshot.screens);
    snapshot = { ...snapshot, disk_hash: diskHash, path: requested };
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
    const created = await emptySnapshot(req.title, req.base_width, req.base_height, req.lang);
    const path = slug(req.title);
    switchTo(path);
    snapshot = created;
    diskHash = mockSnapshotHash(snapshot.project, snapshot.theme, snapshot.screens);
    snapshot = { ...snapshot, disk_hash: diskHash, path };
    recent = [
      {
        path,
        title: snapshot.project.meta.title,
        last_opened: Math.floor(Date.now() / 1000),
      },
      ...recent.filter((entry) => entry.path !== path),
    ];
    // A copy: the mock's own snapshot changes on import, the editor's must not
    // change under it (or a refresh sees no new asset).
    return { ...snapshot };
  },
  async projectSave(req) {
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    savedProject = req.project;
    const hasScreens = screensHaveContent(req.screens);
    if (hasScreens && req.screens) {
      await ensureWasm();
      const canonical = wasmCanonicalScreens(JSON.stringify(req.screens));
      const parsed = JSON.parse(canonical) as Screens | { error?: string };
      if (!Array.isArray(parsed) && typeof parsed === "object" && "error" in parsed) {
        throw new Error(parsed.error ?? t("error.validator"));
      }
      savedScreens = canonical;
    } else {
      savedScreens = null;
    }
    const removed: string[] = [];
    const written: string[] = [];
    if (!hasScreens && snapshot.screens !== null) removed.push("screens.json");
    let credits = snapshot.credits;
    if (req.credits) {
      const file = req.credits.file;
      if (!CREDITS_FILES.includes(file)) failApp("io.save", `\`${file}\` is not a credits file name`, { target: projectFolderTarget() });
      const others = creditsPaths.filter((path) => path !== file);
      if (creditsHaveText(req.credits.text)) {
        creditsPaths = [...others, file];
        written.push(file);
      } else {
        if (creditsPaths.includes(file)) removed.push(file);
        creditsPaths = others;
      }
      credits = { ...req.credits };
    }
    diskHash = mockSnapshotHash(req.project, req.theme, req.screens);
    snapshot = {
      ...snapshot,
      project: req.project,
      theme: req.theme,
      screens: req.screens,
      credits,
      issues: snapshot.issues,
      disk_hash: diskHash,
    };
    if (lastPath) {
      storageRemove(recoveryKey(lastPath));
      const overrideKey = diskOverrideKey(lastPath);
      if (lastPath === TUTORIAL_PATH || storageGet(overrideKey) !== null) {
        storageSet(overrideKey, JSON.stringify({ ...snapshot, assets: [], issues: [] }));
        if (lastPath === TUTORIAL_PATH) {
          storageSet(TUTORIAL_COPY_KEY, JSON.stringify({ ...snapshot, assets: [], issues: [] }));
        }
      }
    }
    return {
      written: [...projectFileList(req.project, req.theme, req.screens), ...written],
      removed,
    } satisfies SaveResult;
  },
  async recoveryRead() {
    if (!lastPath || !snapshot) return null;
    const asides = asideNumbers(lastPath);
    const fresh = readCopy(recoveryKey(lastPath));
    if (fresh) return { ...fresh, ...earlierCopy(lastPath, asides) };
    const [aside, ...older] = asides;
    const kept = aside === undefined ? null : readCopy(asideKey(lastPath, aside));
    return kept && { ...kept, own: false, aside, ...earlierCopy(lastPath, older) };
  },
  async recoveryWrite(req: RecoverySlices) {
    if (!lastPath || !snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    const recovery: RecoverySnapshot = {
      recovery_version: 1,
      project_path: lastPath,
      project_title: req.project.meta.title,
      saved_at_ms: Date.now(),
      base_hash: diskHash,
      editor_instance_id: editorInstanceId,
      pid: null,
      snapshot: {
        project: req.project,
        theme: req.theme,
        screens: req.screens,
        ...(req.credits ? { credits: req.credits } : {}),
      },
    };
    const text = JSON.stringify(recovery, null, 2) + "\n";
    if (new TextEncoder().encode(text).length > MAX_RECOVERY_BYTES) {
      failApp("recovery.too_large", `The recovery copy is larger than ${MAX_RECOVERY_MIB} MiB.`, {
        params: { mib: MAX_RECOVERY_MIB },
        target: noneTarget(),
        details: `recovery copy is ${new TextEncoder().encode(text).length} bytes`,
      });
    }
    try {
      if (mockRecoveryWriteFailure !== null) throw new Error(mockRecoveryWriteFailure);
      storageSet(recoveryKey(lastPath), text);
    } catch (error) {
      const textError = errorMessageText(error);
      if ((error as { code?: string })?.code === "too_large") {
        failApp("recovery.too_large", `The recovery copy is larger than ${MAX_RECOVERY_MIB} MiB.`, {
          params: { mib: MAX_RECOVERY_MIB },
          target: noneTarget(),
          details: textError,
        });
      }
      failApp("recovery.write_failed", "Could not write the crash-recovery copy.", {
        target: noneTarget(),
        details: textError,
      });
    }
    return {
      saved_at_ms: recovery.saved_at_ms,
      base_hash: recovery.base_hash,
      editor_instance_id: recovery.editor_instance_id,
    };
  },
  async recoveryClear(path) {
    const of = path ?? lastPath;
    if (!of) return;
    storageRemove(recoveryKey(of));
  },
  async recoverySetAside() {
    if (!lastPath) return;
    const text = storageGet(recoveryKey(lastPath));
    if (text === null) return;
    if (mockRecoveryWriteFailure !== null) failApp("recovery.write_failed", mockRecoveryWriteFailure, { target: noneTarget() });
    let number = (JSON.parse(text) as RecoverySnapshot).saved_at_ms;
    while (storageGet(asideKey(lastPath, number)) !== null) number += 1;
    storageSet(asideKey(lastPath, number), text);
    storageRemove(recoveryKey(lastPath));
  },
  async recoveryDropAside(aside) {
    if (lastPath) storageRemove(asideKey(lastPath, aside));
  },
  async editorClose() {
    document.documentElement.dataset.mockWindow = "closed";
  },
  async projectClose() {
    if (lastPath !== null && snapshot) otherProjects.set(lastPath, snapshot);
    lastPath = null;
    snapshot = null;
  },
  async previewClose() {},
  async windowRestarted() {
    // A reload stands for the crash when a test has left the project's path here.
    const path = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(MOCK_RESTARTED_KEY);
    if (path === null) return null;
    sessionStorage.removeItem(MOCK_RESTARTED_KEY);
    afterRestart = true;
    return { project_path: path || null };
  },
  onWindowClose(mayClose) {
    // Tests send the event; the attribute stands for the closed window.
    const onClose = () => void mayClose().catch(() => true).then((close) => {
      if (close) document.documentElement.dataset.mockWindow = "closed";
    });
    window.addEventListener("mock-window-close", onClose);
    return () => window.removeEventListener("mock-window-close", onClose);
  },
  onGameInUse(handler) {
    // Tests send the event.
    const onUse = (event: Event) => handler((event as CustomEvent<boolean>).detail);
    window.addEventListener("mock-game-in-use", onUse);
    return () => window.removeEventListener("mock-game-in-use", onUse);
  },
  async projectReveal() {
    /* no filesystem in the browser mock */
  },
  async assetsList() {
    return snapshot?.assets ?? [];
  },
  async assetsImport(req) {
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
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
        const raw = "The browser mock imports files from the browser only.";
        report.errors.push(appError("asset.import.source_unreadable", raw, { target: noneTarget() }));
        continue;
      }
      const ext = source.name.split(".").pop()?.toLowerCase() ?? "";
      if (req.kind === "font") {
        if (["ttf", "otf"].includes(ext)) fonts.push(source);
        else if (["txt", "md"].includes(ext)) licences.push(source);
        else {
          const raw = `\`${source.name}\` is not a font or licence file`;
          report.errors.push(appError("asset.import.not_font_or_licence", raw, {
            params: { name: source.name },
            target: noneTarget(),
          }));
        }
        continue;
      }
      if (!accepted.includes(ext)) {
        const raw = `\`${source.name}\` is not a ${req.kind} file`;
        report.errors.push(appError("asset.import.not_kind", raw, {
          params: { name: source.name, kind: req.kind },
          target: noneTarget(),
        }));
        continue;
      }
      addMockAsset(folder, source.name, source.bytes, report);
    }
    if (req.kind === "font") {
      if (fonts.length === 0) {
        failApp("asset.import.font_required", "A font import needs a .ttf/.otf file.", {
          target: noneTarget(),
        });
      }
      if (licences.length === 0) {
        const name = fonts[0].name ?? "font";
        failApp("asset.import.licence_required", `A font import needs its licence file for \`${name}\`.`, {
          params: { name },
          target: noneTarget(),
        });
      }
      report.licences = licences.length;
      const merged = mergeLicences(licences);
      for (const licence of licences) checkMockLicence(licence);
      for (const font of fonts) {
        try {
          checkMockFont(font);
        } catch (error) {
          report.errors.push(error as AppError);
          continue;
        }
        const path = addMockAsset(folder, font.name!, font.bytes!, report);
        if (path) {
          const stem = path.split("/").pop()!.replace(/\.[^.]+$/, "");
          addMockAsset(folder, `${stem}_LICENSE.txt`, merged, report);
        }
      }
    }
    return report;
  },
  async fontFile(asset: string) {
    const added = contents.get(asset);
    if (added) return new Uint8Array(added).buffer;
    const response = await fetch(`/mock-demo/${asset}`);
    if (!response.ok) throw new Error(`no font ${asset}`);
    return response.arrayBuffer();
  },
  async fontCheck(font: AssetSource) {
    return { name: checkMockFont(font), licence: null };
  },
  async fontAdd(req: { font: AssetSource; licence: AssetSource }) {
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    checkMockLicence(req.licence);
    const report: ImportReport = { imported: [], skipped: [], errors: [] };
    const inProject = req.font.kind === "asset";
    if (!inProject) checkMockFont(req.font);
    const font = inProject ? req.font.path! : addMockAsset("assets/fonts", req.font.name!, req.font.bytes!, report);
    if (!font) throw report.errors[0];
    const stem = font.split("/").pop()!.replace(/\.[^.]+$/, "");
    const licence = addMockAsset("assets/fonts", `${stem}_LICENSE.txt`, mergeLicences([req.licence]), report)!;
    return { font, licence };
  },
  async animationImport(req: AnimationImportRequest) {
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    const name = req.name.trim();
    if (!name || name.includes(".") || name.includes("/") || name.includes("\\")) {
      failApp("asset.import.invalid_name", "Animation name must be a bare name without dots or folders.", {
        target: noneTarget(),
      });
    }
    const asset = `assets/images/${name}.anim.json`;
    if (snapshot.assets.some((item) => item.path === asset)) {
      failApp("asset.import.exists", `Animation \`${name}\` already exists.`, {
        params: { name: `${name}.anim.json` },
        target: assetTarget(asset),
      });
    }
    const isFile = req.kind === "file";
    if (req.sources.length === 0) {
      failApp("asset.import.empty", "Choose an animation file or frame sequence.", { target: noneTarget() });
    }
    if (isFile && req.sources.length !== 1) {
      failApp("asset.import.too_many_files", "An animated file import needs exactly one file.", { target: noneTarget() });
    }
    const frames: string[] = [];
    const added: AssetEntry[] = [];
    let sourceFile = "";
    const bytesByPath = new Map<string, number[]>();
    for (let index = 0; index < req.sources.length; index += 1) {
      const source = req.sources[index];
      if (source.kind !== "bytes" || !source.name || !source.bytes) {
        failApp("asset.import.source_unreadable", "The browser mock imports files from the browser only.", {
          target: noneTarget(),
        });
      }
      const ext = source.name.split(".").pop()?.toLowerCase() ?? "";
      if (isFile) {
        if (!["gif", "png", "apng", "webp"].includes(ext)) {
          failApp("asset.import.unsupported_source", `Unsupported animation source \`${source.name}\`.`, {
            params: { name: source.name },
            target: noneTarget(),
          });
        }
        let storedName = source.name;
        let n = 2;
        while (snapshot.assets.some((item) => item.path === `assets/images/${storedName}`)) {
          storedName = `${source.name.replace(/\.[^.]+$/, "")}_${n++}.${ext}`;
        }
        sourceFile = `assets/images/${storedName}`;
        contents.set(sourceFile, source.bytes);
        added.push({ path: sourceFile, kind: "image", bytes: source.bytes.length, animation_source: true });
        frames.push(sourceFile);
        bytesByPath.set(sourceFile, source.bytes);
      } else {
        if (!["png", "webp"].includes(ext)) {
          failApp("asset.import.bad_frame", `Frame \`${source.name}\` must be PNG or WebP.`, {
            params: { name: source.name },
            target: noneTarget(),
          });
        }
        const framePath = `assets/images/${name}/${String(index + 1).padStart(4, "0")}.${ext}`;
        contents.set(framePath, source.bytes);
        added.push({ path: framePath, kind: "image", bytes: source.bytes.length, animation_source: true });
        frames.push(framePath);
        bytesByPath.set(framePath, source.bytes);
      }
    }
    const dims = req.frame_dims ?? [];
    const first = dims[0] ?? [1, 1];
    const sidecar: Record<string, unknown> = {
      animation_version: 1,
      source: isFile ? { kind: "file", path: sourceFile } : { kind: "sequence", frames, fps: req.fps ?? 12 },
    };
    if (req.fps != null) sidecar.fps = req.fps;
    if (req.delays_ms && req.delays_ms.length > 0) sidecar.delays_ms = req.delays_ms;
    sidecar.mode = req.mode ?? "once";
    sidecar.loop_start = req.loop_start ?? 0;
    if (req.rest_frame != null) sidecar.rest_frame = req.rest_frame;
    sidecar.scale = req.scale ?? 1;
    const json = JSON.stringify(sidecar, null, 2) + "\n";
    await ensureWasm();
    const issues = parseIssues(wasmValidateAnimationSidecar(asset, json, JSON.stringify(dims)));
    if (isFile && sourceFile.toLowerCase().endsWith(".gif") && (req.frame_count ?? 1) > 1) {
      issues.push(JSON.parse(wasmAnimatedGifHint(sourceFile, req.frame_count ?? 1)) as Issue);
    }
    const error = issues.find((issue) => issue.severity === "error");
    if (error) {
      for (const path of [...frames]) {
        contents.delete(path);
      }
      failApp("asset.import.invalid_animation", error.message, { target: noneTarget() });
    }
    const encoder = new TextEncoder();
    const sidecarBytes = Array.from(encoder.encode(json));
    contents.set(asset, sidecarBytes);
    snapshot.assets = [
      ...snapshot.assets,
      ...added,
      { path: asset, kind: "animation" as const, bytes: sidecarBytes.length },
    ].sort((a, b) => a.path.localeCompare(b.path));
    const mode = (req.mode ?? "once") as AnimationInfo["mode"];
    const info: AnimationInfo = {
      asset,
      source: isFile ? { kind: "file", path: sourceFile } : { kind: "sequence", frames, fps: req.fps ?? 12 },
      fps: req.fps ?? null,
      delays_ms: req.delays_ms ?? null,
      mode,
      loop_start: req.loop_start ?? 0,
      rest_frame: req.rest_frame ?? null,
      scale: req.scale ?? 1,
      frames,
      frame_count: req.frame_count ?? frames.length,
      width: first[0],
      height: first[1],
    };
    animationMeta.set(asset, info);
    return {
      asset,
      frame_count: info.frame_count,
      width: info.width,
      height: info.height,
      frames,
      issues,
    } satisfies AnimationImportResult;
  },
  async animationInfo(asset) {
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    const cached = animationMeta.get(asset);
    if (cached) return cached;
    const sidecar = contents.get(asset);
    if (!sidecar) {
      failApp("asset.read.failed", `\`${asset}\` was not found.`, {
        target: assetTarget(asset),
      });
    }
    const parsed = JSON.parse(new TextDecoder().decode(new Uint8Array(sidecar)));
    const frames = parsed.source?.kind === "file" ? [parsed.source.path] : (parsed.source?.frames ?? []);
    const info: AnimationInfo = {
      asset,
      source: parsed.source,
      fps: parsed.fps ?? null,
      delays_ms: parsed.delays_ms ?? null,
      mode: parsed.mode ?? "once",
      loop_start: parsed.loop_start ?? 0,
      rest_frame: parsed.rest_frame ?? null,
      scale: parsed.scale ?? 1,
      frames,
      frame_count: frames.length,
      width: 1,
      height: 1,
    };
    animationMeta.set(asset, info);
    return info;
  },
  async animationFrame(asset, frame) {
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    const sidecarBytes = contents.get(asset);
    if (!sidecarBytes) return null;
    const sidecar = JSON.parse(new TextDecoder().decode(new Uint8Array(sidecarBytes)));
    const index = frame ?? sidecar.rest_frame ?? 0;
    if (sidecar.source?.kind === "sequence") {
      const framePath = sidecar.source.frames?.[index];
      const bytes = framePath ? contents.get(framePath) : null;
      if (!bytes) return null;
      return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    }
    const sourcePath = sidecar.source?.path;
    const sourceBytes = sourcePath ? contents.get(sourcePath) : null;
    if (!sourceBytes) return null;
    const Decoder = (globalThis as unknown as { ImageDecoder?: new (init: { data: BufferSource; type: string }) => { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null }; decode: (opts: { frameIndex: number }) => Promise<{ image: CanvasImageSource & { close?: () => void } }>; close: () => void } }).ImageDecoder;
    if (!Decoder) return null;
    const ext = sourcePath.split(".").pop()?.toLowerCase() ?? "";
    const mime = ext === "gif" ? "image/gif" : ext === "webp" ? "image/webp" : "image/png";
    try {
      const decoder = new Decoder({ data: new Uint8Array(sourceBytes), type: mime });
      await decoder.tracks.ready;
      const count = Math.max(1, decoder.tracks.selectedTrack?.frameCount ?? 1);
      const { image } = await decoder.decode({ frameIndex: Math.min(Math.max(0, index), count - 1) });
      const canvas = document.createElement("canvas");
      const width = Number((image as unknown as { displayWidth?: number }).displayWidth ?? 1);
      const height = Number((image as unknown as { displayHeight?: number }).displayHeight ?? 1);
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.drawImage(image, 0, 0);
      image.close?.();
      decoder.close();
      return canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  },
  async assetsDelete(req) {
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    const references = mockReferences(snapshot.project, req.asset);
    if (references.length > 0 && !req.force) return { removed: false, references };
    const url = previews.get(req.asset);
    if (url) URL.revokeObjectURL(url);
    previews.delete(req.asset);
    contents.delete(req.asset);
    if (req.asset.endsWith(".anim.json")) {
      const meta = animationMeta.get(req.asset);
      for (const frame of meta?.frames ?? []) {
        previews.delete(frame);
        contents.delete(frame);
      }
      animationMeta.delete(req.asset);
      snapshot.assets = snapshot.assets.filter(
        (asset) => asset.path !== req.asset && !(meta?.frames ?? []).includes(asset.path),
      );
    } else {
      snapshot.assets = snapshot.assets.filter((asset) => asset.path !== req.asset);
    }
    return { removed: true, references };
  },
  async assetsRename(req) {
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    const references = mockReferences(snapshot.project, req.asset);
    const folder = req.asset.split("/").slice(0, -1).join("/");
    const newPath = `${folder}/${req.new_name}`;
    const ext = req.new_name.split(".").pop()?.toLowerCase() ?? "";
    const accepted = folder.endsWith("/images")
      ? ["png", "jpg", "jpeg", "webp", "gif"]
      : folder.endsWith("/audio")
        ? ["ogg", "mp3", "wav"]
        : folder.endsWith("/fonts")
          ? ["ttf", "otf"]
          : [];
    if (!req.asset.endsWith(".anim.json") && accepted.length > 0 && !accepted.includes(ext)) {
      const kind = folder.endsWith("/images") ? "image" : folder.endsWith("/audio") ? "audio" : "font";
      failApp("asset.rename.not_kind", `\`${req.new_name}\` does not look like a ${kind} file`, {
        params: { name: req.new_name },
        target: assetTarget(req.asset),
      });
    }
    if (req.asset.endsWith(".anim.json")) {
      if (!req.new_name.endsWith(".anim.json")) {
        failApp("asset.rename.invalid_name", "Animation names must be bare names ending in .anim.json.", {
          target: assetTarget(req.asset),
        });
      }
      if (snapshot.assets.some((item) => item.path === newPath)) {
        failApp("asset.rename.exists", `\`${newPath}\` already exists`, {
          params: { name: req.new_name },
          target: assetTarget(newPath),
        });
      }
      const meta = animationMeta.get(req.asset);
      if (meta) {
        const oldStem = req.asset.replace(/\.anim\.json$/, "");
        const newStem = newPath.replace(/\.anim\.json$/, "");
        const frames = meta.frames.map((frame) => frame.startsWith(`${oldStem}/`) ? `${newStem}/${frame.slice(oldStem.length + 1)}` : !meta.source || meta.source.kind === "file" ? `${newStem}.${frame.split(".").pop()}` : frame);
        const nextMeta: AnimationInfo = {
          ...meta,
          asset: newPath,
          frames,
          source: meta.source.kind === "file"
            ? { kind: "file", path: frames[0] }
            : { ...meta.source, frames },
        };
        animationMeta.delete(req.asset);
        animationMeta.set(newPath, nextMeta);
        for (let i = 0; i < meta.frames.length; i += 1) {
          const oldFrame = meta.frames[i];
          const newFrame = frames[i];
          const bytes = contents.get(oldFrame);
          if (bytes) {
            contents.delete(oldFrame);
            contents.set(newFrame, bytes);
          }
          for (let j = snapshot.assets.length - 1; j >= 0; j -= 1) {
            if (snapshot.assets[j].path === oldFrame) snapshot.assets.splice(j, 1);
          }
          snapshot.assets.push({ path: newFrame, kind: "image", bytes: bytes?.length ?? 0, animation_source: true });
        }
        const sidecarBytes = Array.from(new TextEncoder().encode(JSON.stringify({
          animation_version: 1,
          source: nextMeta.source,
          ...(nextMeta.fps != null ? { fps: nextMeta.fps } : {}),
          ...(nextMeta.delays_ms ? { delays_ms: nextMeta.delays_ms } : {}),
          mode: nextMeta.mode,
          loop_start: nextMeta.loop_start,
          ...(nextMeta.rest_frame != null ? { rest_frame: nextMeta.rest_frame } : {}),
          scale: nextMeta.scale,
        }, null, 2) + "\n"));
        contents.delete(req.asset);
        contents.set(newPath, sidecarBytes);
        const oldSidecar = snapshot.assets.find((item) => item.path === req.asset);
        const sidecarIndex = snapshot.assets.findIndex((item) => item.path === req.asset);
        if (sidecarIndex >= 0) {
          snapshot.assets[sidecarIndex] = { path: newPath, kind: "animation", bytes: sidecarBytes.length };
        } else {
          snapshot.assets.push({ path: newPath, kind: "animation", bytes: sidecarBytes.length });
        }
        void oldSidecar;
        snapshot.assets.sort((a, b) => a.path.localeCompare(b.path));
        return { asset: newPath, references };
      }
    }
    if (snapshot.assets.some((asset) => asset.path === newPath)) {
      failApp("asset.rename.exists", `\`${newPath}\` already exists`, {
        params: { name: req.new_name },
        target: assetTarget(newPath),
      });
    }
    const asset = snapshot.assets.find((item) => item.path === req.asset);
    if (!asset) {
      failApp("asset.read.failed", `\`${req.asset}\` was not found.`, {
        target: assetTarget(req.asset),
      });
    }
    asset.path = newPath;
    const url = previews.get(req.asset);
    if (url) {
      previews.delete(req.asset);
      previews.set(newPath, url);
    } else {
      previews.set(newPath, `/mock-demo/${req.asset}`);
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
    return validate(req.project, req.theme, req.screens ?? null, snapshot?.assets ?? [], req.credits);
  },
  async styleSave(styleJson) {
    await ensureWasm();
    if (new TextEncoder().encode(styleJson).length > MAX_STYLE_IMPORT_BYTES) {
      throw localizeStyleError({ code: "style.too_large" });
    }
    const canonical = wasmParseStyle(styleJson);
    const parsed = parseStyleJson<StylePreset>(canonical);
    const file_name = `${parsed.id}.vnstyle.json`;
    lastStyleDownload = { file_name, text: canonical };
    triggerStyleDownload(file_name, canonical);
    return file_name;
  },
  async styleImport() {
    await ensureWasm();
    if (typeof document === "undefined") return null;
    return new Promise<StyleImportResult | null>((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".vnstyle.json,application/json";
      input.setAttribute("data-style-import", "1");
      input.style.display = "none";
      let settled = false;
      let focusTimer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        if (focusTimer !== undefined) clearTimeout(focusTimer);
        window.removeEventListener("focus", onFocus);
        input.remove();
      };
      const finish = (value: StyleImportResult | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(localizeStyleError(error));
      };
      const onFocus = () => {
        focusTimer = setTimeout(() => finish(null), 250);
      };
      input.addEventListener("cancel", () => finish(null));
      input.addEventListener("change", () => {
        if (focusTimer !== undefined) clearTimeout(focusTimer);
        const file = input.files?.[0];
        if (!file) {
          finish(null);
          return;
        }
        void (async () => {
          try {
            if (typeof file.size === "number" && file.size > MAX_STYLE_IMPORT_BYTES) {
              throw { code: "style.too_large" };
            }
            const text = await readStyleFileText(file);
            if (new TextEncoder().encode(text).length > MAX_STYLE_IMPORT_BYTES) {
              throw { code: "style.too_large" };
            }
            finish(importStyleText(text));
          } catch (error) {
            // Keep the chosen file's name for the Details fold (native does the same).
            fail(error && typeof error === "object" && !Array.isArray(error) && !(error instanceof Error) ? { ...(error as object), path: file.name } : error);
          }
        })();
      });
      window.addEventListener("focus", onFocus);
      document.body.appendChild(input);
      input.click();
    });
  },
  async myStylesList() {
    await ensureWasm();
    const stored = readMyStyles();
    return Object.keys(stored).sort().map((file): StoredStyle => {
      try {
        return { file, ...importStyleText(stored[file]) };
      } catch (error) {
        const failure = localizeStyleError(error);
        return { file, error: { code: failure.code, message: failure.raw ?? failure.message } };
      }
    });
  },
  async myStylesSave(styleJson) {
    await ensureWasm();
    if (new TextEncoder().encode(styleJson).length > MAX_STYLE_IMPORT_BYTES) {
      throw localizeStyleError({ code: "style.too_large" });
    }
    const canonical = wasmParseStyle(styleJson);
    const { id } = parseStyleJson<StylePreset>(canonical);
    if (!/^[a-z0-9_-]{1,64}$/.test(id)) throw localizeStyleError({ code: "style.parse", message: `Style id \`${id}\` can't be used as a file name.` });
    const file = `${id}.vnstyle.json`;
    writeMyStyles({ ...readMyStyles(), [file]: canonical });
    return file;
  },
  async myStylesDelete(file) {
    const stored = readMyStyles();
    delete stored[file];
    writeMyStyles(stored);
  },
  async bundledStylePresets() {
    await ensureWasm();
    return parseStyleJson<StylePreset[]>(wasmBundledStylePresets());
  },
  async defaultProjectsDir() {
    return "/mock/Documents/VN-Maker";
  },
  async pickFolder() {
    return null;
  },
  async pickImportFiles() {
    return [];
  },
  async pickSaveFolder() {
    // The browser mock has no folder dialog: "choosing" lands on the mock export folder.
    return "/mock/exports";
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
    if (!snapshot) failApp("project.open_first", "Open or create a project first.", { target: noneTarget() });
    // The same plain English lines vn-export sends; the window translates them.
    onProgress?.("Reading the project");
    onProgress?.("Checking the story");
    const report = await validate(snapshot.project, snapshot.theme, snapshot.screens, snapshot.assets ?? []);
    const errors = [...report.issues, ...report.theme_issues, ...report.screens_issues].filter(
      (issue) => issue.severity === "error" && issueBlocksPreview(issue),
    );
    if (errors.length > 0) {
      throw {
        code: "export.validation",
        params: { count: String(errors.length) },
        target: errors[0].target,
        raw: errors.map((issue) => issue.message).join("\n"),
      };
    }
    onProgress?.("Packing the game bundle");
    // `licenses/CREDITS.md` as vn-export writes it: generated from the asset
    // credits (the credits file text as "Other notes"), else that file as is.
    const handWritten = snapshot.credits?.text ?? "";
    const generated = wasmCreditsMarkdown(JSON.stringify(snapshot.project), JSON.stringify(snapshot.theme ?? null), licencesJson(snapshot.assets), handWritten.trim() ? handWritten : undefined);
    lastExportCredits = generated ?? (handWritten.trim() ? handWritten : null);
    onProgress?.("Writing the web build");
    onProgress?.("Export finished");
    return {
      target: req.target,
      output: `/mock/exports/${slug(snapshot.project.meta.title)}-${req.target}.zip`,
      game_name: snapshot.project.meta.title,
      bundle_size: 99_300,
      // The browser mock writes no file; this stands for the zip the host reports.
      output_size: MOCK_EXPORT_ZIP_BYTES,
      // vn-export says again what «Problems» says about letters.
      warnings: report.issues.filter((issue) => issue.kind === "unrenderable_characters"),
      // As vn-export: the credits file packed next to the game.
      credits: CREDITS_FILES.find((file) => creditsPaths.includes(file)),
    } satisfies ExportReport;
  },
  async revealExport() {
    /* no filesystem in the browser mock */
  },
  async previewStill(req: { scene: string; step_id?: string; play?: boolean; project_json?: string; theme_json?: string | null; screens_json?: string | null; generation?: string }) {
    const gen = req.generation ? `&gen=${encodeURIComponent(req.generation)}` : "";
    let project: Project | null = null;
    let theme: Theme | null = null;
    let screens: Screens | null = null;
    try {
      if (req.project_json) project = JSON.parse(req.project_json) as Project;
    } catch {
      failApp("preview.invalid_snapshot", "invalid project snapshot", { target: noneTarget() });
    }
    if (!project) failApp("preview.invalid_snapshot", "invalid project snapshot", { target: noneTarget() });
    try {
      if (req.theme_json && req.theme_json !== "null") theme = JSON.parse(req.theme_json) as Theme;
    } catch {
      failApp("preview.invalid_snapshot", "invalid theme snapshot", { target: noneTarget() });
    }
    try {
      if (req.screens_json && req.screens_json !== "null") screens = JSON.parse(req.screens_json) as Screens;
    } catch {
      failApp("preview.invalid_snapshot", "invalid screens snapshot", { target: noneTarget() });
    }
    const report = await validate(project, theme, screens, snapshot?.assets ?? []);
    const errors = [...report.issues, ...report.theme_issues, ...report.screens_issues].filter(
      (issue) => issue.severity === "error" && issueBlocksPreview(issue),
    );
    if (errors.length > 0) {
      throw {
        code: "validation",
        message: "preview validation failed",
        issues: errors,
      };
    }
    if (!project?.scenes?.[req.scene]) {
      throw {
        code: "preview.start",
        target: { kind: "project_field", field: "start_scene" },
        raw: `unknown scene "${req.scene}"`,
        message: `Cannot start preview: scene "${req.scene}" was not found in the project.`,
      };
    }
    // The static mock player draws its fake stills from this snapshot.
    const drawn = theme && (JSON.parse(mockReadableTheme(JSON.stringify(theme))) as Theme);
    (window as unknown as { __vnMockSnapshot?: unknown }).__vnMockSnapshot = { project, theme: drawn, screens };
    const typedProject = project as unknown as { scenes?: Record<string, { steps?: Array<{ type?: string }>; exit?: { type?: string } }> };
    const typedTheme = theme as unknown as {
      dialogue?: { mode?: string; box?: { positioning?: { offset?: { x?: number; y?: number } } } };
      quick_bar?: { mode?: string; positioning?: { offset?: { x?: number; y?: number } } };
      title?: {
        logo_positioning?: { offset?: { x?: number; y?: number } };
        title_positioning?: { offset?: { x?: number; y?: number } };
        subtitle_positioning?: { offset?: { x?: number; y?: number } };
      };
      save_slots?: { grid_positioning?: { offset?: { x?: number; y?: number } } };
    } | null;
    const scenes = Object.values(typedProject.scenes ?? {});
    const hasChoice = scenes.some(
      (scene) =>
        scene.exit?.type === "choice" ||
        (scene.steps ?? []).some((step) => step.type === "choice"),
    );
    const hasEnd = scenes.some(
      (scene) => scene.exit?.type === "end" || scene.exit?.type === "choice",
    );
    const adv = typedTheme?.dialogue?.mode === "adv";
    const drawer = typedTheme?.quick_bar?.mode === "drawer";
    // `x,y,anchor` of a theme positioning; nothing when the element keeps
    // its default place (the mock mirrors `layout::placed_rect`, #ct5qqije).
    const placeParam = (positioning: { anchor?: string; offset?: { x?: number; y?: number } } | undefined) => {
      if (!positioning) return "";
      const x = Number(positioning.offset?.x ?? 0);
      const y = Number(positioning.offset?.y ?? 0);
      return Number.isFinite(x) && Number.isFinite(y) ? `${x},${y},${positioning.anchor ?? "center"}` : "";
    };
    const dlgOff = placeParam(typedTheme?.dialogue?.box?.positioning);
    const qbOff = placeParam(typedTheme?.quick_bar?.positioning);
    const logoOff = placeParam(typedTheme?.title?.logo_positioning);
    const titleOff = placeParam(typedTheme?.title?.title_positioning);
    const subtitleOff = placeParam(typedTheme?.title?.subtitle_positioning);
    const gridOff = placeParam(typedTheme?.save_slots?.grid_positioning);
    return {
      url:
        `/mock-player/index.html?still=1&audio=0${gen}` +
        `&has_choice=${hasChoice ? 1 : 0}&has_end=${hasEnd ? 1 : 0}` +
        `&adv=${adv ? 1 : 0}&drawer=${drawer ? 1 : 0}` +
        `${dlgOff ? `&dlg_off=${dlgOff}` : ""}${qbOff ? `&qb_off=${qbOff}` : ""}` +
        `${logoOff ? `&logo_off=${logoOff}` : ""}${titleOff ? `&title_off=${titleOff}` : ""}` +
        `${subtitleOff ? `&subtitle_off=${subtitleOff}` : ""}${gridOff ? `&grid_off=${gridOff}` : ""}`,
      mock: true,
      theme_gates_behind: mockGatesBehind(),
    };
  },
  async previewStillCleanup() {
    /* no filesystem/cache in the browser mock */
  },
  async previewStart(req) {
    let project = snapshot?.project;
    if (req.project_json) {
      try {
        project = JSON.parse(req.project_json) as Project;
      } catch {
        failApp("preview.invalid_snapshot", "invalid project snapshot", { target: noneTarget() });
      }
    }
    if (!project || !project.scenes[req.start_scene]) {
      throw {
        code: "preview.start",
        target: { kind: "project_field", field: "start_scene" },
        raw: `unknown scene "${req.start_scene}"`,
        message: `Cannot start preview: scene "${req.start_scene}" was not found in the project.`,
      };
    }
    const scene = encodeURIComponent(req.start_scene);
    const step = req.start_step ? `&step=${encodeURIComponent(req.start_step)}` : "";
    // The stage "Play from here" starts on, from the player's own vn-core
    // (`play_start_state`, with the same lead-in the still gets), so the mock
    // reports what the real player shows.
    let stage = "";
    const leadIn = req.lead_in ?? [];
    if (req.start_step || leadIn.length) {
      await ensureWasm();
      const found = JSON.parse(wasmPlayStartStage(JSON.stringify(project), req.start_scene, req.start_step ?? "", leadIn)) as {
        error?: string;
        background?: string | null;
        sprites?: string[];
        music?: string | null;
      };
      if (!found.error) {
        stage =
          `&bg=${encodeURIComponent(found.background ?? "")}` +
          `&sprites=${encodeURIComponent((found.sprites ?? []).join(","))}` +
          `&music=${encodeURIComponent(found.music ?? "")}`;
      }
    }
    return { url: `/mock-player/index.html?scene=${scene}${step}${stage}`, mock: true };
  },
  async tutorialInfo(locale?: string) {
    const working = tutorialWorkingSnapshot();
    const state = readTutorialState();
    const variant = working && state ? state.locale_variant : normalizeTutorialLocale(locale);
    try {
      const source = await loadSnapshotFrom(`/mock-tutorial/${variant}`);
      const baseline = mockTutorialBaseline(source);
      const source_hash = mockSnapshotHash(source.project, source.theme, source.screens);
      return {
        available: true,
        reason: null,
        source_hash,
        working_project: working ? TUTORIAL_PATH : null,
        baseline,
        completed: state?.completed ?? [],
        locale_variant: variant,
        style_floor: state?.style_floor ?? { box_color: null, quick_bar: null },
      } satisfies TutorialInfo;
    } catch {
      return {
        available: false,
        reason: "The tutorial files are missing from this installation.",
        source_hash: "",
        working_project: working ? TUTORIAL_PATH : null,
        baseline: null,
        completed: state?.completed ?? [],
        locale_variant: variant,
        style_floor: state?.style_floor ?? { box_color: null, quick_bar: null },
      } satisfies TutorialInfo;
    }
  },
  async tutorialStart(locale?: string) {
    const existing = tutorialWorkingSnapshot();
    const state = readTutorialState();
    switchTo(TUTORIAL_PATH);
    if (existing && state) {
      snapshot = { ...existing, disk_hash: mockSnapshotHash(existing.project, existing.theme, existing.screens) };
      diskHash = snapshot.disk_hash ?? "";
      rememberRecent(TUTORIAL_PATH, snapshot.project.meta.title);
      return snapshot;
    }
    const variant = normalizeTutorialLocale(locale);
    let source: ProjectSnapshot;
    try {
      source = await loadSnapshotFrom(`/mock-tutorial/${variant}`);
    } catch {
      failTutorial("tutorial.missing_resource", "The tutorial files are missing from this installation.");
    }
    const nextState: MockTutorialState = {
      tutorial_state_version: 1,
      locale_variant: variant,
      source_hash: mockSnapshotHash(source.project, source.theme, source.screens),
      completed: [],
      style_floor: { box_color: null, quick_bar: null },
    };
    writeTutorialState(nextState);
    snapshot = { ...source };
    diskHash = snapshot.disk_hash ?? "";
    storageSet(TUTORIAL_COPY_KEY, JSON.stringify({ ...snapshot, assets: [], issues: [] }));
    lastPath = TUTORIAL_PATH;
    rememberRecent(TUTORIAL_PATH, snapshot.project.meta.title);
    return snapshot;
  },
  async tutorialReset(locale?: string) {
    const variant = normalizeTutorialLocale(locale);
    let source: ProjectSnapshot;
    try {
      source = await loadSnapshotFrom(`/mock-tutorial/${variant}`);
    } catch {
      failTutorial("tutorial.missing_resource", "The tutorial files are missing from this installation.");
    }
    switchTo(TUTORIAL_PATH);
    storageRemove(diskOverrideKey(TUTORIAL_PATH));
    storageRemove(TUTORIAL_COPY_KEY);
    const nextState: MockTutorialState = {
      tutorial_state_version: 1,
      locale_variant: variant,
      source_hash: mockSnapshotHash(source.project, source.theme, source.screens),
      completed: [],
      style_floor: { box_color: null, quick_bar: null },
    };
    writeTutorialState(nextState);
    snapshot = { ...source };
    diskHash = snapshot.disk_hash ?? "";
    storageSet(TUTORIAL_COPY_KEY, JSON.stringify({ ...snapshot, assets: [], issues: [] }));
    lastPath = TUTORIAL_PATH;
    rememberRecent(TUTORIAL_PATH, snapshot.project.meta.title);
    return snapshot;
  },
  async tutorialSetProgress(completed: TutorialStepId[], styleFloor: TutorialStyleFloor) {
    if (!Array.isArray(completed)) {
      failTutorial("tutorial.validation", "Tutorial progress must be a list of step ids.");
    }
    for (const id of completed) {
      if (!TUTORIAL_STEPS.includes(id)) {
        failTutorial("tutorial.validation", "Tutorial progress contains an unknown step.");
      }
    }
    if (new Set(completed).size !== completed.length) {
      failTutorial("tutorial.validation", "Tutorial progress contains duplicate steps.");
    }
    if (!styleFloor || typeof styleFloor !== "object") {
      failTutorial("tutorial.validation", "Tutorial style floor is invalid.");
    }
    const state = readTutorialState();
    if (!state) {
      failTutorial("tutorial.validation", "Start the tutorial before saving progress.");
    }
    writeTutorialState({ ...state, completed: [...completed], style_floor: styleFloor });
  },
  async exampleOpen() {
    const opened = await mockApi.projectOpen(DEMO_PATH);
    return { path: DEMO_PATH, snapshot: opened };
  },
};

/// Test hook: install a snapshot without fetching the demo or starting wasm.
export function seedMock(value: ProjectSnapshot | null) {
  if (!value) {
    snapshot = null;
    diskHash = "";
    return;
  }
  diskHash = mockSnapshotHash(value.project, value.theme, value.screens);
  snapshot = { ...value, disk_hash: diskHash };
}

/// Test hook: reset the in-memory mock state between vitest cases.
export function resetMock() {
  const previousPath = lastPath;
  snapshot = null;
  recent = [];
  lastPath = null;
  creditsPaths = [];
  lastExportCredits = null;
  savedProject = null;
  savedScreens = null;
  diskHash = "";
  editorInstanceId = newInstanceId();
  previews.clear();
  contents.clear();
  animationMeta.clear();
  lastStyleDownload = null;
  otherProjects.clear();
  mockDiskProjects.clear();
  mockMissingProjects.clear();
  mockRecoveryWriteFailure = null;
  recoveryMemory.clear();
  try {
    if (typeof localStorage !== "undefined") {
      const keys: string[] = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (
          key?.startsWith(RECOVERY_PREFIX) ||
          key?.startsWith(DISK_OVERRIDE_PREFIX) ||
          key === TUTORIAL_STATE_KEY ||
          key === TUTORIAL_COPY_KEY
        ) {
          keys.push(key);
        }
      }
      for (const key of keys) localStorage.removeItem(key);
      if (previousPath) localStorage.removeItem(recoveryKey(previousPath));
    }
  } catch {
    /* no persistent storage in this environment */
  }
}

/// Test hook: simulate an external edit to the disk snapshot without touching
/// the recovery copy (persisted so a page reload still sees the newer disk).
export function mockSimulateDiskEdit(title = "Changed outside the editor") {
  if (!snapshot || !lastPath) return;
  const project = {
    ...snapshot.project,
    meta: { ...snapshot.project.meta, title },
  };
  diskHash = mockSnapshotHash(project, snapshot.theme, snapshot.screens);
  snapshot = { ...snapshot, project, disk_hash: diskHash };
  savedProject = project;
  storageSet(
    diskOverrideKey(lastPath),
    JSON.stringify({ ...snapshot, assets: [], issues: [] }),
  );
}

/// Test hook: mark the stored recovery as belonging to another editor window.
export function mockMarkRecoveryOtherInstance(live: boolean, pid = 4321) {
  if (!lastPath) return;
  const key = recoveryKey(lastPath);
  const raw = storageGet(key);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as RecoverySnapshot & { live_instance?: boolean };
    parsed.editor_instance_id = "other-instance-4321";
    parsed.pid = live ? pid : null;
    parsed.live_instance = live;
    storageSet(key, JSON.stringify(parsed, null, 2) + "\n");
  } catch {
    /* ignore malformed fixtures */
  }
}

/** `licenses/CREDITS.md` of the last mock export (null: none was written). */
let lastExportCredits: string | null = null;
export function mockLastExportCredits(): string | null {
  return lastExportCredits;
}

export function mockDiskHash(): string {
  return diskHash;
}

if (typeof window !== "undefined") {
  (
    window as unknown as {
      __VN_EDITOR_MOCK__?: {
        simulateDiskEdit: (title?: string) => void;
        markRecoveryOtherInstance: (live: boolean, pid?: number) => void;
        lastExportCredits: () => string | null;
      };
    }
  ).__VN_EDITOR_MOCK__ = {
    simulateDiskEdit: mockSimulateDiskEdit,
    markRecoveryOtherInstance: mockMarkRecoveryOtherInstance,
    lastExportCredits: mockLastExportCredits,
  };
}

/** Theme gates the mock's player templates don't have: `vn-mock-old-gates` in
 * localStorage, their names with commas. */
function mockGatesBehind(): Record<string, number> {
  const names = localStorage.getItem("vn-mock-old-gates");
  return Object.fromEntries((names ? names.split(",") : []).map((gate) => [gate, 0]));
}

/** The theme as such a player can read it. */
function mockReadableTheme(themeJson: string): string {
  return (JSON.parse(wasmThemeForPlayer(themeJson, JSON.stringify(mockGatesBehind()))) as { theme: string }).theme;
}

/** What such a player says to a theme with a field of those gates, whatever its
 * value; null when it can read the theme. */
function mockUnknownThemeField(themeJson: string): string | null {
  const theme: unknown = JSON.parse(themeJson || "null");
  const readable: unknown = JSON.parse(mockReadableTheme(themeJson || "null"));
  return sameJson(theme, readable) ? null : "theme.json is invalid: unknown field";
}

function sameJson(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return a === b;
  const [left, right] = [a, b] as Record<string, unknown>[];
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every((key) => key in right && sameJson(left[key], right[key]));
}

/**
 * The mock player's `swap_project` check, like the native player's
 * `validate_swap`: the first project or theme error refuses the swap
 * (null = the swap is valid). Called from `public/mock-player/index.html`.
 */
export async function mockValidateSwap(projectJson: string, themeJson: string): Promise<string | null> {
  const project = JSON.parse(projectJson) as Project;
  const themeValue = JSON.parse(themeJson || "null") as Theme | null;
  const unknown = mockUnknownThemeField(themeJson);
  if (unknown) return unknown;
  const report = await validate(project, themeValue, null, snapshot?.assets ?? []);
  const first = [...report.issues, ...report.theme_issues].find((issue) => issue.severity === "error" && issueBlocksPreview(issue));
  return first ? first.message : null;
}

if (typeof window !== "undefined") {
  (window as unknown as { __vnMockValidateSwap?: typeof mockValidateSwap }).__vnMockValidateSwap = mockValidateSwap;
  // A still's own theme is refused for the same reason.
  (window as unknown as { __vnMockUnknownThemeField?: typeof mockUnknownThemeField }).__vnMockUnknownThemeField = mockUnknownThemeField;
  // The mock player draws the asset authors page the real player appends.
  (window as unknown as { __vnMockAssetCreditsPage?: typeof assetCreditsPage }).__vnMockAssetCreditsPage = assetCreditsPage;
}

export function mockSavedProject(): Project | null {
  return savedProject;
}

export function mockSavedScreens(): string | null {
  return savedScreens;
}

export function mockLastStyleDownload(): { file_name: string; text: string } | null {
  return lastStyleDownload;
}

export function mockAssetText(path: string): string | null {
  const bytes = contents.get(path);
  return bytes ? new TextDecoder().decode(new Uint8Array(bytes)) : null;
}

/** The host's `check_font`: throws the reason, or returns the file's name. */
function checkMockFont(source: AssetSource): string {
  const name = source.name ?? "";
  const bytes = new Uint8Array(source.bytes ?? []);
  const fail = (code: string) => failApp(code, `\`${name}\` can't be the game's font`, { params: { name }, target: noneTarget() });
  if (!/\.(?:ttf|otf)$/i.test(name)) fail("asset.import.not_font");
  let letters = 0;
  try {
    letters = fontCodepoints(bytes.buffer).size;
  } catch {
    // A damaged table points outside the file.
  }
  if (letters === 0) fail("asset.import.font_broken");
  return name;
}

/** The host's `check_licence`. */
function checkMockLicence(source: AssetSource) {
  const name = source.name ?? "";
  const start = String.fromCharCode(...(source.bytes ?? []).slice(0, 4));
  if (/\.(?:ttf|otf|ttc|woff2?)$/i.test(name) || ["\0\x01\0\0", "OTTO", "ttcf", "wOFF", "wOF2"].includes(start)) {
    failApp("asset.import.licence_is_font", `\`${name}\` is a font file, not a licence`, { params: { name }, target: noneTarget() });
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(source.bytes ?? []));
    if (/\.(?:txt|md)$/i.test(name) && text.trim() && !text.includes("\0")) return;
  } catch {
    // Not text.
  }
  failApp("asset.import.licence_not_text", `\`${name}\` is not a licence text`, { params: { name }, target: noneTarget() });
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

/** As the desktop host lists it. The validator is loaded with the project. */
function soundLength(path: string, bytes: number[]): Pick<AssetEntry, "length_ms"> {
  if (fileKind(path) !== "audio") return {};
  const length = wasmAudioLengthMs(new Uint8Array(bytes), path.split(".").pop() ?? "");
  return length === undefined ? {} : { length_ms: Math.round(length) };
}

/** As the desktop host lists a licence file. */
function licenceSays(path: string, bytes: number[]): Pick<AssetEntry, "says"> {
  if (fileKind(path) !== "licence") return {};
  return { says: JSON.parse(wasmFontLicenceCredit(new TextDecoder().decode(new Uint8Array(bytes)))) as AssetEntry["says"] };
}

function addMockAsset(
  folder: string,
  name: string,
  bytes: number[],
  report: ImportReport,
): string | null {
  if (!snapshot) return null;
  if (!name || name.includes("/") || name.includes("\\") || name.includes(":")) {
    report.errors.push(
      appError("asset.import.unsafe_path", `${name} is not a bare file name.`, {
        target: noneTarget(),
      }),
    );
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
  // A new object: the store may hold this one, and must see the list change.
  const assets = [
    ...snapshot.assets,
    { path, kind: fileKind(path), bytes: bytes.length, ...soundLength(path, bytes), ...licenceSays(path, bytes) },
  ].sort((a, b) => a.path.localeCompare(b.path));
  snapshot = { ...snapshot, assets };
  report.imported.push(path);
  return path;
}

function mockReferences(project: Project, asset: string): string[] {
  const refs: string[] = [];
  for (const [id, character] of Object.entries(project.characters)) {
    for (const [expression, path] of Object.entries(character.expressions)) {
      if (path === asset) refs.push(`character \`${id}\`, expression \`${expression}\``);
    }
    for (const [expression, path] of Object.entries(character.talk ?? {})) {
      if (path === asset) refs.push(`character \`${id}\`, talk \`${expression}\``);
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
