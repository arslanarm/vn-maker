import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { folderName, recentsToOffer } from "../project/recents";
import { useEditor } from "../store";
import { TruncatedTitle } from "./TruncatedTitle";

/** The novel's name in the top bar opens the way to another project
 * (#c5j9v4ns). Unsaved edits are asked about by the store, whoever leaves. */
export function ProjectMenu() {
  useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const title = useEditor((state) => state.snapshot?.project.meta.title ?? "");
  const folder = useEditor((state) => state.snapshot?.path);
  const path = useEditor((state) => state.path);
  const recent = useEditor((state) => state.recent);
  const recents = recentsToOffer(recent, title, [folder, path]);
  const items = () => Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const onPress = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onPress, true);
    return () => window.removeEventListener("pointerdown", onPress, true);
  }, [open]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (event.key === "Tab") return setOpen(false);
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[event.key];
    if (next === undefined && event.key !== "Escape") return;
    // The editor's own Esc and arrows must not hear these.
    event.preventDefault();
    event.nativeEvent.stopImmediatePropagation();
    if (next === undefined) {
      setOpen(false);
      buttonRef.current?.focus();
    } else {
      all[(next + all.length) % all.length]?.focus();
    }
  };
  /** The item goes away with the menu: a question asked next gives the focus back to the name. */
  const run = (action: () => void) => () => {
    setOpen(false);
    buttonRef.current?.focus();
    action();
  };
  const openFolder = async () => {
    const picked = await useEditor.getState().api.pickFolder(t("welcome.pickProjectFolder"));
    if (picked) await useEditor.getState().openPath(picked);
  };
  const item = (testId: string, label: string, action: () => void) => (
    <li role="none"><button type="button" role="menuitem" tabIndex={-1} data-testid={testId} onClick={run(action)}>{label}</button></li>
  );

  return (
    <div className="project-menu-wrap" ref={rootRef} onKeyDown={onKeyDown}>
      <div className="project-menu-title" role="heading" aria-level={1}>
        <button
          ref={buttonRef}
          type="button"
          className="project-menu-button"
          data-testid="project-menu-button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <TruncatedTitle text={title} testId="project-title" />
          <svg width="8" height="5" viewBox="0 0 8 5" aria-hidden="true"><path d="M0 0l4 5 4-5z" fill="currentColor" /></svg>
        </button>
      </div>
      {open && (
        <ul className="stage-menu project-menu" role="menu" aria-label={title} data-testid="project-menu">
          {item("project-menu-new", t("projectMenu.new"), () => void useEditor.getState().leaveToStart(true))}
          {item("project-menu-open", t("projectMenu.open"), () => void openFolder())}
          {recents.length > 0 && (
            <li role="none" className="separated">
              <ul role="group" aria-labelledby="project-menu-recent">
                <li role="presentation" id="project-menu-recent" className="project-menu-heading">{t("projectMenu.recent")}</li>
                {recents.map((entry) => (
                  <li role="none" key={entry.path}>
                    <button type="button" role="menuitem" tabIndex={-1} title={entry.path} data-testid="project-menu-recent-item" onClick={run(() => void useEditor.getState().openPath(entry.path))}>
                      <span>{entry.title}</span>
                      {entry.sameName && <span className="project-menu-folder">{folderName(entry.path)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          )}
          <li role="none" className="separated">
            <button type="button" role="menuitem" tabIndex={-1} data-testid="project-menu-start" onClick={run(() => void useEditor.getState().leaveToStart())}>{t("projectMenu.start")}</button>
          </li>
        </ul>
      )}
    </div>
  );
}
