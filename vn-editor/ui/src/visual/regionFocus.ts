/** Finding and focusing the parts of the window named in keyboardRegions. */
import { REGION_ORDER, type Region } from "./keyboardRegions";
import { revealOnStage } from "./pageScroll";

const REGION_SELECTOR: Record<Region, string> = {
  stage: ".v2-stage",
  strip: ".v2-strip",
  panel: ".v2-panel",
  top: ".topbar",
};

const FOCUSABLE = [
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "a[href]",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function shown(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && !element.closest("[hidden], [inert]");
}

export function regionElement(region: Region): HTMLElement | null {
  return document.querySelector<HTMLElement>(REGION_SELECTOR[region]);
}

export function regionOf(node: EventTarget | Element | null): Region | null {
  if (!(node instanceof Element)) return null;
  for (const region of REGION_ORDER) {
    if (node.closest(REGION_SELECTOR[region])) return region;
  }
  return null;
}

export function presentRegions(): Region[] {
  return REGION_ORDER.filter((region) => {
    const element = regionElement(region);
    return element !== null && shown(element) && firstFocusable(element) !== null;
  });
}

export function focusables(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shown);
}

export function firstFocusable(root: Element): HTMLElement | null {
  return focusables(root)[0] ?? null;
}

/** The selected thing on the story stage, or the stage itself. */
export function focusStage(selectedId: string | null): boolean {
  const stage = regionElement("stage");
  if (!stage) return false;
  const item = selectedId
    ? stage.querySelector<HTMLElement>(`[data-stage-item="${CSS.escape(selectedId)}"]`)
    : null;
  const target = item ?? stage.querySelector<HTMLElement>("[data-testid=story-stage]") ?? firstFocusable(stage);
  target?.focus({ preventScroll: true });
  if (target) revealOnStage(target);
  return Boolean(target);
}

/** The panel's settings for the selected thing, else its first control. */
function panelEntry(panel: Element): HTMLElement | null {
  const own = panel.querySelector<HTMLElement>(
    ":is([data-testid=stage-inspector], .stage-theme) :is(input, select, textarea, button:not([data-testid=stage-back]))",
  );
  return own && shown(own) ? own : firstFocusable(panel);
}

export function focusPanel(): boolean {
  const panel = regionElement("panel");
  const target = panel ? panelEntry(panel) : null;
  target?.focus();
  return Boolean(target);
}

/** The current card in the strip, else its first control. */
function focusStrip(): boolean {
  const strip = regionElement("strip");
  if (!strip) return false;
  const current = strip.querySelector<HTMLElement>(":is([aria-current=true], [aria-pressed=true], .active, .selected):is(button, a[href], [tabindex]:not([tabindex='-1']))");
  const target = current && shown(current) ? current : firstFocusable(strip);
  target?.focus();
  return Boolean(target);
}

export function focusRegion(region: Region, selectedId: string | null): boolean {
  if (region === "stage") return focusStage(selectedId);
  if (region === "panel") return focusPanel();
  if (region === "strip") return focusStrip();
  const top = regionElement("top");
  const target = top ? firstFocusable(top) : null;
  target?.focus();
  return Boolean(target);
}

/** Is this where Tab from the stage lands in the panel, or the panel's first
 * control? Shift+Tab there goes back to the stage. */
export function isFirstInPanel(node: EventTarget | null): boolean {
  const panel = regionElement("panel");
  if (!panel || !(node instanceof HTMLElement)) return false;
  return firstFocusable(panel) === node || panelEntry(panel) === node;
}
