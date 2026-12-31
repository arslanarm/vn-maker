import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { hasMessageKey, setCurrentLocale } from "../i18n";
import { initSync, starter_project } from "../wasm/vn_core_wasm.js";
import type { StylePreset } from "../api/types";
import { DEFAULT_THEME, resetLook, setPath } from "../theme/defaults";
import { newVersionQuestion, originLabel } from "./newVersion";
import { BUNDLED_STYLE_IDS, STYLE_ELEMENTS, activeStylePreset, mergeStylePreset, styleOrigin, wearsDefaultLook } from "./style";

initSync({ module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm") });

/** The shipped versions before the present one: `""` the first, `".2"` the second. */
const VERSIONS = ["", ".2"];
const earlier = (id: string, version = "") => JSON.parse(fs.readFileSync(`../../presets/previous/${id}${version}.vnstyle.json`, "utf8")) as StylePreset;
const present = (id: string) => JSON.parse(fs.readFileSync(`../../presets/${id}.vnstyle.json`, "utf8")) as StylePreset;

afterEach(() => setCurrentLocale("en"));

describe("an earlier version of a built-in style (#82baaisc)", () => {
  it.each(BUNDLED_STYLE_IDS.flatMap((id) => VERSIONS.map((version) => [id, version])))("%s%s: known, offered, and then simply the style", async (id, version) => {
    const { theme } = await mergeStylePreset(earlier(id, version), DEFAULT_THEME, []);
    expect(activeStylePreset(theme, [present(id)])).toBeNull();
    const origin = await styleOrigin(theme);
    expect(origin).toMatchObject({ id, edited: false, update: { kept: [] } });
    const next = origin!.update!.theme;
    expect(activeStylePreset(next, [present(id)])?.id).toBe(id);
    expect(await styleOrigin(next)).toBeNull();
  });

  it.each(["", ...VERSIONS.map((version) => `previous/%${version}`)])("the title's colours over the artist's picture are theirs, and the style is still the style (%s)", async (file) => {
    const own = { ...DEFAULT_THEME, title: { ...(DEFAULT_THEME as any).title, background: "assets/images/sky.png" } } as any;
    own.title.title_text = { ...own.title.title_text, color: "#ff8800" };
    const style = file ? earlier("classic_night", file.split("%")[1]) : present("classic_night");
    let { theme } = await mergeStylePreset(style, own, ["assets/images/sky.png"]);
    if (file) theme = (await styleOrigin(theme))!.update!.theme;
    expect((theme as any).title.title_text.color).toBe("#ff8800");
    expect(activeStylePreset(theme, [present("classic_night")])?.id).toBe("classic_night");
    const plain = { ...(theme as any), title: { ...(theme as any).title, background: null } };
    expect(activeStylePreset(plain, [present("classic_night")])).toBeNull();
  });

  it("the game's words stay as they are stored", async () => {
    const own = { ...DEFAULT_THEME, strings: { menu: { new_game: "Поехали" } } } as unknown as typeof DEFAULT_THEME;
    const { theme } = await mergeStylePreset(earlier("paper"), own, []);
    const written = { ...theme, strings: own.strings };
    expect((await styleOrigin(written))!.update!.theme.strings).toEqual(own.strings);
    const { strings: _, ...none } = theme;
    expect("strings" in (await styleOrigin(none as typeof theme))!.update!.theme).toBe(false);
  });

  it("the default look comes from no style", async () => {
    expect(await styleOrigin(DEFAULT_THEME)).toBeNull();
  });

  it("has the four labels, en and ru", () => {
    expect(originLabel({ id: "paper", edited: false }, "Paper")).toBe("Custom, based on “Paper”");
    expect(originLabel({ id: "paper", edited: true }, "Paper")).toBe("Custom, based on “Paper”, with your changes");
    setCurrentLocale("ru");
    expect(originLabel({ id: "paper", edited: false }, "Бумага")).toBe("Свой, на основе «Бумага»");
    expect(originLabel({ id: "paper", edited: true }, "Бумага")).toBe("Свой, на основе «Бумага», с вашими правками");
  });

  it("the window names what is kept: three at most, nothing when nothing is", () => {
    setCurrentLocale("ru");
    expect(newVersionQuestion("Бумага", [])).toEqual({
      title: "Взять новую версию стиля «Бумага»?",
      message: "Изменятся только цвета, рамки, прозрачность и поля у слов быстрой панели. Ваши правки вида и тексты игры останутся. Кнопка «Отменить» вернёт прежний вид.",
      action: "Взять новую версию",
    });
    expect(newVersionQuestion("Бумага", ["answers", "speaker_name"]).message).toMatch(/\nВаши правки не тронуты: ответы, имя говорящего\.$/);
    setCurrentLocale("en");
    expect(newVersionQuestion("Paper", ["answers", "hints", "quick_bar", "speaker_name", "help_keys"]).message).toMatch(
      /\nYour changes are kept: answers, hints, quick bar and 2 more\.$/,
    );
  });

  it("every element the core names has its words", () => {
    const source = fs.readFileSync("../../vn-core/src/style_versions.rs", "utf8");
    const table = source.slice(source.indexOf("fn element("), source.indexOf("pub fn style_origin"));
    const ids = [...table.matchAll(/\("[a-z_.]+", "([a-z_]+)"\)/g)].map((match) => match[1]);
    expect(ids).toEqual([...STYLE_ELEMENTS]);
    for (const id of ids) expect(hasMessageKey(`visual.styleElement.${id}`)).toBe(true);
  });
});

describe("the look nobody changed (#8w93cge4)", () => {
  it("a new project and a reset wear it, one edit or a style does not", async () => {
    const starter = (JSON.parse(starter_project("ru", 1920, 1080)) as { theme: typeof DEFAULT_THEME }).theme;
    expect(await wearsDefaultLook(null)).toBe(true);
    expect(await wearsDefaultLook(starter)).toBe(true);
    expect(await wearsDefaultLook(resetLook(starter))).toBe(true);
    expect(await wearsDefaultLook(setPath(starter, "dialogue.text.color", "#112233"))).toBe(false);
    expect(await wearsDefaultLook((await mergeStylePreset(present("classic_night"), starter, [])).theme)).toBe(false);
  });
});
