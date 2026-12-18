// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCurrentLocale } from "../i18n";
import { EffectPanel } from "./EffectPanel";
import type { EffectPatch, ThemeTransition } from "./effectChoice";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  setCurrentLocale("en");
});

const theme: ThemeTransition = { kind: "fade", duration_ms: 400, easing: "ease_in_out", skippable: true };

function panel(props: Partial<React.ComponentProps<typeof EffectPanel>> = {}) {
  const onChange = vi.fn<(patch: EffectPatch) => void>();
  const onUseForEvery = vi.fn();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<EffectPanel chip="entrance" patch={null} theme={theme} onChange={onChange} onUseForEvery={onUseForEvery} {...props} />));
  return { r: host, onChange, onUseForEvery };
}
const click = (el: Element | null) => act(() => { (el as HTMLElement).click(); });
const $ = (r: HTMLElement, sel: string) => r.querySelector(sel) as HTMLElement;

describe("the effect panel", () => {
  it("says a scene chip plays when the scene starts or ends, a moment chip when the moment starts (en, ru)", () => {
    const scope = (chip: "entrance" | "sceneIn" | "sceneOut") => {
      act(() => root?.unmount());
      host?.remove();
      return panel({ chip }).r.querySelector(".effect-panel")!.firstElementChild!.textContent;
    };
    expect([scope("entrance"), scope("sceneIn"), scope("sceneOut")]).toEqual([
      "Plays once, when this moment starts", "Plays once, when the scene starts", "Plays once, when the scene ends",
    ]);
    setCurrentLocale("ru");
    expect([scope("entrance"), scope("sceneIn"), scope("sceneOut")]).toEqual([
      "Играет один раз, когда начинается этот момент", "Играет один раз, когда сцена начинается", "Играет один раз, когда сцена заканчивается",
    ]);
  });

  it("shows the kinds an entrance may use as named pictures and picks one", () => {
    const { r, onChange } = panel();
    const kinds = [...r.querySelectorAll("[data-testid=effect-kinds] [role=radio]")];
    expect(kinds.map((k) => k.getAttribute("data-kind"))).toEqual(["none", "fade", "dissolve", "slide", "zoom", "fade_zoom"]);
    expect(kinds.every((k) => k.querySelector("svg"))).toBe(true);
    expect($(r, "[data-kind=fade]").getAttribute("aria-checked")).toBe("true");
    expect($(r, "[data-kind=fade]").textContent).toBe("Fade");
    click($(r, "[data-kind=slide]"));
    expect(onChange).toHaveBeenLastCalledWith({ kind: "slide" });
  });

  it("moves through kinds and paces with the arrow keys", () => {
    const { r, onChange } = panel({ patch: { kind: "dissolve", duration_ms: 600 } });
    act(() => { $(r, "[data-kind=dissolve]").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    expect(onChange).toHaveBeenLastCalledWith({ kind: "slide", duration_ms: 600 });
    act(() => { $(r, "[data-pace=ease_in_out]").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    expect(onChange).toHaveBeenLastCalledWith({ kind: "dissolve", duration_ms: 600, easing: "linear" });
  });

  it("names the four paces with the catalog words, in en and ru", () => {
    const en = panel().r;
    expect([...en.querySelectorAll("[data-testid=effect-pace] [role=radio]")].map((b) => b.getAttribute("aria-label")))
      .toEqual(["Even", "Slow start", "Slow end", "Slow start and end"]);
    act(() => root?.unmount());
    setCurrentLocale("ru");
    const ru = panel().r;
    expect([...ru.querySelectorAll("[data-testid=effect-pace] [role=radio]")].map((b) => b.getAttribute("title")))
      .toEqual(["Ровно", "Мягкий старт", "Мягкий финиш", "Мягко с обеих сторон"]);
    expect(ru.textContent).toContain("Время");
    expect(ru.textContent).toContain("Можно пропустить щелчком");
  });

  it("edits time in seconds and the click-to-skip switch", () => {
    const { r, onChange } = panel({ patch: { duration_ms: 600 } });
    const slider = $(r, "[data-testid=effect-time] input[type=range]") as HTMLInputElement;
    expect(slider.value).toBe("0.6");
    expect(slider.max).toBe("5");
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(slider, "1.25");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ duration_ms: 1250 });
    click($(r, "[role=switch]"));
    expect(onChange).toHaveBeenLastCalledWith({ duration_ms: 600, skippable: false });
  });

  it("shows a longer time as it is with the slider at the end, never clamping it", () => {
    const { r, onChange } = panel({ chip: "background", patch: { duration_ms: 7000 }, theme });
    const slider = $(r, "[data-testid=effect-time] input[type=range]") as HTMLInputElement;
    expect($(r, "[data-testid=effect-time]").dataset.pinned).toBe("true");
    expect(slider.value).toBe(slider.max);
    expect(($(r, "[data-testid=effect-time] input[type=number]") as HTMLInputElement).value).toBe("7");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("fades Use for every without an own setting and says why", () => {
    const { r, onUseForEvery } = panel();
    const every = $(r, "[data-testid=effect-every]");
    expect(every.textContent).toBe("Use for every entrance");
    expect(every.getAttribute("aria-disabled")).toBe("true");
    expect(every.title).toBe("This entrance already uses the game's usual one");
    click(every);
    expect(onUseForEvery).not.toHaveBeenCalled();
  });

  it("Use for every runs with an own setting and shows the violet note with Undo, in ru", () => {
    setCurrentLocale("ru");
    const onUndo = vi.fn();
    const { r, onUseForEvery } = panel({ chip: "exit", patch: { kind: "slide" }, note: { kind: "wrote", onUndo } });
    const every = $(r, "[data-testid=effect-every]");
    expect(every.textContent).toBe("Для всех исчезновений");
    expect(every.getAttribute("aria-disabled")).toBeNull();
    click(every);
    expect(onUseForEvery).toHaveBeenCalledTimes(1);
    const note = $(r, "[data-testid=effect-every-note]");
    expect(note.className).toContain("v2-all");
    expect(note.textContent).toContain("Теперь так исчезают все персонажи и вставки");
    click($(r, "[data-testid=effect-every-undo]"));
    expect(onUndo).toHaveBeenCalledTimes(1);
    // A character chip: no shared-setting line.
    expect(r.querySelector("[data-testid=effect-every-shared]")).toBeNull();
  });

  it("on an insert, says that characters share the setting before writing it, in en and ru", () => {
    const en = panel({ chip: "insertIn", patch: { kind: "zoom" }, note: { kind: "wrote", onUndo: () => {} } }).r;
    expect($(en, "[data-testid=effect-every]").textContent).toBe("Use for every entrance");
    expect($(en, "[data-testid=effect-every-shared]").textContent).toBe("Characters appear the same way: they share this setting");
    expect($(en, "[data-testid=effect-every-note]").textContent).toContain("Now every character and insert appears this way");
    act(() => root?.unmount());
    setCurrentLocale("ru");
    const ru = panel({ chip: "insertOut", patch: { kind: "zoom" } }).r;
    expect($(ru, "[data-testid=effect-every-shared]").textContent).toBe("Персонажи исчезают так же: настройка общая");
    act(() => root?.unmount());
    // Nothing to write (no own setting, or the same as the theme): no line.
    const same = panel({ chip: "insertIn", patch: { kind: "fade", duration_ms: 400 } }).r;
    expect(same.querySelector("[data-testid=effect-every-shared]")).toBeNull();
  });

  it("says 'now uses the game's usual one' when the own setting equalled the theme", () => {
    const { r } = panel({ note: { kind: "same", onUndo: () => {} } });
    expect($(r, "[data-testid=effect-every-note]").textContent).toContain("Now uses the game's usual entrance");
  });

  it("offers only cut and slide for a move", () => {
    const { r } = panel({ chip: "move", theme: { kind: "slide", duration_ms: 300, easing: "linear", skippable: true } });
    expect([...r.querySelectorAll("[data-testid=effect-kinds] [role=radio]")].map((k) => k.getAttribute("data-kind"))).toEqual(["none", "slide"]);
    expect($(r, "[data-testid=effect-every]").textContent).toBe("Use for every move");
  });
});
