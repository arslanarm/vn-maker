// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askConfirm, askSave } from "../confirm";
import { useEditor } from "../store";
import { ConfirmDialog } from "./ConfirmDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const QUESTION = { title: "Delete the scene?", message: "Used by:\n\nMorning", action: "Delete scene", danger: true };
let root: Root;
let host: HTMLDivElement;
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const key = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => { (document.activeElement ?? document.body).dispatchEvent(event); });
  return event;
};
/** Boxed: a promise returned from an async function would be waited for. */
const open = async () => {
  let asked!: Promise<boolean>;
  await act(async () => { asked = askConfirm(QUESTION); });
  return { asked };
};

beforeEach(() => {
  host = document.createElement("div");
  host.innerHTML = '<div class="shell"><button id="from">x</button></div><div id="app"></div>';
  document.body.appendChild(host);
  root = createRoot(host.querySelector("#app")!);
  act(() => root.render(<ConfirmDialog />));
  host.querySelector<HTMLElement>("#from")!.focus();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("ConfirmDialog", () => {
  it("waits, and only the action's button agrees", async () => {
    const { asked } = await open();
    const settled = vi.fn();
    void asked.then(settled);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    expect(byId("confirm-accept")!.textContent).toBe("Delete scene");
    act(() => byId("confirm-accept")!.click());
    expect(await asked).toBe(true);
    expect(byId("confirm-dialog")).toBeNull();
  });

  it("asks about unsaved edits with three answers, Cancel first in focus", async () => {
    for (const [id, expected] of [["confirm-accept", "save"], ["confirm-other", "discard"], ["confirm-cancel", "cancel"]] as const) {
      let asked!: ReturnType<typeof askSave>;
      await act(async () => { asked = askSave("Rooftop"); });
      expect(document.querySelector("#confirm-title")!.textContent).toBe("Save changes to “Rooftop”?");
      expect(Array.from(document.querySelectorAll(".confirm-actions button"), (button) => button.textContent)).toEqual(["Save", "Don't save", "Cancel"]);
      expect(document.activeElement).toBe(byId("confirm-cancel"));
      act(() => byId(id)!.click());
      expect(await asked).toBe(expected);
    }
  });

  it("Cancel and Esc say no and give the focus back", async () => {
    for (const no of [() => act(() => byId("confirm-cancel")!.click()), () => void key({ key: "Escape" })]) {
      const { asked } = await open();
      expect(document.activeElement).toBe(byId("confirm-cancel"));
      expect(host.querySelector(".shell")!.hasAttribute("inert")).toBe(true);
      no();
      expect(await asked).toBe(false);
      expect(host.querySelector(".shell")!.hasAttribute("inert")).toBe(false);
      expect(document.activeElement!.id).toBe("from");
    }
  });

  it("keeps the editor's shortcuts away while it is open, Tab stays inside", async () => {
    const shell = vi.fn();
    window.addEventListener("keydown", shell, true);
    const { asked } = await open();
    expect(key({ key: "z", ctrlKey: true }).defaultPrevented).toBe(true);
    key({ key: "Escape" });
    expect(await asked).toBe(false);
    expect(shell).not.toHaveBeenCalled();

    const again = await open();
    key({ key: "Tab" });
    expect(document.activeElement).toBe(byId("confirm-accept"));
    key({ key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(byId("confirm-cancel"));
    key({ key: "Escape" });
    await again.asked;
    key({ key: "z", ctrlKey: true });
    expect(shell).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", shell, true);
  });

  it("another project or a second question answers the first with no", async () => {
    const first = await open();
    const second = await open();
    expect(await first.asked).toBe(false);
    act(() => useEditor.setState({ path: "/another" }));
    expect(await second.asked).toBe(false);
    expect(byId("confirm-dialog")).toBeNull();
  });
});
