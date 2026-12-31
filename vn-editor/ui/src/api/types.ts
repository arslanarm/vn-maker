import type { Issue } from "../gen/Issue";
import type { AppError } from "../problems/present";
import type { StylePreset } from "../gen/StylePreset";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";

import type { Theme } from "../theme/defaults";
export type { Theme, StylePreset };

export interface PreviewInfo {
  url: string;
  mock: boolean;
  /** Theme gates the player is behind on (`learnPlayer`); none for current templates. */
  theme_gates_behind?: Record<string, number>;
}

export interface AssetEntry {
  path: string;
  kind: "image" | "animation" | "audio" | "font" | "licence" | "other";
  bytes: number;
  modified_ms?: number | null;
  animation_source?: boolean;
  /** How long a sound plays; missing when it can't be read. */
  length_ms?: number | null;
  /** What a licence file says about its font: author and licence. */
  says?: import("../gen/AssetCredit").AssetCredit | null;
}

export interface AnimationImportRequest {
  name: string;
  kind: "file" | "sequence";
  sources: AssetSource[];
  fps?: number | null;
  delays_ms?: number[] | null;
  mode?: "loop" | "once" | "ping_pong";
  loop_start: number;
  rest_frame?: number | null;
  scale: number;
  /** Browser-read frame dimensions passed to wasm sidecar validation. */
  frame_dims?: [number, number][];
  frame_count?: number;
}

export interface AnimationImportResult {
  asset: string;
  frame_count: number;
  width: number;
  height: number;
  frames: string[];
  issues: Issue[];
}

export interface AnimationInfo {
  asset: string;
  source: { kind: "file"; path: string } | { kind: "sequence"; frames: string[]; fps?: number | null };
  fps?: number | null;
  delays_ms?: number[] | null;
  mode: "loop" | "once" | "ping_pong";
  loop_start: number;
  rest_frame?: number | null;
  scale: number;
  frames: string[];
  frame_count: number;
  width: number;
  height: number;
}

export interface OpenedExample {
  path: string;
  snapshot: ProjectSnapshot;
}

export interface ProjectSnapshot {
  project: Project;
  theme: Theme | null;
  screens: Screens | null;
  assets: AssetEntry[];
  issues: Issue[];
  /** Canonical hash of the disk snapshot this snapshot was opened/saved from. */
  disk_hash?: string;
  /** The project's own folder. */
  path?: string;
  /** The credits file the editor edits (Project → Credits and licences). */
  credits?: CreditsText | null;
}

/** Plain text of `CREDITS.md` (or `ASSETS.md` when only that one exists).
 * An empty text means "no file": it is created once the field has text. */
export interface CreditsText {
  file: "CREDITS.md" | "ASSETS.md";
  text: string;
}

export type FileDrag =
  /** `paths` comes once, when the drag enters the window. */
  | { type: "over"; x: number; y: number; paths?: string[] }
  | { type: "drop"; x: number; y: number; paths: string[] }
  | { type: "leave" };

export interface AssetSource {
  /** `"asset"`: a file of the project itself (`fontAdd` only). */
  kind: "path" | "bytes" | "asset";
  path?: string;
  name?: string;
  bytes?: number[];
}

export interface ImportReport {
  imported: string[];
  skipped: string[];
  errors: AppError[];
  licences?: number;
}

export interface DeleteReport {
  removed: boolean;
  references: string[];
}

export interface RenameReport {
  asset: string;
  references: string[];
}

export interface SaveResult {
  written: string[];
  removed: string[];
}

export interface ValidationReport {
  issues: Issue[];
  theme_issues: Issue[];
  screens_issues: Issue[];
  runtime_stuck: { scene: string; at: number } | null;
}

export interface RecoverySlices {
  project: Project;
  theme: Theme | null;
  screens: Screens | null;
  /** Only when edited since the last save. */
  credits?: CreditsText | null;
}

export interface RecoverySnapshot {
  recovery_version: number;
  project_path: string;
  project_title: string;
  saved_at_ms: number;
  base_hash: string;
  editor_instance_id: string;
  pid: number | null;
  snapshot: RecoverySlices;
}

export interface RecoveryWriteResult {
  saved_at_ms: number;
  base_hash: string;
  editor_instance_id: string;
}

export interface RecoveryReadResult {
  recovery: RecoverySnapshot;
  disk_changed: boolean;
  other_instance_alive: boolean;
  /** Written by this very editor, before its page restarted. */
  own?: boolean;
  other_instance_id?: string | null;
  other_pid?: number | null;
  /** A copy the artist set aside to open the saved version; its number. */
  aside?: number | null;
  /** When the newest of the older copies set aside was written. */
  earlier_ms?: number | null;
}

export interface StyleImportResult {
  preset: StylePreset;
  issues: Issue[];
}

/** A style kept in "My styles" between sessions, or why its file can't be used. */
export interface StoredStyle {
  file: string;
  preset?: StylePreset;
  issues?: Issue[];
  error?: { code: string; message: string };
}

export interface EditorInfo {
  version: string;
  data_dir: string;
  templates_dir: string;
  mock: boolean;
  can_build_templates?: boolean;
  /** The system's language from the environment (`ru_RU.UTF-8`), when known. */
  os_locale?: string | null;
}

export interface RecentProject {
  path: string;
  title: string;
  last_opened: number;
}

export interface TargetInfo {
  target: "linux" | "windows" | "web" | "macos";
  available: boolean;
  reason?: string;
  problem?: AppError;
}

export interface FontStatus {
  source: "full" | "placeholder" | "missing";
  path?: string;
}

export interface ExportRequest {
  run_id: string;
  target: TargetInfo["target"];
  out_dir: string;
}

export interface ExportReport {
  target: TargetInfo["target"];
  output: string;
  game_name: string;
  bundle_size: number;
  /** Bytes of the written archive (or folder); older hosts omit it. */
  output_size?: number;
  warnings: Issue[];
  credits?: string;
}

export interface NewProjectRequest {
  parent_dir: string;
  title: string;
  base_width: number;
  base_height: number;
  /** The editor's language: a "ru" project starts with Russian game words (QA D1). */
  lang?: string;
}

export interface AudioSupport {
  available: boolean;
  reason?: string | null;
}

export type TutorialStepId =
  | "change_line"
  | "add_choice"
  | "swap_background"
  | "change_box_colour"
  | "move_quick_bar"
  | "apply_style"
  | "press_play"
  | "export_web";

export interface TutorialQuickBarPlacement {
  positioning: unknown;
  position: string | null;
  align: string | null;
  margin: number | null;
}

export interface TutorialBaseline {
  change_line: { text: string };
  add_choice: { options: number };
  swap_background: { asset: string };
  change_box_colour: { color: string };
  move_quick_bar: TutorialQuickBarPlacement;
}

export interface TutorialStyleFloor {
  box_color?: string | null;
  quick_bar?: TutorialQuickBarPlacement | null;
}

export interface TutorialInfo {
  available: boolean;
  reason?: string | null;
  source_hash: string;
  working_project: string | null;
  baseline: TutorialBaseline | null;
  completed: TutorialStepId[];
  locale_variant: "en" | "ru";
  style_floor: TutorialStyleFloor;
}

export interface EditorApi {
  info(): Promise<EditorInfo>;
  audioPreviewSupport(): Promise<AudioSupport>;
  recentProjects(): Promise<RecentProject[]>;
  recentRemove(path: string): Promise<void>;
  projectCreate(req: NewProjectRequest): Promise<ProjectSnapshot>;
  projectOpen(path: string): Promise<ProjectSnapshot>;
  /** `credits` is sent only when it changed since the last save. */
  projectSave(req: { project: Project; theme: Theme | null; screens: Screens | null; credits?: CreditsText | null }): Promise<SaveResult>;
  projectReveal(): Promise<void>;
  recoveryRead(): Promise<RecoveryReadResult | null>;
  recoveryWrite(req: RecoverySlices): Promise<RecoveryWriteResult>;
  /** Of the open project, or of the one in `path` that was just left. */
  recoveryClear(path?: string): Promise<void>;
  /** Keep the copy under a name of its own: new copies and saving go past it. */
  recoverySetAside(): Promise<void>;
  /** Remove a copy that was set aside. */
  recoveryDropAside(aside: number): Promise<void>;
  /** The project is left for the start screen: nothing is open any more. */
  projectClose(): Promise<void>;
  /** Close the window of "Play from here". */
  previewClose(): Promise<void>;
  /** Asked once as the page starts: is it here again after a crash, and with
   * which project? */
  windowRestarted(): Promise<{ project_path: string | null } | null>;
  /** The artist closes the editor's window: `mayClose` decides, and the editor
   * ends after a true. Returns the unsubscribe function; without a subscriber
   * the window closes at once. */
  onWindowClose?(mayClose: () => Promise<boolean>): () => void;
  /** The "Play from here" window is the one in use (has the focus), or no
   * longer; desktop only. Returns the unsubscribe function. */
  onGameInUse?(handler: (inUse: boolean) => void): () => void;
  /** End the editor without asking. */
  editorClose?(): Promise<void>;
  /** Bring the editor's window up, desktop only: a question waits in it. */
  windowShow?(): Promise<void>;
  assetsList(): Promise<AssetEntry[]>;
  /** Files dragged in from outside, desktop only: the web view keeps them from
   * the page. Positions are client pixels. Returns the unsubscribe function. */
  onFileDrag?(handler: (event: FileDrag) => void): () => void;
  assetsImport(req: { kind: string; sources: AssetSource[] }): Promise<ImportReport>;
  /** The bytes of a font of the project (on desktop the page can fetch no asset). */
  fontFile(asset: string): Promise<ArrayBuffer>;
  /** Whether a picked file can be the game's font, and the licence next to it
   * (a path on disk; null in a browser, which cannot look there). */
  fontCheck(font: AssetSource): Promise<{ name: string; licence: string | null }>;
  /** Copies a font and its licence into the project: both or neither. */
  fontAdd(req: { font: AssetSource; licence: AssetSource }): Promise<{ font: string; licence: string }>;
  animationImport(req: AnimationImportRequest): Promise<AnimationImportResult>;
  animationInfo(asset: string): Promise<AnimationInfo>;
  animationFrame(asset: string, frame?: number | null): Promise<string | null>;
  assetsDelete(req: { asset: string; force: boolean }): Promise<DeleteReport>;
  assetsRename(req: { asset: string; new_name: string }): Promise<RenameReport>;
  assetPreview(path: string): Promise<string | null>;
  /** `credits` is the live credits text: it decides `missing_credits` before a save. */
  validateProject(req: { project: Project; theme: Theme | null; screens: Screens | null; credits?: CreditsText | null }): Promise<ValidationReport>;
  /** Where a new project goes unless the author picks another folder (QA M6). */
  defaultProjectsDir(): Promise<string>;
  pickFolder(title: string): Promise<string | null>;
  pickImportFiles(kind: string): Promise<string[]>;
  pickSaveFolder(title: string): Promise<string | null>;
  exportTargets(): Promise<TargetInfo[]>;
  buildTemplates(targets: string[], onProgress?: (message: string) => void): Promise<void>;
  fontStatus(): Promise<FontStatus>;
  exportProject(
    req: ExportRequest,
    onProgress?: (message: string) => void,
  ): Promise<ExportReport>;
  revealExport(): Promise<void>;
  previewStart(req: { start_scene: string; start_step?: string; lead_in?: string[]; project_json?: string; theme_json?: string | null; screens_json?: string | null }): Promise<PreviewInfo>;
  previewStill(req: { scene: string; step_id?: string; play?: boolean; project_json?: string; theme_json?: string | null; screens_json?: string | null; generation?: string }): Promise<PreviewInfo>;
  previewStillCleanup(req: { keep: string[] }): Promise<void>;
  /** Save a full StylePreset document (metadata plus `theme` patch) as canonical `.vnstyle.json`; resolves the chosen file name or `"cancelled"`. */
  styleSave(styleJson: string): Promise<string>;
  styleImport(): Promise<StyleImportResult | null>;
  /** "My styles", kept by the editor (not the project) between sessions. */
  myStylesList(): Promise<StoredStyle[]>;
  /** Stores a style document; resolves its file name. A style with the same id is replaced. */
  myStylesSave(styleJson: string): Promise<string>;
  myStylesDelete(file: string): Promise<void>;
  bundledStylePresets(): Promise<StylePreset[]>;
  tutorialInfo(locale?: string): Promise<TutorialInfo>;
  tutorialStart(locale?: string): Promise<ProjectSnapshot>;
  tutorialReset(locale?: string): Promise<ProjectSnapshot>;
  tutorialSetProgress(completed: TutorialStepId[], styleFloor: TutorialStyleFloor): Promise<void>;
  exampleOpen(): Promise<OpenedExample>;
}
