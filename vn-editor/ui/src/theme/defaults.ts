// Default theme values mirroring vn-core's Theme::default()/spec/theme §2.
// The UI edits a merged copy; the host still serialises canonically (defaults
// are omitted from theme.json).
export type Theme = Record<string, any>;

import defaultTheme from "./default-theme.json";

export const DEFAULT_THEME: Theme = defaultTheme;

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function deepMerge(base: any, override: any): any {
  if (override === undefined) return clone(base);
  if (override === null) return null;
  if (Array.isArray(base) || Array.isArray(override)) return clone(override);
  if (typeof base === "object" && base !== null && typeof override === "object") {
    const out: Record<string, unknown> = { ...clone(base) };
    for (const key of Object.keys(override)) {
      out[key] = deepMerge((base as Record<string, unknown>)[key], override[key]);
    }
    return out;
  }
  return clone(override);
}

export function getPath(value: any, path: string): any {
  return path.split(".").reduce((current, key) => current?.[key], value);
}

export function setPath(value: any, path: string, next: any): any {
  const keys = path.split(".");
  const root = clone(value);
  let current = root;
  keys.slice(0, -1).forEach((key) => {
    if (typeof current[key] !== "object" || current[key] === null) current[key] = {};
    current = current[key];
  });
  current[keys[keys.length - 1]] = next;
  return root;
}

export function defaultAt(path: string): any {
  return clone(getPath(DEFAULT_THEME, path));
}

export function themeForEditing(theme: Theme | null): Theme {
  return theme ? deepMerge(DEFAULT_THEME, theme) : clone(DEFAULT_THEME);
}

export function isDefault(path: string, value: any): boolean {
  return structuredClone(value) === structuredClone(defaultAt(path));
}
