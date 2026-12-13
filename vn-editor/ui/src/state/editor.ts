import { create } from "zustand";
import type { Issue } from "../gen/Issue";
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
  save(): Promise<boolean>;
  saveIfDirty(): Promise<boolean>;
  selectScene(id: string): void;
  setTab(tab: Tab): void;
  addIssues(issues: Issue[]): void;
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
      if (!snapshot) return false;
      set({ saving: true, error: null, notice: null });
      try {
        await api.projectSave({
          project: snapshot.project,
          theme: snapshot.theme,
        });
        set({ saving: false, dirty: false, notice: "Saved" });
        return true;
      } catch (error) {
        set({ saving: false, error: String(error) });
        return false;
      }
    },
    async saveIfDirty() {
      const { dirty } = get();
      return dirty ? get().save() : true;
    },
    selectScene(id) {
      set({ sceneId: id });
    },
    setTab(tab) {
      set({ tab });
    },
    addIssues(issues) {
      const { snapshot } = get();
      if (!snapshot || issues.length === 0) return;
      const key = (issue: Issue) =>
        [
          issue.severity,
          issue.kind,
          issue.scene ?? "",
          issue.step ?? "",
          issue.field,
          issue.message,
        ].join("|");
      const seen = new Set(snapshot.issues.map(key));
      const added = issues.filter((issue) => {
        const id = key(issue);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (added.length > 0) {
        set({ snapshot: { ...snapshot, issues: [...snapshot.issues, ...added] } });
      }
    },
    clearNotices() {
      set({ error: null, notice: null });
    },
  }));
}
