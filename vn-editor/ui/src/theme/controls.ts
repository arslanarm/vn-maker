import type { Theme } from "../api/types";
import { getPath } from "./defaults";

export type CompositeKind = "position" | "padding" | "colorOpacity" | "imageSlice";

export interface Composite {
  kind: CompositeKind;
  root: string;
  paths: string[];
}

export function compositeFor(path: string, theme: Theme): Composite | null {
  const position = path.match(/^(.*\.(?:button_position|position|offset))\.(?:x|y)$/);
  if (position) {
    return {
      kind: "position",
      root: position[1],
      paths: [`${position[1]}.x`, `${position[1]}.y`],
    };
  }
  const padding = path.match(/^(dialogue\.box\.padding)\.(left|top|right|bottom)$/);
  if (padding) {
    const root = padding[1];
    return {
      kind: "padding",
      root,
      paths: ["left", "top", "right", "bottom"].map((side) => `${root}.${side}`),
    };
  }
  if (path === "menus.background_opacity" || path.endsWith(".opacity")) {
    const root = path === "menus.background_opacity"
      ? "menus.background"
      : path.slice(0, -".opacity".length);
    const color = root === "menus.background"
      ? "menus.background_color"
      : `${root}.color`;
    if (getPath(theme, color) !== undefined) {
      return { kind: "colorOpacity", root, paths: [color, path] };
    }
  }
  if (path === "menus.background_color") {
    return {
      kind: "colorOpacity",
      root: "menus.background",
      paths: ["menus.background_color", "menus.background_opacity"],
    };
  }
  if (path.endsWith(".color")) {
    const root = path.slice(0, -".color".length);
    const opacity = `${root}.opacity`;
    if (getPath(theme, opacity) !== undefined) {
      return { kind: "colorOpacity", root, paths: [path, opacity] };
    }
  }
  if (path.endsWith(".image")) {
    const root = path.slice(0, -".image".length);
    const slice = `${root}.slice`;
    if (getPath(theme, slice) && typeof getPath(theme, slice) === "object") {
      return {
        kind: "imageSlice",
        root,
        paths: [
          path,
          ...["left", "right", "top", "bottom"].map((side) => `${slice}.${side}`),
        ],
      };
    }
  }
  return null;
}


export function sliderRange(path: string, value: number): [number, number, number] | null {
  const key = path.split(".").pop() ?? "";
  if (path === "choices.width") return [0, 1, 0.01];
  if (["opacity", "volume", "background_opacity", "scale"].includes(key)) return [0, 1, 0.01];
  if (key === "size" || key === "font_size") return [8, 96, 1];
  if (key.endsWith("_ms") || key.includes("duration")) return [0, 2000, 10];
  if ((key === "x" || key === "y") && (path.includes("position") || path.includes("offset"))) {
    return [0, 1, 0.01];
  }
  return null;
}

export function paddingLocked(values: unknown[]): boolean {
  return values.length > 0 && values.every((value) => value === values[0]);
}
