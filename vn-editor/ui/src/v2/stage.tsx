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

let themeScreen: any = "title";
const screenListeners = new Set<() => void>();
export function setThemeScreen(next: any) { if (themeScreen === next) return; themeScreen = next; screenListeners.forEach((l) => l()); }
export function useThemeScreen<T = any>(): [T, (next: T) => void] {
  const value = useSyncExternalStore((cb) => { screenListeners.add(cb); return () => screenListeners.delete(cb); }, () => themeScreen, () => themeScreen);
  return [value as T, setThemeScreen as (next: T) => void];
}
