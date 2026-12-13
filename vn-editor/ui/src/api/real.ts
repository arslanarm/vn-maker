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
    const bytes = await invoke<number[]>("asset_preview", { asset: path });
    const ext = path.split(".").pop()?.toLowerCase();
    const type =
      ext === "png"
        ? "image/png"
        : ext === "jpg" || ext === "jpeg"
          ? "image/jpeg"
          : ext === "webp"
            ? "image/webp"
            : "application/octet-stream";
    return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
  },
  validateProject: (req) => invoke("validate_project", args(req)),
  pickFolder: (title) => invoke("dialog_pick_folder", { title }),
  pickImportFiles: (kind) => invoke("dialog_pick_import_files", { kind }),
  pickSaveFolder: (title) => invoke("dialog_pick_save_folder", { title }),
  exportTargets: () => invoke("export_targets"),
  async buildTemplates(targets, onProgress) {
    const unlisten = await listen<{ message: string }>("edit://templates-progress", (event) => {
      onProgress?.(event.payload.message);
    });
    try {
      await invoke("build_templates", { targets });
    } finally {
      unlisten();
    }
  },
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
