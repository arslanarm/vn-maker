import { create } from "zustand";
import type { ProjectSnapshot, RecentProject } from "../api/types";
import type { EditorApi } from "../api/types";

export type Tab = "scenes" | "characters" | "assets" | "theme" | "problems" | "export";

export interface EditorState {
  api: EditorApi;
  snapshot: ProjectSnapshot | null;
  path: string | null;
  recent: RecentProject[];
  infoMock: boolean;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  notice: string | null;
  tab: Tab;
  sceneId: string | null;
  loadRecent(): Promise<void>;
  openDemo(): Promise<void>;
  openPath(path: string): Promise<void>;
  create(req: {
    parent_dir: string;
    title: string;
    base_width: number;
    base_height: number;
  }): Promise<void>;
  save(): Promise<void>;
  selectScene(id: string): void;
  setTab(tab: Tab): void;
  clearNotices(): void;
}

export function createEditorStore(api: EditorApi) {
  return create<EditorState>((set, get) => ({
    api,
    snapshot: null,
    path: null,
    recent: [],
    infoMock: true,
    dirty: false,
    saving: false,
    error: null,
    notice: null,
    tab: "scenes",
    sceneId: null,
    async loadRecent() {
      try {
        const [recent, info] = await Promise.all([
          api.recentProjects(),
          api.info(),
        ]);
        set({ recent, infoMock: info.mock });
      } catch (error) {
        set({ error: String(error) });
      }
    },
    async openDemo() {
      await get().openPath("demo");
    },
    async openPath(path) {
      set({ saving: true, error: null, notice: null });
      try {
        const snapshot = await api.projectOpen(path);
        set({
          snapshot,
          path,
          dirty: false,
          saving: false,
          sceneId: snapshot.project.meta.start_scene,
          tab: "scenes",
        });
        await get().loadRecent();
      } catch (error) {
        set({ saving: false, error: String(error) });
      }
    },
    async create(req) {
      set({ saving: true, error: null, notice: null });
      try {
        const snapshot = await api.projectCreate(req);
        set({
          snapshot,
          path: req.parent_dir,
          dirty: false,
          saving: false,
          sceneId: snapshot.project.meta.start_scene,
          tab: "scenes",
        });
        await get().loadRecent();
      } catch (error) {
        set({ saving: false, error: String(error) });
      }
    },
    async save() {
      const { snapshot, api } = get();
      if (!snapshot) return;
      set({ saving: true, error: null, notice: null });
      try {
        await api.projectSave({
          project: snapshot.project,
          theme: snapshot.theme,
        });
        set({ saving: false, dirty: false, notice: "Saved" });
      } catch (error) {
        set({ saving: false, error: String(error) });
      }
    },
    selectScene(id) {
      set({ sceneId: id });
    },
    setTab(tab) {
      set({ tab });
    },
    clearNotices() {
      set({ error: null, notice: null });
    },
  }));
}
