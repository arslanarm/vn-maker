// The page the editor's window shows after several crashes in a row
// (#sjvrjnkk, src-tauri/src/page_crash.rs). It holds nothing that may have
// crashed the editor: no React, no wasm, no preview.
import { getLocale, t } from "./i18n";
import "./v2/tokens.css";
import "./styles.css";

// The host says so in the address when a recovery copy is there.
const kept = new URLSearchParams(location.search).get("edits") === "kept";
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
document.documentElement.style.background = "var(--v2-well)";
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
  { className: "panel confirm-dialog" },
  element("h3", { id: "crashed-title", textContent: t("crashed.title") }),
  element("p", { id: "crashed-text", textContent: t(kept ? "crashed.text.kept" : "crashed.text") }),
  element("div", { className: "confirm-actions" }, restart, close),
);
panel.setAttribute("role", "alertdialog");
panel.setAttribute("aria-modal", "true");
panel.setAttribute("aria-labelledby", "crashed-title");
panel.setAttribute("aria-describedby", "crashed-text");
document.body.append(element("div", { className: "modal confirm-modal" }, panel));
restart.focus();
