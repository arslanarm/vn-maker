// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetThumb, ControlRow, decimalText, DraggableNumber, FreePlacePad, HintLine, InsetSides, NinePointPad, PaceCurves, parseDecimal, Segments, SliderNumber, Stepper, Swatch, Switch, TimeSlider, typedColour } from "./controls";
import { getLocale, setCurrentLocale } from "../i18n";
import { ControlsSheet } from "./ControlsSheet";
import { assetKind } from "./SettingsPanels";
import { useState } from "react";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null; let host: HTMLDivElement | null = null;
function mount(node: React.ReactNode) { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); act(() => root!.render(node)); return host; }
function input(el: Element, value: string) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; act(() => { set.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); }); }
function click(el: Element) { act(() => (el as HTMLElement).click()); }
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });
const byLabel = (r: HTMLElement, label: string) => r.querySelector(`[aria-label="${label}"]`)!;

describe("v2 shared controls", () => {
  it("classifies missing hover images as images, not audio", () => {
    expect(assetKind({ path: "hotspots.hover_image" })).toBe("image");
    expect(assetKind({ path: "menus.button.hover.image" })).toBe("image");
    expect(assetKind({ path: "menus.button.sounds.hover" })).toBe("audio");
    expect(assetKind({ path: "extras.jukebox.tracks[].asset" })).toBe("audio");
  });
  it("slider clamps value and syncs number input", () => {
    const onChange = vi.fn();
    const r = mount(<SliderNumber label="Size" value={18} min={8} max={120} onChange={onChange} />);
    input(byLabel(r, "Size"), "44"); expect(onChange).toHaveBeenLastCalledWith(44);
    const value = byLabel(r, "Size value") as HTMLInputElement;
    input(value, "999"); expect(onChange).toHaveBeenLastCalledWith(44);
    act(() => value.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(onChange).toHaveBeenLastCalledWith(120);
  });
  it("draggable number steps with arrows and shift", () => {
    const onChange = vi.fn();
    const r = mount(<DraggableNumber label="Gap" value={8} min={0} max={60} onChange={onChange} />);
    const e = byLabel(r, "Gap");
    act(() => e.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))); expect(onChange).toHaveBeenLastCalledWith(9);
    act(() => e.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true }))); expect(onChange).toHaveBeenLastCalledWith(0);
  });
  it("stepper respects bounds", () => {
    const onChange = vi.fn();
    const r = mount(<Stepper label="Width" value={0} min={0} max={2} onChange={onChange} />);
    expect((byLabel(r, "Width decrease") as HTMLButtonElement).disabled).toBe(true);
    click(byLabel(r, "Width increase")); expect(onChange).toHaveBeenCalledWith(1);
  });
  it("segments use radio semantics and arrow keys", () => {
    const onChange = vi.fn();
    const r = mount(<Segments label="Align" value="left" options={[{ value: "left", label: "Left" }, { value: "center", label: "Center" }]} onChange={onChange} />);
    const left = r.querySelector('[role="radio"]')!; expect(left.getAttribute("aria-checked")).toBe("true");
    act(() => left.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))); expect(onChange).toHaveBeenCalledWith("center");
  });
  it("switch exposes role and toggles", () => {
    const onChange = vi.fn(); const r = mount(<Switch label="Shadow" checked={false} onChange={onChange} />);
    click(byLabel(r, "Shadow")); expect(onChange).toHaveBeenCalledWith(true);
  });
  it("nine-point pad selects an anchor", () => {
    const onChange = vi.fn(); const r = mount(<NinePointPad label="Anchor" value="center" onChange={onChange} />);
    expect(r.querySelectorAll("button")).toHaveLength(9);
    click(byLabel(r, "Anchor top-left")); expect(onChange).toHaveBeenCalledWith("top-left");
  });
  it("free-place pad clamps percentages", () => {
    const onChange = vi.fn(); const r = mount(<FreePlacePad label="Position" value={{ x: 50, y: 50 }} onChange={onChange} />);
    const x = byLabel(r, "Position X"); input(x, "120"); act(() => x.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))); expect(onChange).toHaveBeenCalledWith({ x: 100, y: 50 });
    const y = byLabel(r, "Position Y"); input(y, "12.34"); act(() => y.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))); expect(onChange).toHaveBeenCalledWith({ x: 50, y: 12.3 });
  });
  it("inset sides edit all four values independently", () => {
    const onChange = vi.fn(); const r = mount(<InsetSides label="Inset" value={{ top: 8, right: 12, bottom: 8, left: 12 }} onChange={onChange} />);
    const l = byLabel(r, "Inset left"); input(l, "20"); act(() => l.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))); expect(onChange).toHaveBeenCalledWith({ top: 8, right: 12, bottom: 8, left: 20 });
    const t = byLabel(r, "Inset top"); input(t, "-4"); act(() => t.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))); expect(onChange).toHaveBeenCalledWith({ top: 0, right: 12, bottom: 8, left: 12 });
  });
  it("asset thumbnail opens and accepts a drop", () => {
    const onOpen = vi.fn(); const onDrop = vi.fn(); const r = mount(<AssetThumb label="Frame" name="old.png" onOpen={onOpen} onDrop={onDrop} />);
    const b = r.querySelector("button")!; click(b); expect(onOpen).toHaveBeenCalled();
    act(() => b.dispatchEvent(Object.assign(new Event("drop", { bubbles: true }), { dataTransfer: { files: [{ name: "new.png" }] } }))); expect(onDrop).toHaveBeenCalled();
  });
  it("time slider and pace curves report values", () => {
    const onTime = vi.fn(); const onPace = vi.fn();
    const r = mount(<><TimeSlider label="Duration" value={0.4} max={2} onChange={onTime} /><PaceCurves label="Motion" value="smooth" onChange={onPace} /></>);
    const d = byLabel(r, "Duration value"); input(d, "1.5"); act(() => d.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))); expect(onTime).toHaveBeenLastCalledWith(1.5);
    click(byLabel(r, "Motion Slow end")); expect(onPace).toHaveBeenCalledWith("slow-end");
  });
  it("a decimal is read with a comma or a dot in either language, and written the language's way", () => {
    expect(parseDecimal("0,6", 1)).toBe(0.6);
    expect(parseDecimal("0.6", 1)).toBe(0.6);
    expect(parseDecimal(" 1,25 ", 0)).toBe(1.25);
    expect(parseDecimal("", 0.4)).toBe(0.4);
    expect(parseDecimal("1,2.3", 0.4)).toBe(0.4);
    expect(parseDecimal("abc", 0.4)).toBe(0.4);
    expect(decimalText(0.6, true)).toBe("0,6");
    expect(decimalText(0.6, false)).toBe("0.6");
    expect(decimalText(2, true)).toBe("2");
  });
  it("«Время» shows and takes a decimal comma in Russian and a dot in English (both parse in both)", () => {
    const before = getLocale();
    try {
      for (const [lang, shown] of [["ru", "0,4"], ["en", "0.4"]] as const) {
        setCurrentLocale(lang);
        const onTime = vi.fn();
        const r = mount(<TimeSlider label="Time" value={0.4} max={2} onChange={onTime} />);
        const field = byLabel(r, `Time ${lang === "ru" ? "значение" : "value"}`) as HTMLInputElement;
        expect(field.value).toBe(shown);
        expect(field.inputMode).toBe("decimal");
        for (const typed of ["0,6", "0.6"]) {
          input(field, typed); act(() => field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
          expect(onTime).toHaveBeenLastCalledWith(0.6);
        }
        act(() => root?.unmount()); root = null; host?.remove(); host = null;
      }
    } finally {
      setCurrentLocale(before);
    }
  });
  it("swatch palette and row reset work", () => {
    const onReset = vi.fn();
    function Demo() { const [c, setC] = useState("#5bb6ff"); return <ControlRow label="Colour" changed={c !== "#5bb6ff"} scope="here" onReset={() => { onReset(); setC("#5bb6ff"); }}><Swatch label="Colour" value={c} palette={["#ff0000"]} onChange={setC} /></ControlRow>; }
    const r = mount(<Demo />);
    click(byLabel(r, "Colour #ff0000")); click(byLabel(r, "Reset")); expect(onReset).toHaveBeenCalled();
  });
  it("control row emits hints", () => {
    const onHint = vi.fn(); const hint = { title: "Size", text: "Help text" };
    const r = mount(<><ControlRow label="Size" hint={hint} onHint={onHint}><span /></ControlRow><HintLine /></>);
    const row = r.querySelector(".v2-row")!;
    act(() => row.dispatchEvent(new FocusEvent("focusin", { bubbles: true }))); expect(onHint).toHaveBeenCalledWith(hint);
    expect(r.querySelector(".v2-hint-line")!.textContent).toContain("Help text");
  });
  it("Escape cancels a typed number without committing", () => {
    const onChange = vi.fn();
    const r = mount(<SliderNumber label="Size" value={18} min={8} max={120} onChange={onChange} />);
    const value = byLabel(r, "Size value") as HTMLInputElement;
    value.focus();
    input(value, "99");
    act(() => value.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(onChange).not.toHaveBeenCalled();
    expect(value.value).toBe("18");
  });
  it("renders the full control sheet with hint line", () => {
    const r = mount(<><ControlsSheet /><HintLine /></>);
    expect(r.querySelectorAll(".v2-demo")).toHaveLength(14);
    expect(r.querySelector(".v2-hint-line")).toBeTruthy();
  });
});

describe("a colour typed as a code", () => {
  it("takes #rrggbb and #rgb, with or without the sign, and nothing else", () => {
    expect(["#A1B2C3", " a1b2c3 ", "#abc", "red", "#abcd", ""].map(typedColour)).toEqual(["#a1b2c3", "#a1b2c3", "#aabbcc", null, null, null]);
  });
});
