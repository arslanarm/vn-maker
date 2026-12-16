import { DEFAULT_THEME, clone, getPath, themeForEditing, type Theme } from "./defaults";
import type { Screens } from "../gen/Screens";

export type PathSegment = string | number;

export function parsePath(path: string): PathSegment[] {
  return path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter((part) => part.length > 0)
    .map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

export function getValueAtPath(value: unknown, path: string): unknown {
  let current: unknown = value;
  for (const segment of parsePath(path)) {
    if (current === null || current === undefined || typeof current !== "object") return undefined;
    current = (current as Record<string | number, unknown>)[segment];
  }
  return current;
}

export function setValueAtPath<T>(value: T, path: string, next: unknown): T {
  const segments = parsePath(path);
  if (segments.length === 0) return next as T;
  const root: any = value === null || value === undefined || typeof value !== "object"
    ? (typeof segments[0] === "number" ? [] : {})
    : clone(value);
  let current: any = root;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];
    const following = segments[index + 1];
    const existing = current[segment];
    if (existing === null || existing === undefined || typeof existing !== "object") {
      current[segment] = typeof following === "number" ? [] : {};
    }
    current = current[segment];
  }
  current[segments[segments.length - 1]] = clone(next);
  return root as T;
}

export function deleteValueAtPath<T>(value: T, path: string): T {
  const segments = parsePath(path);
  if (segments.length === 0 || value === null || value === undefined || typeof value !== "object") return value;
  const root: any = clone(value);
  let current: any = root;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];
    if (current === null || current === undefined || typeof current !== "object") return root as T;
    current = current[segment];
  }
  if (current === null || current === undefined || typeof current !== "object") return root as T;
  const last = segments[segments.length - 1];
  if (Array.isArray(current) && typeof last === "number") current.splice(last, 1);
  else delete current[last];
  return root as T;
}

export function defaultThemeValue(path: string): unknown {
  return clone(getPath(DEFAULT_THEME, path));
}

export function editThemePath(theme: Theme, path: string, value: unknown): Theme {
  return setValueAtPath(theme, path, value);
}

export function removeThemePaths(theme: Theme, paths: string[]): Theme {
  let next = theme;
  for (const path of paths) next = deleteValueAtPath(next, path);
  return next;
}

export function resetThemePath(theme: Theme, path: string): Theme {
  return setValueAtPath(theme, path, defaultThemeValue(path));
}

export function editScreensPath(screens: Screens, path: string, value: unknown): Screens {
  return setValueAtPath(screens, path, value);
}

export function themeWithDefaults(theme: Theme | null): Theme {
  return themeForEditing(theme);
}
