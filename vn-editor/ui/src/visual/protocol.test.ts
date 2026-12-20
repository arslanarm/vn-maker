import { describe, expect, it } from "vitest";
import {
  buildVisualQuery,
  clientToNormalized,
  cycleElement,
  elementForPath,
  elementForScreensPath,
  elementForThemePath,
  focusTargetForElement,
  hitElementAt,
  matchesVisualExpectation,
  movableParent,
  parentLabelSide,
  normalizedRectToCss,
  ownsPath,
  parseVisualResult,
  resolveHit,
  selectionExistsInRegistry,
  selectionValidForScreen,
  takesQuickBarOutOfBox,
} from "./protocol";
import type { VisualElementHit, VisualElementInfo, VisualLayout } from "./types";

function info(
  id: string,
  screen: string,
  themePaths: string[],
  screensPaths: string[] = [],
  popover: string[] = [],
): VisualElementInfo {
  return {
    id,
    screen,
    kind: id.split(".").slice(1).join("."),
    theme_paths: themePaths,
    screens_paths: screensPaths,
    popover,
    move_fields: [],
    resize_fields: [],
    geometry: "test",
  };
}

function hit(id: string, rect: [number, number, number, number], extra: Partial<VisualElementHit> = {}): VisualElementHit {
  return { id, rect: { x: rect[0], y: rect[1], w: rect[2], h: rect[3] }, ...extra };
}

const layout: VisualLayout = {
  viewport: { w: 1280, h: 720 },
  area: { x: 0.125, y: 0, w: 0.75, h: 1 },
  scaling: "fit",
  scale_x: 0.75,
  scale_y: 0.75,
  font_scale: 0.75,
  base_width: 1280,
  base_height: 720,
};

describe("visual protocol mapping", () => {
  it("maps pointer CSS coordinates to normalized player coordinates", () => {
    const frame = { left: 100, top: 50, width: 640, height: 320 };
    expect(clientToNormalized(420, 210, frame)).toEqual({ x: 0.5, y: 0.5 });
    expect(clientToNormalized(100, 50, frame)).toEqual({ x: 0, y: 0 });
    expect(clientToNormalized(740, 370, frame)).toEqual({ x: 1, y: 1 });
    expect(clientToNormalized(420, 210, { ...frame, width: 0 })).toBeNull();
    expect(clientToNormalized(Number.NaN, 210, frame)).toBeNull();
  });

  it("maps normalized rects and letterbox areas back to overlay CSS pixels", () => {
    const frame = { left: 10, top: 20, width: 1000, height: 500 };
    expect(normalizedRectToCss({ x: 0.25, y: 0.1, w: 0.5, h: 0.2 }, frame)).toEqual({
      left: 250,
      top: 50,
      width: 500,
      height: 100,
    });
    const area = normalizedRectToCss(layout.area, frame);
    expect(area).toEqual({ left: 125, top: 0, width: 750, height: 500 });
  });
});

describe("visual hit selection", () => {
  const elements: VisualElementHit[] = [
    hit("title.background", [0, 0, 1, 1]),
    hit("title.title", [0.2, 0.15, 0.6, 0.15]),
    hit("title.buttons", [0.3, 0.55, 0.4, 0.2]),
  ];

  it("returns the topmost hit and null outside", () => {
    expect(hitElementAt(elements, 0.5, 0.6)?.id).toBe("title.buttons");
    expect(hitElementAt(elements, 0.5, 0.2)?.id).toBe("title.title");
    expect(hitElementAt(elements, 0.1, 0.9)?.id).toBe("title.background");
    expect(hitElementAt(elements, Number.NaN, 0.5)).toBeNull();
    expect(hitElementAt([hit("x", [0.1, 0.1, 0.2, 0.2])], 0.9, 0.9)).toBeNull();
  });

  it("uses polygon shapes for hotspot hit-testing", () => {
    const polygon = hit("game.hotspots.shape.roof", [0.1, 0.1, 0.5, 0.5], {
      shape: "polygon",
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.6, y: 0.1 },
        { x: 0.1, y: 0.6 },
      ],
    });
    expect(hitElementAt([polygon], 0.15, 0.15)?.id).toBe("game.hotspots.shape.roof");
    expect(hitElementAt([polygon], 0.55, 0.55)).toBeNull();
  });

  it("resolves only known registry elements and drops unknown ids", () => {
    const registry = [info("title.buttons", "title", ["title.buttons"])];
    expect(resolveHit(hit("title.buttons", [0.3, 0.5, 0.4, 0.2]), registry)?.element.id).toBe("title.buttons");
    expect(resolveHit(hit("title.unknown", [0.3, 0.5, 0.4, 0.2]), registry)).toBeNull();
    expect(resolveHit(null, registry)).toBeNull();
    const withParent = [info("game.choices", "game", ["choices.button"])];
    const child = hit("game.choice.0", [0.2, 0.32, 0.6, 0.14], { child_of: "game.choices" });
    const resolved = resolveHit(child, withParent);
    expect(resolved?.element.id).toBe("game.choices");
    expect(resolved?.hit.id).toBe("game.choice.0");
    expect(resolveHit({ ...child, child_of: "game.missing" }, withParent)).toBeNull();
  });

  it("cycles elements with Tab/Shift+Tab including wrap-around", () => {
    expect(cycleElement(elements, null, 1)?.id).toBe("title.background");
    expect(cycleElement(elements, "title.background", 1)?.id).toBe("title.title");
    expect(cycleElement(elements, "title.buttons", 1)?.id).toBe("title.background");
    expect(cycleElement(elements, "title.background", -1)?.id).toBe("title.buttons");
    expect(cycleElement([], "x", 1)).toBeNull();
  });
});

describe("reverse lookup (form -> preview)", () => {
  const registry = [
    info("menus.heading", "menus", ["menus.heading"], ["headings"], ["menus.heading.color"]),
    info("title.background", "title", ["title.background", "title.background_color"], [], ["title.background_color"]),
    info("splash.text.0", "splash", ["splash.text"], ["splash[0]"], ["splash[0].text"]),
    info("help.rows", "help", ["help.row"], ["help[]"], ["help[].rows"]),
    info("help.section.0", "help", ["help.tabs"], ["help[0]"], ["help[0].title"]),
    info("shared.one", "game", ["shared.path"], [], ["shared.path"]),
    info("shared.two", "menus", ["shared.path"], [], ["shared.path"]),
  ];

  it("matches theme field paths by exact path or owned prefix", () => {
    expect(elementForThemePath(registry, "title.background_color")?.id).toBe("title.background");
    expect(elementForThemePath(registry, "menus.heading.color")?.id).toBe("menus.heading");
    expect(elementForThemePath(registry, "dialogue.none")).toBeNull();
    expect(ownsPath(registry[0], "menus.heading.color")).toBe(true);
    expect(ownsPath(registry[0], "menus.heading_extra.color")).toBe(false);
  });

  it("matches screens paths in the editor format including parent/child form bases", () => {
    expect(elementForScreensPath(registry, "splash[0].text")?.id).toBe("splash.text.0");
    expect(elementForScreensPath(registry, "splash[0]")?.id).toBe("splash.text.0");
    expect(elementForScreensPath(registry, "splash[0].id")?.id).toBe("splash.text.0");
    expect(elementForScreensPath(registry, "splash[1].text")).toBeNull();
    expect(elementForScreensPath(registry, "help[0].rows[0].keys")?.id).toBe("help.section.0");
    expect(elementForScreensPath(registry, "help[1]")?.id).toBe("help.rows");
    expect(elementForScreensPath(registry, "help.tabs.color")).toBeNull();
    expect(elementForScreensPath(registry, "help[one]")).toBeNull();
  });

  it("prefers the element on the current preview screen for shared paths", () => {
    expect(elementForThemePath(registry, "shared.path", "settings")?.id).toBe("shared.two");
    expect(elementForThemePath(registry, "shared.path", "game")?.id).toBe("shared.one");
    expect(elementForPath(registry, "screens", "splash[0].text", "splash")?.id).toBe("splash.text.0");
  });

  it("chooses a theme or screens focus target for an element", () => {
    expect(focusTargetForElement(registry[0])).toEqual({ kind: "theme", path: "menus.heading.color" });
    expect(focusTargetForElement(registry[2])).toEqual({ kind: "screens", path: "splash[0].text" });
    expect(focusTargetForElement(info("empty", "title", [], []))).toBeNull();
  });
});

describe("visual result validation", () => {
  const base = {
    type: "vn-preview-visual-result" as const,
    seq: 4,
    op: "elements" as const,
    screen: "title",
    state: "normal",
    revision: 2,
    layout,
    elements: [hit("title.buttons", [0.3, 0.5, 0.4, 0.2])],
  };

  it("parses valid elements and element_at responses", () => {
    const parsed = parseVisualResult(base);
    expect(parsed?.elements).toHaveLength(1);
    expect(parsed?.layout).toEqual(layout);
    const at = parseVisualResult({
      type: "vn-preview-visual-result",
      seq: 5,
      op: "element_at",
      screen: "title",
      state: "normal",
      revision: 2,
      element: hit("title.buttons", [0.3, 0.5, 0.4, 0.2]),
    });
    expect(at?.element?.id).toBe("title.buttons");
    expect(parseVisualResult({ ...at, element: null })?.element).toBeNull();
  });

  it("rejects malformed, non-finite or out-of-range rects and bad layouts", () => {
    expect(parseVisualResult({ ...base, elements: [{ id: "x", rect: { x: 0.9, y: 0, w: 0.2, h: 1 } }] })).toBeNull();
    expect(parseVisualResult({ ...base, elements: [{ id: "x", rect: { x: 0, y: 0, w: Number.NaN, h: 1 } }] })).toBeNull();
    expect(parseVisualResult({ ...base, elements: [{ id: "", rect: { x: 0, y: 0, w: 0.1, h: 0.1 } }] })).toBeNull();
    expect(parseVisualResult({ ...base, layout: { ...layout, scaling: "wat" } })).toBeNull();
    expect(parseVisualResult({ ...base, type: "vn-preview-ready" })).toBeNull();
  });

  it("discards stale seq, screen, state, revision, scene, step or generation", () => {
    const parsed = parseVisualResult(base);
    if (!parsed) throw new Error("expected parsed result");
    const expected = { seq: 4, screen: "title", state: "normal", revision: 2, generation: "g1" };
    expect(matchesVisualExpectation(parsed, expected)).toBe(false);
    expect(matchesVisualExpectation({ ...parsed, generation: "g1" }, expected)).toBe(true);
    expect(matchesVisualExpectation(parsed, { ...expected, seq: 5 })).toBe(false);
    expect(matchesVisualExpectation(parsed, { ...expected, screen: "game" })).toBe(false);
    expect(matchesVisualExpectation(parsed, { ...expected, state: "choice" })).toBe(false);
    expect(matchesVisualExpectation(parsed, { ...expected, revision: 3 })).toBe(false);
    expect(matchesVisualExpectation(parsed, { ...expected, scene: "start" })).toBe(false);
    expect(matchesVisualExpectation(parsed, { ...expected, stepId: "s1" })).toBe(false);
  });

  it("matches the StepPreview choice/end state and rejects a stale normal state", () => {
    const parsed = parseVisualResult(base);
    if (!parsed) throw new Error("expected parsed result");
    const choice = { ...parsed, screen: "game", state: "choice", revision: 2 };
    expect(matchesVisualExpectation(choice, { seq: 4, screen: "game", state: "choice", revision: 2 })).toBe(true);
    expect(matchesVisualExpectation(choice, { seq: 4, screen: "game", state: "normal", revision: 2 })).toBe(false);
    const end = { ...choice, state: "end" };
    expect(matchesVisualExpectation(end, { seq: 4, screen: "game", state: "end", revision: 2 })).toBe(true);
    expect(matchesVisualExpectation(end, { seq: 4, screen: "game", state: "choice", revision: 2 })).toBe(false);
    expect(matchesVisualExpectation(choice, { seq: 5, screen: "game", state: "choice", revision: 2 })).toBe(false);
    expect(matchesVisualExpectation(choice, { seq: 4, screen: "game", state: "choice", revision: 3 })).toBe(false);
  });

  it("builds the preview query messages", () => {
    expect(buildVisualQuery(7, "elements")).toEqual({ type: "vn-preview-visual", seq: 7, op: "elements" });
    expect(buildVisualQuery(8, "element_at", { x: 0.25, y: 0.75 })).toEqual({
      type: "vn-preview-visual",
      seq: 8,
      op: "element_at",
      x: 0.25,
      y: 0.75,
    });
  });
});

describe("visual sprite visible_rect parsing", () => {
  it("accepts story elements past the stage, but not theme elements", () => {
    const answer = (source: string) => parseVisualResult({
      type: "vn-preview-visual-result", seq: 1, op: "elements", screen: "game", state: "normal", revision: 1, layout,
      elements: [
        { id: "game.camera", source: "scene", interactive: false, rect: { x: 0, y: 0, w: 1, h: 1 } },
        { id: "game.sprite.anna", source, rect: { x: -0.3, y: 0.1, w: 0.8, h: 1.9 } },
      ],
    });
    const elements = answer("scene")?.elements ?? [];
    expect(elements).toHaveLength(2);
    expect(hitElementAt(elements, 0.2, 0.5)?.id).toBe("game.sprite.anna");
    expect(hitElementAt(elements, 0.9, 0.5), "the camera frame never takes a click").toBeNull();
    expect(answer("theme")).toBeNull();
  });

  it("keeps finite visible_rect even when it extends past the stage", () => {
    const parsed = parseVisualResult({
      type: "vn-preview-visual-result",
      seq: 1,
      op: "elements",
      screen: "game",
      state: "normal",
      revision: 1,
      layout,
      elements: [
        {
          id: "game.sprite.anna",
          rect: { x: 0.1, y: 0.2, w: 0.5, h: 0.7 },
          visible_rect: { x: -0.1, y: 0.25, w: 0.4, h: 0.6 },
        },
      ],
    });
    expect(parsed?.elements?.[0]?.visible_rect).toEqual({
      x: -0.1,
      y: 0.25,
      w: 0.4,
      h: 0.6,
    });
    expect(
      parseVisualResult({
        type: "vn-preview-visual-result",
        seq: 1,
        op: "elements",
        screen: "game",
        state: "normal",
        revision: 1,
        layout,
        elements: [
          {
            id: "game.sprite.anna",
            rect: { x: 0.1, y: 0.2, w: 0.5, h: 0.7 },
            visible_rect: { x: 0, y: 0, w: Number.NaN, h: 1 },
          },
        ],
      }),
    ).toBeNull();
  });
});

describe("selection validity after screen changes and undo", () => {
  const elements = [
    info("title.title", "title", ["title.title_text"]),
    info("menus.buttons", "menus", ["menus.button"]),
    info("extras.achievement.one", "extras", ["extras.achievements"], ["achievements[0]"]),
  ];

  it("keeps only elements that exist and belong to the previewed screen", () => {
    expect(selectionValidForScreen("title.title", elements, "title")).toBe(true);
    expect(selectionValidForScreen("title.title", elements, "game")).toBe(false);
    expect(selectionValidForScreen("title.title", elements, "splash")).toBe(false);
    expect(selectionValidForScreen("menus.buttons", elements, "extras")).toBe(true);
    expect(selectionValidForScreen("menus.buttons", elements, "settings")).toBe(true);
    expect(selectionValidForScreen("menus.buttons", elements, "title")).toBe(false);
    expect(selectionValidForScreen("extras.achievement.one", elements, "extras")).toBe(true);
    expect(selectionValidForScreen("extras.achievement.one", elements, "title")).toBe(false);
  });

  it("rejects a selected id that undo/redo removed from the registry", () => {
    expect(selectionValidForScreen("game.quick.button.back", elements, "game")).toBe(false);
    expect(selectionValidForScreen(null, elements, "game")).toBe(false);
    expect(selectionExistsInRegistry("title.title", elements)).toBe(true);
    expect(selectionExistsInRegistry("game.quick.button.back", elements)).toBe(false);
    expect(selectionExistsInRegistry(null, elements)).toBe(false);
    const absentBack = info("game.quick.button.back", "game", ["quick_bar.button"]);
    const presentBack = info("game.quick.button.back", "game", ["quick_bar.button", "quick_bar.buttons[0]"]);
    expect(selectionExistsInRegistry("game.quick.button.back", [absentBack])).toBe(false);
    expect(selectionExistsInRegistry("game.quick.button.back", [presentBack])).toBe(true);
  });
});

describe("the quick menu moves as one bar (QA M3)", () => {
  const bar = { ...info("game.quick.inline", "game", ["quick_bar.position"]), move_fields: [{ path: "quick_bar.positioning" }] } as unknown as VisualElementInfo;
  const button = info("game.quick.button.save", "game", ["quick_bar.button"]);
  const hits = [hit("game.quick.inline", [0.2, 0.9, 0.6, 0.05]), hit("game.quick.button.save", [0.3, 0.9, 0.1, 0.05], { child_of: "game.quick.inline" })];

  it("frames the bar around a selected button that can't move by itself", () => {
    const parent = movableParent({ element: button, hit: hits[1] }, [bar, button], hits);
    expect(parent?.element.id).toBe("game.quick.inline");
    expect(parent?.hit.rect).toEqual(hits[0].rect);
    // The bar itself, or a part with no movable parent, has no frame.
    expect(movableParent({ element: bar, hit: hits[0] }, [bar, button], hits)).toBeNull();
    expect(movableParent({ element: button, hit: { ...hits[1], child_of: undefined } }, [bar, button], hits)).toBeNull();
    const still = { ...bar, move_fields: [] } as VisualElementInfo;
    expect(movableParent({ element: button, hit: hits[1] }, [still, button], hits)).toBeNull();
  });

  it("says so once when the first drag takes the bar out of the dialogue box", () => {
    const placed = [{ path: "quick_bar.positioning", value: { anchor: "bottom_center", offset: { x: 0, y: 0 } } }];
    expect(takesQuickBarOutOfBox("game.quick.inline", { quick_bar: { position: "box_bottom" } }, placed)).toBe(true);
    expect(takesQuickBarOutOfBox("game.quick.inline", {}, placed)).toBe(true);
    expect(takesQuickBarOutOfBox("game.quick.inline", { quick_bar: { positioning: { anchor: "top_left" } } }, placed)).toBe(false);
    expect(takesQuickBarOutOfBox("game.quick.inline", { quick_bar: { position: "screen_bottom" } }, placed)).toBe(false);
    expect(takesQuickBarOutOfBox("game.dialogue.box", {}, placed)).toBe(false);
  });
});

describe("parentLabelSide", () => {
  it("puts the parent's label at the end away from the selected child (QA M3)", () => {
    const bar = { x: 0.1, w: 0.8 };
    expect(parentLabelSide(bar, { x: 0.8, w: 0.08 })).toBe("left");
    expect(parentLabelSide(bar, { x: 0.12, w: 0.08 })).toBe("right");
    expect(parentLabelSide(bar, { x: 0.45, w: 0.08 })).toBe("right");
  });
});

describe("hit_rect: a thin element's larger click target (#gcqrk45y)", () => {
  const line: VisualElementHit = {
    id: "title.divider",
    kind: "divider",
    screen: "title",
    state: "title",
    rect: { x: 0, y: 0.28, w: 1, h: 2 / 720 },
    hit_rect: { x: 0, y: 0.28 - 5 / 720, w: 1, h: 12 / 720 },
    z: 4,
    interactive: true,
  } as VisualElementHit;

  it("picks the line 5 px above it, but not 8 px above", () => {
    const centre = 0.28 + 1 / 720;
    expect(hitElementAt([line], 0.5, centre - 5 / 720)?.id).toBe("title.divider");
    expect(hitElementAt([line], 0.5, centre - 8 / 720)).toBeNull();
    const { hit_rect: _unused, ...plain } = line;
    expect(hitElementAt([plain as VisualElementHit], 0.5, centre - 5 / 720)).toBeNull();
  });

  it("rejects a broken hit_rect", () => {
    const answer = {
      type: "vn-preview-visual-result", seq: 1, op: "element_at", screen: "title", state: "title", revision: 1,
      element: { ...line, hit_rect: { x: 0, y: 0, w: Number.NaN, h: 1 } },
    };
    expect(parseVisualResult(answer)).toBeNull();
    expect(parseVisualResult({ ...answer, element: line })?.element?.hit_rect).toEqual(line.hit_rect);
  });
});

describe("a thin line's click band stays under the words around it (#gcqrk45y)", () => {
  const line = {
    id: "title.divider", kind: "divider", screen: "title", state: "title",
    rect: { x: 0, y: 0.28, w: 1, h: 2 / 720 }, hit_rect: { x: 0, y: 0.28 - 5 / 720, w: 1, h: 12 / 720 }, z: 1, interactive: true,
  } as VisualElementHit;
  const title = {
    id: "title.title", kind: "title", screen: "title", state: "title",
    rect: { x: 0.3, y: 0.2, w: 0.4, h: 0.1 }, z: 2, interactive: true,
  } as VisualElementHit;
  // The player's query order: the line first, the title above it.
  const hits = [line, title];
  it("a click on the words near (or on) the line picks the title", () => {
    expect(hitElementAt(hits, 0.5, 0.28 + 1 / 720)?.id).toBe("title.title");
    expect(hitElementAt(hits, 0.5, 0.28 - 4 / 720)?.id).toBe("title.title");
  });
  it("beside the words the band still picks the line", () => {
    expect(hitElementAt(hits, 0.1, 0.28 - 4 / 720)?.id).toBe("title.divider");
  });
});
