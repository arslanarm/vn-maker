// @vitest-environment jsdom
import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import { mockApi, mockTutorialBaseline, resetMock, seedMock } from "./mock";
import { DEFAULT_THEME } from "../theme/defaults";

initSync({ module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm") });

function tutorialFiles(text: string) {
  return {
    "index.json": JSON.stringify({ files: ["project.json", "theme.json", "scenes/welcome.json", "scenes/workshop.json"] }),
    "project.json": JSON.stringify({ format_version: 7, title: "Tutorial", game_id: "tutorial", start_scene: "welcome", variables: [] }),
    "theme.json": JSON.stringify(DEFAULT_THEME),
    "scenes/welcome.json": JSON.stringify({
      id: "welcome", title: "Welcome", graph_pos: { x: 0, y: 0 },
      steps: [{ type: "background", id: "bg", asset: "assets/images/bg_rooftop.png" }, { type: "line", id: "intro_line", speaker: "anna", text }],
      exit: { type: "goto", scene: "workshop" },
    }),
    "scenes/workshop.json": JSON.stringify({
      id: "workshop", title: "Workshop", graph_pos: { x: 0, y: 0 },
      steps: [{ type: "choice", id: "branch", options: [{ label: "A", then: { goto: "gallery" } }, { label: "B", then: { goto: "finale" } }] }],
      exit: { type: "goto", scene: "gallery" },
    }),
  };
}

async function stubTutorialFetch() {
  const en = tutorialFiles("Hello EN");
  const ru = tutorialFiles("Привет RU");
  const originalFetch = globalThis.fetch?.bind(globalThis);
  vi.stubGlobal("fetch", vi.fn(async (input: unknown, init?: RequestInit) => {
    if (typeof input !== "string" || !input.startsWith("/mock-tutorial/")) {
      if (!originalFetch) throw new Error("no fetch");
      return originalFetch(input as RequestInfo, init);
      // wasm is initialised before stubbing
    }
    const url = input;
    const match = /^\/mock-tutorial\/(en|ru)\/(.+)$/.exec(url);
    const files = match?.[1] === "ru" ? ru : en;
    const body = match ? files[match[2] as keyof typeof files] : undefined;
    if (!body) throw new Error("missing mock file");
    return { text: async () => body, json: async () => JSON.parse(body) };
  }));
}

afterEach(() => {
  resetMock();
  vi.unstubAllGlobals();
});

describe("mock tutorial API", () => {
  it("copies the pristine variant, persists progress/style floor and resets to the current locale", async () => {
    await stubTutorialFetch();
    resetMock();
    const info = await mockApi.tutorialInfo("en");
    expect(info.available).toBe(true);
    expect(info.working_project).toBeNull();
    expect(info.baseline?.change_line.text).toBe("Hello EN");
    expect(info.baseline?.add_choice.options).toBe(2);
    expect(info.baseline?.change_box_colour.color).toBe(DEFAULT_THEME.dialogue.box.color);

    const started = await mockApi.tutorialStart("en");
    expect(started.project.scenes.welcome).toBeTruthy();
    const afterStart = await mockApi.tutorialInfo("ru");
    expect(afterStart.locale_variant).toBe("en");
    expect(afterStart.working_project).toBe("tutorial");
    expect((await mockApi.projectOpen("tutorial")).project.meta.title).toBe("Tutorial");

    const floor = { box_color: "#123456", quick_bar: { positioning: null, position: "bottom", align: "center", margin: 16 } };
    await mockApi.tutorialSetProgress(["change_line", "apply_style"], floor);
    const progressed = await mockApi.tutorialInfo("en");
    expect(progressed.completed).toEqual(["change_line", "apply_style"]);
    expect(progressed.style_floor.box_color).toBe("#123456");

    await expect(mockApi.tutorialSetProgress(["bogus" as never], {})).rejects.toMatchObject({ code: "tutorial.validation" });

    const reset = await mockApi.tutorialReset("ru");
    expect(reset.project.scenes.welcome).toBeTruthy();
    const afterReset = await mockApi.tutorialInfo("en");
    expect(afterReset.locale_variant).toBe("ru");
    expect(afterReset.completed).toEqual([]);
    expect(afterReset.style_floor.box_color).toBeNull();
    expect(afterReset.baseline?.change_line.text).toBe("Привет RU");
  });

  it("saves edits to the tutorial working copy so reload keeps edits and progress", async () => {
    await stubTutorialFetch();
    resetMock();
    const started = await mockApi.tutorialStart("en");
    const editedProject = {
      ...started.project,
      scenes: {
        ...started.project.scenes,
        welcome: { ...started.project.scenes.welcome, title: "Edited Welcome" },
      },
    };
    const floor = { box_color: "#112233", quick_bar: null };
    await mockApi.tutorialSetProgress(["change_line"] as never, floor);
    await mockApi.projectSave({ project: editedProject, theme: started.theme, screens: started.screens });
    const reloaded = await mockApi.tutorialStart("en");
    expect(reloaded.project.scenes.welcome.title).toBe("Edited Welcome");
    const info = await mockApi.tutorialInfo("en");
    expect(info.completed).toEqual(["change_line"]);
    expect(info.style_floor.box_color).toBe("#112233");
  });

  it("reports missing resources plainly and derives baseline placement", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    resetMock();
    const info = await mockApi.tutorialInfo("en");
    expect(info.available).toBe(false);
    expect(info.reason).toContain("missing");
    await expect(mockApi.tutorialStart("en")).rejects.toMatchObject({ code: "tutorial.missing_resource" });

    const baseline = mockTutorialBaseline({
      project: { meta: {}, characters: {}, scenes: { welcome: { id: "welcome", title: "", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } }, workshop: { id: "workshop", title: "", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } } } } as never,
      theme: { ...DEFAULT_THEME, quick_bar: { ...DEFAULT_THEME.quick_bar, positioning: { anchor: "center", offset: { x: 4, y: 5 } } } },
      screens: null, assets: [], issues: [],
    });
    expect(baseline.move_quick_bar.positioning).toEqual({ anchor: "center", offset: { x: 4, y: 5 } });
  });

  it("exampleOpen returns the opened path with the snapshot", async () => {
    resetMock();
    seedMock({
      project: {
        meta: { format_version: 8, title: "Seeded example", start_scene: "s", variables: [] },
        characters: {},
        scenes: { s: { id: "s", title: "S", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } } },
      },
      theme: null,
      screens: null,
      assets: [],
      issues: [],
    });
    const opened = await mockApi.exampleOpen();
    expect(opened.path).toBe("demo");
    expect(opened.snapshot.project.meta.title).toBe("Seeded example");
  });
});
