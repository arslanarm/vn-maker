import { invoke } from "@tauri-apps/api/core";
import type { EditorApi } from "./types";

const args = (value: object) => value as Record<string, unknown>;

export const tauriApi: EditorApi = {
  info: () => invoke("editor_info"),
  recentProjects: () => invoke("recent_projects"),
  recentRemove: (path) => invoke("recent_remove", { path }),
  projectCreate: (req) => invoke("project_create", args(req)),
  projectOpen: (path) => invoke("project_open", { path }),
  projectSave: (req) => invoke("project_save", args(req)),
  projectReveal: () => invoke("project_reveal"),
  assetsList: () => invoke("assets_list"),
  validateProject: (req) => invoke("validate_project", args(req)),
  pickFolder: (title) => invoke("dialog_pick_folder", { title }),
  pickImportFiles: (kind) => invoke("dialog_pick_import_files", { kind }),
  pickSaveFolder: (title) => invoke("dialog_pick_save_folder", { title }),
};
