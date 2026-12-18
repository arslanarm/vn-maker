import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const StageContext = createContext<HTMLElement | null>(null);

export function StagePortal({ children }: { children: ReactNode }) {
  const target = useContext(StageContext);
  if (!target) return <>{children}</>;
  return <>{createPortal(children, target)}</>;
}

let stepIndex = 0;
const listeners = new Set<() => void>();
export function getSceneStepIndex() { return stepIndex; }
export function setSceneStepIndex(next: number) {
  if (stepIndex === next) return;
  stepIndex = next;
  listeners.forEach((l) => l());
}
export function useSceneStepIndex(): [number, (next: number) => void] {
  const value = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => stepIndex,
    () => stepIndex,
  );
  return [value, setSceneStepIndex];
}

/** The scene's own end choice is the selected moment (it has no step of
 * its own, so the step index alone can't say so). */
let exitSelected = false;
const exitListeners = new Set<() => void>();
export function getSceneExitSelected() { return exitSelected; }
export function setSceneExitSelected(next: boolean) {
  if (exitSelected === next) return;
  exitSelected = next;
  exitListeners.forEach((l) => l());
}
export function useSceneExitSelected(): [boolean, (next: boolean) => void] {
  const value = useSyncExternalStore(
    (cb) => { exitListeners.add(cb); return () => exitListeners.delete(cb); },
    () => exitSelected,
    () => exitSelected,
  );
  return [value, setSceneExitSelected];
}

/** What the panel shows when nothing on the stage is selected: the selected
 * step's settings ("step"), the scene's ending ("exit"), or the shelf (null). */
export type ScenePanel = "step" | "exit" | null;
let scenePanel: ScenePanel = null;
const panelListeners = new Set<() => void>();
export function getScenePanel() { return scenePanel; }
export function setScenePanel(next: ScenePanel) {
  if (scenePanel === next) return;
  scenePanel = next;
  panelListeners.forEach((l) => l());
}
export function useScenePanel(): [ScenePanel, (next: ScenePanel) => void] {
  const value = useSyncExternalStore(
    (cb) => { panelListeners.add(cb); return () => panelListeners.delete(cb); },
    () => scenePanel,
    () => scenePanel,
  );
  return [value, setScenePanel];
}

let themeScreen: any = "title";
const screenListeners = new Set<() => void>();
export function setThemeScreen(next: any) { if (themeScreen === next) return; themeScreen = next; screenListeners.forEach((l) => l()); }
export function useThemeScreen<T = any>(): [T, (next: T) => void] {
  const value = useSyncExternalStore((cb) => { screenListeners.add(cb); return () => screenListeners.delete(cb); }, () => themeScreen, () => themeScreen);
  return [value as T, setThemeScreen as (next: T) => void];
}


let themeGameState: any = "normal";
const gameStateListeners = new Set<() => void>();
export function setThemeGameState(next: any) { if (themeGameState === next) return; themeGameState = next; gameStateListeners.forEach((l) => l()); }
export function useThemeGameState<T = any>(): [T, (next: T) => void] {
  const value = useSyncExternalStore((cb) => { gameStateListeners.add(cb); return () => gameStateListeners.delete(cb); }, () => themeGameState, () => themeGameState);
  return [value as T, setThemeGameState as (next: T) => void];
}

let themeStylePreview: any = null;
const stylePreviewListeners = new Set<() => void>();
export function setThemeStylePreview(next: any) { if (themeStylePreview === next) return; themeStylePreview = next; stylePreviewListeners.forEach((l) => l()); }
export function useThemeStylePreview<T = any>(): [T, (next: T) => void] {
  const value = useSyncExternalStore((cb) => { stylePreviewListeners.add(cb); return () => stylePreviewListeners.delete(cb); }, () => themeStylePreview, () => themeStylePreview);
  return [value as T, setThemeStylePreview as (next: T) => void];
}
