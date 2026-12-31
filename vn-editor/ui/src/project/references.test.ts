import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import type { Project } from "../gen/Project";
import type { Theme } from "../api/types";
import type { Screens } from "../gen/Screens";
import { assetDeleteStep, assetReferences, expressionReferences, formatAssetReference, formatExpressionReference, momentNumber, placeLabel, sceneOptionLabel, stepKindName } from "./references";

const project = {
  meta: { format_version: 7, title: "Test", game_id: "test", start_scene: "rooftop", variables: [] },
  characters: {
    anna: {
      id: "anna",
      display_name: "Анна",
      expressions: {
        neutral: "assets/images/anna_neutral.png",
        smile: "assets/images/anna_smile.png",
      },
      talk: { neutral: "assets/images/anna_talk.anim.json" },
    },
  },
  scenes: {
    rooftop: {
      id: "rooftop",
      title: "Rooftop",
      graph_pos: { x: 0, y: 0 },
      steps: [{ type: "background", id: "s1", asset: "assets/images/bg_rooftop.png" }],
      exit: { type: "end" },
    },
    talk: {
      id: "talk",
      title: "Talk",
      graph_pos: { x: 0, y: 0 },
      steps: [
        { type: "show", id: "s2", character: "anna", expression: "neutral", position: "center" },
        { type: "show", id: "s3", character: "anna", expression: "smile", position: "center" },
      ],
      exit: { type: "end" },
    },
    search: {
      id: "search",
      title: "Search",
      graph_pos: { x: 0, y: 0 },
      steps: [
        {
          type: "hotspots",
          id: "s4",
          complete: "manual",
          hotspots: [
            {
              id: "cat",
              area: null,
              target: null,
              tooltip: null,
              cursor: "pointer",
              hover_image: "assets/images/hover_cat.png",
              condition: null,
              effects: [],
              once: false,
              required: false,
              then: {
                examine: {
                  steps: [
                    { type: "background", id: "e1", asset: "assets/images/nested_bg.png" },
                    { type: "show", id: "e2", character: "anna", expression: "smile", position: "center" },
                  ],
                },
              },
            },
          ],
        },
      ],
      exit: { type: "end" },
    },
  },
} as unknown as Project;

const theme = {
  title: { background: "assets/images/bg_rooftop.png" },
  dialogue: { box: { image: "assets/images/theme_panel.png" } },
} as unknown as Theme;

const screens = {
  achievements: [{ id: "a", icon: "assets/images/anna_neutral.png" }],
} as unknown as Screens;

afterEach(() => setCurrentLocale("en"));

describe("references", () => {
  it("finds scene steps that use an expression", () => {
    expect(expressionReferences(project, "anna", "smile")).toEqual([
      { scene: "talk", title: "Talk", step: 2, moment: 1, type: "show" },
      { scene: "search", title: "Search", step: 1, moment: 1, type: "show" },
    ]);
    expect(expressionReferences(project, "anna", "neutral")).toHaveLength(1);
    expect(formatExpressionReference(expressionReferences(project, "anna", "smile")[0])).toBe("Talk › moment 1: show character");
    setCurrentLocale("ru");
    expect(formatExpressionReference(expressionReferences(project, "anna", "smile")[0])).toBe("Talk › момент 1: показать персонажа");
    setCurrentLocale("en");
    expect(expressionReferences(project, "anna", "missing")).toEqual([]);
  });

  it("collects character, scene, theme and screen asset references", () => {
    expect(assetReferences(project, theme, screens, "assets/images/bg_rooftop.png")).toEqual([
      { kind: "scene", scene: "rooftop", title: "Rooftop", step: 1, moment: 1, type: "background" },
      { kind: "theme", path: "title.background" },
    ]);
    const smile = assetReferences(project, theme, screens, "assets/images/anna_smile.png");
    expect(smile).toContainEqual({ kind: "character.expression", character: "anna", expression: "smile" });
    expect(smile).toContainEqual({ kind: "scene", scene: "talk", title: "Talk", step: 2, moment: 1, type: "show" });
    const neutral = assetReferences(project, theme, screens, "assets/images/anna_neutral.png");
    expect(neutral).toContainEqual({ kind: "screens", path: "achievements[0].icon" });
    const talk = assetReferences(project, theme, screens, "assets/images/anna_talk.anim.json");
    expect(talk).toContainEqual({ kind: "character.talk", character: "anna", expression: "neutral" });
    expect(assetReferences(project, theme, screens, "assets/images/hover_cat.png")).toEqual([
      { kind: "scene", scene: "search", title: "Search", step: 1, moment: 1, type: "hotspots" },
    ]);
    expect(assetReferences(project, theme, screens, "assets/images/nested_bg.png")).toEqual([
      { kind: "scene", scene: "search", title: "Search", step: 1, moment: 1, type: "hotspots" },
    ]);
    expect(assetReferences(project, theme, screens, "assets/images/unused.png")).toEqual([]);
  });

  it("names a place by the strip's moment number, the same in Used and in Problems (#ns9fqdp9)", () => {
    const scene = {
      id: "rooftop",
      title: "Rooftop",
      graph_pos: { x: 0, y: 0 },
      steps: [
        { type: "line", id: "l1", speaker: null, text: "One" },
        { type: "line", id: "l2", speaker: null, text: "Two" },
        { type: "background", id: "b", asset: "assets/images/bg_rooftop.png" },
        { type: "line", id: "l3", speaker: null, text: "Three" },
      ],
      exit: { type: "end" },
    } as unknown as Project["scenes"][string];
    expect(momentNumber(scene, 2)).toBe(3);
    const many = { ...project, scenes: { rooftop: scene } } as Project;
    const [ref] = assetReferences(many, null, null, "assets/images/bg_rooftop.png");
    expect(ref).toEqual({ kind: "scene", scene: "rooftop", title: "Rooftop", step: 3, moment: 3, type: "background" });
    expect(formatAssetReference(ref)).toBe("Rooftop › moment 3: background");
    expect(placeLabel("Rooftop", "rooftop", 3)).toBe("Rooftop › moment 3");
    expect(placeLabel(" ", "rooftop", null)).toBe("rooftop");
    setCurrentLocale("ru");
    expect(formatAssetReference(ref)).toBe("Rooftop › момент 3: фон");
    expect(placeLabel("Rooftop", "rooftop", 3, stepKindName("background"))).toBe("Rooftop › момент 3: фон");
    setCurrentLocale("en");
  });

  it("formats references for the warning list with screen, catalog labels and a raw fallback", () => {
    const sceneLabel = formatAssetReference({ kind: "scene", scene: "rooftop", title: "Rooftop", step: 1, moment: 1, type: "background" });
    expect(sceneLabel).toBe("Rooftop › moment 1: background");
    expect(formatAssetReference({ kind: "scene", scene: "search", title: "Search", step: 1, moment: 1, type: "hotspots" })).toBe(
      "Search › moment 1: hotspots",
    );
    setCurrentLocale("ru");
    expect(formatAssetReference({ kind: "scene", scene: "rooftop", title: "Крыша", step: 1, moment: 1, type: "background" })).toBe(
      "Крыша › момент 1: фон",
    );
    setCurrentLocale("en");
    const titleLabel = formatAssetReference({ kind: "theme", path: "title.background" });
    const menuLabel = formatAssetReference({ kind: "theme", path: "menus.background_images.save" });
    expect(titleLabel).toBe("Title screen › Background › Picture");
    expect(menuLabel).toBe("Menus and buttons › Background › Save");
    expect(titleLabel).not.toBe(menuLabel);
    expect(titleLabel).not.toContain("title.background");
    setCurrentLocale("ru");
    const titleRu = formatAssetReference({ kind: "theme", path: "title.background" });
    const menuRu = formatAssetReference({ kind: "theme", path: "menus.background_images.save" });
    expect(titleRu).toBe("Титульный экран › Фон › Картинка");
    expect(menuRu).toBe("Меню и кнопки › Фон › Сохранение");
    expect(titleRu).not.toBe(menuRu);
    expect(formatAssetReference({ kind: "screens", path: "achievements[0].icon" })).toBe(
      "Дополнительно › Достижения › Достижение 1 › Картинка",
    );
    expect(formatAssetReference({ kind: "screens", path: "achievements[1].icon" })).not.toBe(
      formatAssetReference({ kind: "screens", path: "achievements[0].icon" }),
    );
    expect(formatAssetReference({ kind: "theme", path: "unknown.setting" })).toContain("unknown.setting");
    setCurrentLocale("en");
    expect(formatAssetReference({ kind: "screens", path: "achievements[0].icon" })).toBe(
      "Extras › Achievements › Achievement 1 › Picture",
    );
  });
});

describe("assetDeleteStep (C2: decided on the live store)", () => {
  const unsavedBackground = (asset: string): Project => ({
    ...project,
    scenes: {
      ...project.scenes,
      fresh: {
        id: "fresh",
        title: "Fresh",
        graph_pos: { x: 0, y: 0 },
        steps: [{ type: "background", id: "n1", asset }],
        exit: { type: "end" },
      },
    },
  } as unknown as Project);

  it("asks first when only the live (unsaved) project uses the file", () => {
    const live = { project: unsavedBackground("assets/images/bg_new.png"), theme: null, screens: null };
    const step = assetDeleteStep(live, "assets/images/bg_new.png", false);
    expect(step.kind).toBe("confirm");
    expect(step.kind === "confirm" && step.refs).toHaveLength(1);
  });

  it("deletes with force once confirmed", () => {
    const live = { project: unsavedBackground("assets/images/bg_new.png"), theme: null, screens: null };
    expect(assetDeleteStep(live, "assets/images/bg_new.png", true)).toEqual({ kind: "delete", force: true });
  });

  it("deletes an unused file without asking", () => {
    const live = { project, theme, screens };
    expect(assetDeleteStep(live, "assets/images/unused.png", false)).toEqual({ kind: "delete", force: true });
  });

  it("counts theme and screens places too", () => {
    const live = {
      project: { ...project, scenes: {} } as Project,
      theme,
      screens: { help: [{ rows: [{ image: "assets/images/bg_rooftop.png" }] }] } as unknown as Screens,
    };
    const step = assetDeleteStep(live, "assets/images/bg_rooftop.png", false);
    expect(step.kind === "confirm" && step.refs.map((ref) => ref.kind)).toEqual(["theme", "screens"]);
  });

  it("leaves the decision to the host when no project is open", () => {
    expect(assetDeleteStep(null, "assets/images/bg_rooftop.png", false)).toEqual({ kind: "delete", force: true });
  });

  it("names a scene by its title, with the id only for scenes of one title", () => {
    const scenes = [{ id: "start", title: "Start" }, { id: "scene_1", title: "Roof" }, { id: "scene_2", title: "Roof " }, { id: "scene_3", title: " " }];
    expect(scenes.map((scene) => sceneOptionLabel(scene, scenes))).toEqual(["Start", "Roof (scene_1)", "Roof (scene_2)", "scene_3"]);
  });
});
