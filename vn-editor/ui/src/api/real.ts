import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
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
  assetsImport: (req) => invoke("assets_import", args(req)),
  assetsDelete: (req) => invoke("assets_delete", args(req)),
  assetsRename: (req) => invoke("assets_rename", args(req)),
  async assetPreview(path) {
    const base = navigator.userAgent.includes("Windows")
      ? "http://vnasset.localhost/"
      : "vnasset://localhost/";
    const encoded = path
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return `${base}${encoded}?thumb=256&v=${Date.now()}`;
  },
  validateProject: (req) => invoke("validate_project", args(req)),
  pickFolder: (title) => invoke("dialog_pick_folder", { title }),
  pickImportFiles: (kind) => invoke("dialog_pick_import_files", { kind }),
  pickSaveFolder: (title) => invoke("dialog_pick_save_folder", { title }),
  exportTargets: () => invoke("export_targets"),
  fontStatus: () => invoke("font_status"),
  async exportProject(req, onProgress) {
    const unlisten = await listen<{ run_id: string; message: string }>(
      "export://progress",
      (event) => {
        if (event.payload.run_id === req.run_id) onProgress?.(event.payload.message);
      },
    );
    try {
      return await invoke("export_project", args(req));
    } finally {
      unlisten();
    }
  },
  revealExport: () => invoke("export_reveal"),
  previewStart: (req) => invoke("preview_start", args(req)),
};
