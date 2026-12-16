import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale, t } from "../i18n";
import { themeForEditing } from "./defaults";
import { flattenTheme, groupForPath } from "./groups";
import { themePathLabel, themeWord } from "./labels";

// Labels that are intentionally identical in English and Russian (symbols,
// short axis names, unavoidable technical terms).
const ALLOWED_SAME = new Set(["x", "y"]);

afterEach(() => setCurrentLocale("en"));

function untranslatedPaths(theme: unknown): { paths: string[]; untranslated: string[] } {
  const paths = flattenTheme(theme).filter((path) => groupForPath(path) !== null);
  const untranslated: string[] = [];
  for (const path of paths) {
    const key = path.split(".").pop() ?? path;
    if (ALLOWED_SAME.has(key)) continue;
    setCurrentLocale("en");
    const english = themePathLabel(path);
    setCurrentLocale("ru");
    const russian = themePathLabel(path);
    if (russian === english) untranslated.push(`${path} (${english})`);
  }
  return { paths, untranslated };
}

/** A theme with every optional block populated, so their field labels are
 * checked even though the default theme leaves the blocks absent. */
function optionalBlocksTheme(): any {
  const theme = themeForEditing(null);
  theme.menus = theme.menus ?? {};
  const button = structuredClone(theme.menus.button);
  theme.menus.chrome = {
    ...(theme.menus.chrome ?? {}),
    watermark: {
      image: "assets/images/watermark.png",
      position: { x: 0.5, y: 0.5 },
      width: 420,
      opacity: 0.07,
    },
    side_tab: { label_key: "menu.tab", side: "right", width: 34, style: structuredClone(button) },
    close_button: {
      icon: "assets/images/close.png",
      position: { x: 0.96, y: 0.06 },
      label_key: "menu.close",
      style: structuredClone(button),
    },
    decorations: [
      {
        image: "assets/images/ornament.png",
        color: "#e0a060",
        anchor: "top_left",
        position: { x: 0, y: 0 },
        width: 260,
        height: 720,
        opacity: 1,
        layer: "back",
        slice: { left: 24, right: 24, top: 24, bottom: 24, scale: 1 },
      },
    ],
  };
  const arrow = {
    image: "assets/images/arrow.png",
    position: { x: 0.5, y: 0.5 },
    size: 48,
    hover_image: "assets/images/arrow_hover.png",
    hover_style: { fill: "#ffffff", outline: "#ffffff", glow: "#ffffff", image: null, opacity: 0.4 },
    opacity: 1,
    visible: "auto",
  };
  theme.dialogue.adv.continue_indicator.image = "assets/images/continue.png";
  theme.hotspots = {
    ...(theme.hotspots ?? {}),
    hover_image: "assets/images/hotspot_hover.png",
    visited: {
      ...(theme.hotspots?.visited ?? {}),
      tint: "#ffffff",
      mark: "assets/images/visited.png",
    },
    hint_button: {
      ...(theme.hotspots?.hint_button ?? {}),
      image: "assets/images/hint.png",
      hover_image: "assets/images/hint_hover.png",
      hover: structuredClone(button),
      disabled: structuredClone(button),
    },
    progress: {
      ...(theme.hotspots?.progress ?? {}),
      background: "#141a28",
    },
    nav_arrows: {
      left: structuredClone(arrow),
      right: structuredClone(arrow),
      up: structuredClone(arrow),
      down: structuredClone(arrow),
    },
  };
  return theme;
}

describe("Design theme field labels", () => {
  it("translates every theme path shown in Design into Russian", () => {
    const { paths, untranslated } = untranslatedPaths(themeForEditing(null));
    expect(paths.length).toBeGreaterThan(100);
    expect(untranslated).toEqual([]);
  });

  it("translates optional blocks: chrome, decorations, hint states and nav arrows", () => {
    const theme = optionalBlocksTheme();
    const { paths, untranslated } = untranslatedPaths(theme);
    expect(untranslated).toEqual([]);
    for (const prefix of [
      "menus.chrome.watermark",
      "menus.chrome.side_tab",
      "menus.chrome.close_button",
      "menus.chrome.decorations",
      "hotspots.hint_button.hover",
      "hotspots.hint_button.disabled",
      "hotspots.nav_arrows.left",
      "hotspots.nav_arrows.right",
      "hotspots.nav_arrows.up",
      "hotspots.nav_arrows.down",
      "hotspots.visited.mark",
      "hotspots.visited.tint",
      "hotspots.hover_image",
      "hotspots.hint_button.image",
      "hotspots.hint_button.hover_image",
      "hotspots.progress.background",
      "dialogue.adv.continue_indicator.image",
    ]) {
      expect(paths.some((path) => path.startsWith(prefix)), `missing paths for ${prefix}`).toBe(true);
    }
  });

  it("uses plain artist wording for the optional hotspot and ADV art fields", () => {
    for (const key of [
      "design.advContinueImage",
      "design.hotspotHoverImage",
      "design.hotspotVisitedMark",
      "design.hotspotVisitedTint",
      "design.hintButtonImage",
      "design.hintButtonHoverImage",
      "design.hotspotProgressBackground",
      "design.hotspotOutlineFill",
      "design.hotspotHighlightImage",
      "design.hotspotFocusGlow",
      "design.achievementCardImage",
      "design.achievementThumbFrame",
      "theme.section.divider",
      "theme.section.adv",
    ] as const) {
      setCurrentLocale("en");
      const english = t(key);
      setCurrentLocale("ru");
      const russian = t(key);
      expect(english.length, key).toBeGreaterThan(0);
      expect(russian.length, key).toBeGreaterThan(0);
      expect(russian, key).not.toBe(english);
      expect(russian, key).toMatch(/[А-Яа-яЁё]/);
    }
    setCurrentLocale("en");
    expect(t("design.hintButtonImage")).toBe("Hint button image");
    expect(t("design.hotspotVisitedMark")).toBe("Visited hotspot mark");
    expect(t("theme.section.adv")).toBe("ADV mode");
    setCurrentLocale("ru");
    expect(t("theme.section.adv")).toBe("Режим ADV");
  });

  it("uses the agreed Russian wording for optional blocks and Extras", () => {
    setCurrentLocale("ru");
    expect(themePathLabel("extras")).toBe("Дополнительно");
    expect(themeWord("extras")).toBe("Дополнительно");
    expect(themePathLabel("manual_pages")).toBe("Количество ручных страниц");
  });
});
