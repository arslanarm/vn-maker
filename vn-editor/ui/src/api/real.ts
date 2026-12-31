import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type {
  AnimationImportRequest,
  AnimationImportResult,
  AnimationInfo,
  AssetEntry,
  DeleteReport,
  EditorApi,
  ImportReport,
  PreviewInfo,
  ProjectSnapshot,
  RenameReport,
  StyleImportResult,
} from "./types";
import { getLocale, t } from "../i18n";
import { localizeStyleError } from "./style";
import { localizeTutorialError } from "./tutorial";
import { assetFingerprints, assetsChanged } from "./asset-fingerprint";

const args = (value: object) => value as Record<string, unknown>;

/** Titles and filters of the system's file window: the host has no texts of its own. */
const IMPORT_WORDS = {
  image: ["dialog.importImages", "dialog.images"],
  audio: ["dialog.importAudio", "dialog.audio"],
  font: ["dialog.importFonts", "dialog.fonts"],
  files: ["assets.importTitle", "dialog.files"],
  licence: ["addFont.licence", "dialog.texts"],
  one_font: ["addFont.font", "dialog.fonts"],
  one_licence: ["addFont.licence", "dialog.texts"],
} as const;

let assetGeneration = 1;
let assetState = new Map<string, string>();

function bumpAssets() {
  assetGeneration += 1;
}

function rememberAssets(assets: AssetEntry[]) {
  assetState = assetFingerprints(assets);
}

function observeAssets(assets: AssetEntry[]) {
  const next = assetFingerprints(assets);
  if (assetsChanged(assetState, next)) {
    bumpAssets();
    assetState = next;
    window.dispatchEvent(new Event("vn-assets-changed"));
  } else {
    assetState = next;
  }
}

export const tauriApi: EditorApi = {
  info: () => invoke("editor_info"),
  audioPreviewSupport: () => invoke("audio_preview_support"),
  recentProjects: () => invoke("recent_projects"),
  recentRemove: (path) => invoke("recent_remove", { path }),
  async projectCreate(req) {
    const result = await invoke<ProjectSnapshot>("project_create", args(req));
    bumpAssets();
    rememberAssets(result.assets);
    return result;
  },
  async projectOpen(path) {
    const result = await invoke<ProjectSnapshot>("project_open", { path });
    bumpAssets();
    rememberAssets(result.assets);
    return result;
  },
  projectSave: (req) => invoke("project_save", args(req)),
  projectReveal: () => invoke("project_reveal"),
  recoveryRead: () => invoke("recovery_read"),
  recoveryWrite: (req) => invoke("recovery_write", args(req)),
  recoveryClear: (path) => invoke("recovery_clear", { path: path ?? null }),
  recoverySetAside: () => invoke("recovery_set_aside"),
  recoveryDropAside: (aside) => invoke("recovery_drop_aside", { aside }),
  projectClose: () => invoke("project_close"),
  previewClose: () => invoke("preview_close"),
  windowRestarted: () => invoke("window_restarted"),
  onWindowClose(mayClose) {
    let stopped = false;
    let watching = false;
    const stop = listen<number>("window://close-requested", ({ payload }) => {
      // At once: the editor closes without a page that does not answer.
      void invoke("window_close_heard", { request: payload });
      // An error must not keep the window open; the recovery copy stays.
      void mayClose().catch(() => true).then((close) => (close ? invoke("editor_close") : undefined));
    });
    void stop.then((unlisten) => {
      if (stopped) return unlisten();
      watching = true;
      return invoke("window_close_watch", { on: true });
    });
    return () => {
      stopped = true;
      if (!watching) return;
      void invoke("window_close_watch", { on: false });
      void stop.then((unlisten) => unlisten());
    };
  },
  onGameInUse(handler) {
    const stop = listen<boolean>("preview://in-use", ({ payload }) => handler(payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  editorClose: () => invoke("editor_close"),
  windowShow: () => invoke("window_show"),
  async assetsList() {
    const assets = await invoke<AssetEntry[]>("assets_list");
    observeAssets(assets);
    return assets;
  },
  onFileDrag(handler) {
    const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "leave") return handler({ type: "leave" });
      const x = payload.position.x / window.devicePixelRatio;
      const y = payload.position.y / window.devicePixelRatio;
      if (payload.type === "drop") return handler({ type: "drop", x, y, paths: payload.paths });
      handler(payload.type === "enter" ? { type: "over", x, y, paths: payload.paths } : { type: "over", x, y });
    });
    return () => void stop.then((unlisten) => unlisten());
  },
  async assetsImport(req) {
    const result = await invoke<ImportReport>("assets_import", args(req));
    bumpAssets();
    return result;
  },
  fontFile: (asset) => invoke<ArrayBuffer>("font_file", { asset }),
  fontCheck: (font) => invoke("font_check", { font }),
  async fontAdd(req) {
    const result = await invoke<{ font: string; licence: string }>("font_add", args(req));
    bumpAssets();
    return result;
  },
  async animationImport(req: AnimationImportRequest) {
    const result = await invoke<AnimationImportResult>("animation_import", { request: req });
    bumpAssets();
    return result;
  },
  animationInfo: (asset) => invoke<AnimationInfo>("animation_info", { asset }),
  async animationFrame(asset, frame) {
    const bytes = await invoke<number[]>("animation_frame", { asset, frame: frame ?? null });
    return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
  },
  async assetsDelete(req) {
    const result = await invoke<DeleteReport>("assets_delete", args(req));
    bumpAssets();
    return result;
  },
  async assetsRename(req) {
    const result = await invoke<RenameReport>("assets_rename", args(req));
    bumpAssets();
    return result;
  },
  async assetPreview(path) {
    const base = navigator.userAgent.includes("Windows")
      ? "http://vnasset.localhost/"
      : "vnasset://localhost/";
    const encoded = path
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return `${base}${encoded}?thumb=256&v=${assetGeneration}`;
  },
  validateProject: (req) => invoke("validate_project", args(req)),
  defaultProjectsDir: () => invoke("default_projects_dir"),
  pickFolder: (title) => invoke("dialog_pick_folder", { title }),
  pickImportFiles: (kind) => {
    const [title, filter] = IMPORT_WORDS[kind as keyof typeof IMPORT_WORDS] ?? IMPORT_WORDS.image;
    return invoke("dialog_pick_import_files", { kind, title: t(title), filter: t(filter) });
  },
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
  previewStart: (req) => invoke("preview_start", {
    ...args(req),
    words: {
      lang: getLocale(),
      title: t("preview.window"),
      ended: t("mock.end"),
      stuck: t("preview.stuckHere"),
      failed: t("mock.failed", { message: "{message}" }),
    },
  }),
  async previewStill(req) {
    const info = await invoke<PreviewInfo>("preview_still", args(req));
    return { ...info, url: `${info.url}&lang=${getLocale()}` };
  },
  previewStillCleanup: (req) => invoke("preview_still_cleanup", args(req)),
  async styleSave(styleJson) {
    try {
      return await invoke<string>("style_save", { style_json: styleJson, title: t("dialog.saveStyle"), filter: t("dialog.styleFile") });
    } catch (error) {
      throw localizeStyleError(error);
    }
  },
  async styleImport() {
    try {
      return await invoke<StyleImportResult | null>("style_import", { title: t("dialog.importStyle"), filter: t("dialog.styleFile") });
    } catch (error) {
      throw localizeStyleError(error);
    }
  },
  myStylesList: () => invoke("my_styles_list"),
  async myStylesSave(styleJson) {
    try {
      return await invoke<string>("my_styles_save", { style_json: styleJson });
    } catch (error) {
      throw localizeStyleError(error);
    }
  },
  async myStylesDelete(file) {
    try {
      await invoke("my_styles_delete", { file });
    } catch (error) {
      throw localizeStyleError(error);
    }
  },
  bundledStylePresets: () => invoke("bundled_style_presets"),
  tutorialInfo: (locale?: string) => invoke("tutorial_info", { locale: locale ?? null }),
  async tutorialStart(locale?: string) {
    try {
      return await invoke("tutorial_start", { locale: locale ?? null });
    } catch (error) {
      throw localizeTutorialError(error);
    }
  },
  async tutorialReset(locale?: string) {
    try {
      return await invoke("tutorial_reset", { locale: locale ?? null });
    } catch (error) {
      throw localizeTutorialError(error);
    }
  },
  async tutorialSetProgress(completed, style_floor) {
    try {
      await invoke("tutorial_set_progress", { completed, style_floor });
    } catch (error) {
      throw localizeTutorialError(error);
    }
  },
  async exampleOpen() {
    try {
      return await invoke("example_open");
    } catch (error) {
      throw localizeTutorialError(error);
    }
  },
};
