import type { Issue } from "../gen/Issue";
import type { Project } from "../gen/Project";

/// Theme JSON is passed through untouched in W5-1; the generated TS type lands
/// with the Theme tab task.
export type Theme = Record<string, unknown>;

export interface AssetEntry {
  path: string;
  kind: "image" | "audio" | "font" | "licence" | "other";
  bytes: number;
}

export interface ProjectSnapshot {
  project: Project;
  theme: Theme | null;
  assets: AssetEntry[];
  issues: Issue[];
}

export interface SaveResult {
  written: string[];
  removed: string[];
}

export interface ValidationReport {
  issues: Issue[];
  theme_issues: Issue[];
  runtime_stuck: { scene: string; at: number } | null;
}

export interface EditorInfo {
  version: string;
  data_dir: string;
  templates_dir: string;
  mock: boolean;
}

export interface RecentProject {
  path: string;
  title: string;
  last_opened: number;
}

export interface NewProjectRequest {
  parent_dir: string;
  title: string;
  base_width: number;
  base_height: number;
}

export interface EditorApi {
  info(): Promise<EditorInfo>;
  recentProjects(): Promise<RecentProject[]>;
  recentRemove(path: string): Promise<void>;
  projectCreate(req: NewProjectRequest): Promise<ProjectSnapshot>;
  projectOpen(path: string): Promise<ProjectSnapshot>;
  projectSave(req: { project: Project; theme: Theme | null }): Promise<SaveResult>;
  projectReveal(): Promise<void>;
  assetsList(): Promise<AssetEntry[]>;
  validateProject(req: { project: Project; theme: Theme | null }): Promise<ValidationReport>;
  pickFolder(title: string): Promise<string | null>;
  pickImportFiles(kind: string): Promise<string[]>;
  pickSaveFolder(title: string): Promise<string | null>;
}
