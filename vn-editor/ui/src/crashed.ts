// The page the editor's window shows after several crashes in a row
// (#sjvrjnkk, src-tauri/src/page_crash.rs). It holds nothing that may have
// crashed the editor: no React, no wasm, no preview.
import { getLocale, t } from "./i18n";
import "./styles.css";

const inTauri = "__TAURI_INTERNALS__" in window;

async function call(command: string, otherwise: () => void) {
  if (!inTauri) return otherwise();
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke(command);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...children: Node[]) {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
}

document.documentElement.lang = getLocale();
const restart = element("button", {
  type: "button",
  className: "primary",
  textContent: t("crashed.restart"),
  onclick: () => void call("window_restart", () => location.replace("/")),
});
const close = element("button", {
  type: "button",
  textContent: t("crashed.close"),
  onclick: () => void call("editor_close", () => window.close()),
});
const panel = element(
  "div",
  { className: "panel form recovery-panel" },
  element("h2", { id: "crashed-title", textContent: t("crashed.title") }),
  element("p", { id: "crashed-text", textContent: t("crashed.text") }),
  element("div", { className: "actions recovery-actions" }, restart, close),
);
const dialog = element("div", { className: "modal recovery-modal" }, panel);
dialog.setAttribute("role", "alertdialog");
dialog.setAttribute("aria-modal", "true");
dialog.setAttribute("aria-labelledby", "crashed-title");
dialog.setAttribute("aria-describedby", "crashed-text");
document.body.append(dialog);
restart.focus();
