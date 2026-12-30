import { expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { createStep } from "../scene/model";
import { audioUse } from "./audioUse";

const project = (...steps: object[]) => ({ scenes: { s: { id: "s", steps } }, characters: {} }) as unknown as Project;
const file = (path: string, length_ms?: number) => ({ path: `assets/audio/${path}`, length_ms });

it("offers a file by its name, its use, then its length", () => {
  expect(audioUse(project(), file("night_music.ogg", 500))).toBe("music");
  expect(audioUse(project(), file("bgm.ogg"))).toBe("music");
  expect(audioUse(project(), file("theme.ogg", 20_000))).toBe("music");
  expect(audioUse(project(), file("theme.ogg", 19_999))).toBe("sound");
  expect(audioUse(project({ type: "music", asset: "assets/audio/sting.ogg" }), file("sting.ogg", 900))).toBe("music");
});

it("leaves a file the story plays as a sound among the sounds", () => {
  expect(audioUse(project({ type: "sound", asset: "assets/audio/rain.ogg" }), file("rain.ogg", 60_000))).toBe("sound");
});

it("keeps a file whose length can't be read among the sounds", () => {
  expect(audioUse(project(), file("odd.mp3"))).toBe("sound");
  expect(audioUse(project(), { path: "assets/audio/odd.mp3", length_ms: null })).toBe("sound");
});

it("makes a new Music step repeat", () => {
  const data = { ...project(), meta: { variables: [] } } as unknown as Project;
  expect(createStep("music", data, data.scenes.s!)).toMatchObject({ type: "music", asset: null, loop: true });
});
