// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCurrentLocale } from "../i18n";
import { ScrubBar, type ScrubMode } from "./ScrubBar";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  setCurrentLocale("en");
});
const get = (r: HTMLElement, id: string) => r.querySelector(`[data-testid="${id}"]`) as HTMLElement;
function key(el: Element, name: string, shiftKey = false) {
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: name, shiftKey, bubbles: true }));
  });
}

function bar(mode: ScrubMode, extra: Partial<React.ComponentProps<typeof ScrubBar>> = {}) {
  const onSeek = vi.fn();
  const onPlay = vi.fn();
  const r = mount(<ScrubBar mode={mode} durationMs={600} timeMs={330} autoplay={false} onSeek={onSeek} onPlay={onPlay} {...extra} />);
  return { r, onSeek, onPlay };
}

describe("the scrub bar", () => {
  it("shows the time in seconds and steps through the effect from the keyboard", () => {
    const { r, onSeek } = bar("scrub");
    expect(get(r, "scrub-time").textContent).toBe("0.33 / 0.60 s");
    const track = get(r, "scrub-track");
    expect(track.getAttribute("role")).toBe("slider");
    expect(track.getAttribute("aria-valuetext")).toBe("0.33 s");
    expect(track.tabIndex).toBe(0);
    key(track, "ArrowRight");
    expect(onSeek).toHaveBeenLastCalledWith(360);
    key(track, "ArrowLeft", true);
    expect(onSeek).toHaveBeenLastCalledWith(180);
    key(track, "End");
    expect(onSeek).toHaveBeenLastCalledWith(600);
    key(track, "Home");
    expect(onSeek).toHaveBeenLastCalledWith(0);
  });

  it("greys the track of a scene change but still plays it", () => {
    const { r, onSeek, onPlay } = bar("scene");
    const track = get(r, "scrub-track");
    expect(get(r, "scrub-why").textContent).toBe("Use ▶ to watch a scene change");
    expect(track.getAttribute("aria-label")).toBe("Use ▶ to watch a scene change");
    expect(track.getAttribute("aria-disabled")).toBe("true");
    key(track, "ArrowRight");
    expect(onSeek).not.toHaveBeenCalled();
    act(() => get(r, "scrub-play").click());
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(get(r, "scrub-time")).toBeNull();
  });

  it("uses a decimal comma in Russian", () => {
    setCurrentLocale("ru");
    const { r } = bar("scrub");
    expect(get(r, "scrub-time").textContent).toBe("0,33 / 0,60 с");
    expect(get(r, "scrub-track").getAttribute("aria-valuetext")).toBe("0,33 с");
  });

  it("greys a camera move of 0 s and says how to see it move", () => {
    const { r, onPlay } = bar("instant", { durationMs: 0, timeMs: 0 });
    expect(get(r, "scrub-why").textContent).toBe("The camera jumps at once. Set a time to see it move");
    expect(get(r, "scrub-track").getAttribute("aria-disabled")).toBe("true");
    expect(get(r, "scrub-time")).toBeNull();
    act(() => get(r, "scrub-play").click());
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it("greys a scene change without an effect and says how to see one, in Russian too", () => {
    const { r, onPlay } = bar("sceneInstant", { durationMs: 0, timeMs: 0 });
    expect(get(r, "scrub-why").textContent).toBe("This scene change is instant. Pick an effect to see it");
    expect(get(r, "scrub-track").getAttribute("aria-disabled")).toBe("true");
    act(() => get(r, "scrub-play").click());
    expect(onPlay).toHaveBeenCalledTimes(1);
    setCurrentLocale("ru");
    const ru = bar("sceneInstant", { durationMs: 0, timeMs: 0 });
    expect(get(ru.r, "scrub-why").textContent).toBe("Сцена сменяется сразу. Выберите эффект, чтобы его увидеть");
  });

  it("says to set a time for a scene change with an effect at 0 s, in both languages", () => {
    const { r, onPlay } = bar("sceneSetTime", { durationMs: 0, timeMs: 0 });
    expect(get(r, "scrub-why").textContent).toBe("Set a time to see the effect");
    act(() => get(r, "scrub-play").click());
    expect(onPlay).toHaveBeenCalledTimes(1);
    setCurrentLocale("ru");
    const ru = bar("sceneSetTime", { durationMs: 0, timeMs: 0 });
    expect(get(ru.r, "scrub-why").textContent).toBe("Задайте время, чтобы увидеть эффект");
  });

  it("says why shake and filters have no scrub", () => {
    const { r } = bar("noRange");
    expect(get(r, "scrub-why").textContent).toBe("This effect has no start and end to scrub. Use ▶");
    expect((get(r, "scrub-play") as HTMLButtonElement).disabled).toBe(false);
  });

  it("greys everything on an older template, in Russian too", () => {
    setCurrentLocale("ru");
    const { r, onPlay } = bar("old");
    expect(get(r, "scrub-why").textContent).toBe("Этот предпросмотр не показывает эффект по ходу. Настройки работают");
    expect(get(r, "scrub-why").title).toBe(get(r, "scrub-why").textContent);
    const play = get(r, "scrub-play") as HTMLButtonElement;
    expect(play.disabled).toBe(true);
    act(() => play.click());
    expect(onPlay).not.toHaveBeenCalled();
  });

  it("keeps one shape in every state", () => {
    for (const mode of ["scrub", "scene", "noRange", "old"] as const) {
      const { r } = bar(mode);
      expect(get(r, "scrub-bar").dataset.mode).toBe(mode);
      expect(get(r, "scrub-play")).not.toBeNull();
      expect(get(r, "scrub-track")).not.toBeNull();
      act(() => root?.unmount());
      host?.remove();
    }
  });
});
