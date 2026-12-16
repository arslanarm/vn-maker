import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { RefObject } from "react";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";
import { AssetPicker } from "../components/AssetPicker";
import { ThemeIssues } from "../components/ThemeIssues";
import { themeForEditing } from "../theme/defaults";
import { editScreensPath, editThemePath } from "../theme/themeEdit";
import { emptyScreens } from "../project/screens";
import { visualElementLabel } from "./elementLabel";
import {
  canResetPopover,
  fontRoleLabel,
  placePopoverOutside,
  popoverFields,
  resetPopoverTheme,
  sharedStyleNote,
  type PopoverField,
} from "./popoverModel";
import type { VisualElementHit, VisualElementInfo } from "./types";

const COLOR_HEX = /^#[0-9a-fA-F]{6}$/;
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

function colorInputValue(value: unknown): string {
  return typeof value === "string" && COLOR_HEX.test(value) ? value : "#000000";
}

export function VisualPopover({
  element,
  hit,
  rects,
  overlayRef,
  onClose,
  onAllSettings,
}: {
  element: VisualElementInfo;
  hit: VisualElementHit;
  rects: VisualElementHit[];
  overlayRef: RefObject<HTMLDivElement>;
  onClose: () => void;
  onAllSettings: (element: VisualElementInfo) => void;
}) {
  const { locale } = useI18n();
  const snapshot = useEditor((state) => state.snapshot);
  const updateTheme = useEditor((state) => state.updateTheme);
  const setScreens = useEditor((state) => state.setScreens);
  const beginHistoryGroup = useEditor((state) => state.beginHistoryGroup);
  const endHistoryGroup = useEditor((state) => state.endHistoryGroup);
  const rootRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const fields = useMemo(
    () => popoverFields(element, snapshot?.theme ?? null, snapshot?.screens ?? null),
    [element, snapshot?.theme, snapshot?.screens, locale],
  );
  const issues = snapshot?.issues ?? [];
  const assets = snapshot?.assets ?? [];
  const shared = sharedStyleNote(element.id, rects);
  const resetEnabled = canResetPopover(snapshot?.theme ?? null, element);
  const stageRect = stage ?? overlayRef.current?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 };
  const anchorTop = stageRect.top + hit.rect.y * stageRect.height;
  const placement = placePopoverOutside(
    stageRect,
    { width: window.innerWidth, height: window.innerHeight },
    anchorTop,
  );

  useEffect(() => {
    const node = overlayRef.current;
    if (!node) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      setStage({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [overlayRef]);

  useEffect(() => () => useEditor.getState().endHistoryGroup(), [element.id]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const body = rootRef.current?.querySelector<HTMLElement>(".visual-popover-body");
      const first = body?.querySelector<HTMLElement>(FOCUSABLE) ?? rootRef.current?.querySelector<HTMLElement>(FOCUSABLE);
      first?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [element.id]);

  function change(field: PopoverField, value: unknown) {
    const current = useEditor.getState();
    if (!current.snapshot) return;
    if (field.screens) {
      setScreens(editScreensPath(current.snapshot.screens ?? emptyScreens(), field.path, value));
      return;
    }
    const base = themeForEditing(current.snapshot.theme ?? null);
    updateTheme(editThemePath(base, field.path, value));
  }

  function reset() {
    const current = useEditor.getState();
    if (!current.snapshot) return;
    const base = themeForEditing(current.snapshot.theme ?? null);
    updateTheme(resetPopoverTheme(base, element));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const nodes = Array.from(rootRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (nodes.length === 0) {
      event.preventDefault();
      return;
    }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function renderControl(field: PopoverField) {
    const value = field.value;
    const path = field.path;
    const focusGroup = {
      onFocus: () => beginHistoryGroup(),
      onBlur: () => endHistoryGroup(),
    };
    if (field.kind === "complex") {
      return <span className="muted">{t("visual.complexField")}</span>;
    }
    if (field.kind === "color") {
      return (
        <div className="row visual-popover-color">
          <input
            type="color"
            aria-label={field.label}
            value={colorInputValue(value)}
            onChange={(event) => change(field, event.target.value)}
            {...focusGroup}
          />
          <input
            className="hex"
            aria-label={field.label}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => change(field, event.target.value || null)}
            {...focusGroup}
          />
        </div>
      );
    }
    if (field.kind === "image" || field.kind === "audio") {
      return (
        <AssetPicker
          label={field.label}
          kind={field.kind}
          assets={assets}
          value={typeof value === "string" ? value : null}
          field={path}
          allowEmpty
          onChange={(next) => change(field, next)}
        />
      );
    }
    if (field.kind === "font") {
      const options = field.options ?? ["ui", "dialogue", "name"];
      return (
        <select
          aria-label={field.label}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => change(field, event.target.value)}
          {...focusGroup}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {fontRoleLabel(option)}
            </option>
          ))}
        </select>
      );
    }
    if (field.kind === "number") {
      const numeric = typeof value === "number" ? value : 0;
      if (field.range) {
        const [min, max, step] = field.range;
        return (
          <div className="theme-slider">
            <input
              type="range"
              aria-label={field.label}
              min={min}
              max={max}
              step={step}
              value={numeric}
              onChange={(event) => change(field, Number(event.target.value))}
              {...focusGroup}
            />
            <input
              type="number"
              aria-label={`${field.label} value`}
              min={min}
              max={max}
              step={step}
              value={numeric}
              onChange={(event) => change(field, Number(event.target.value))}
              {...focusGroup}
            />
          </div>
        );
      }
      return (
        <input
          type="number"
          aria-label={field.label}
          value={numeric}
          step={Number.isInteger(numeric) ? 1 : 0.01}
          onChange={(event) => change(field, Number(event.target.value))}
          {...focusGroup}
        />
      );
    }
    if (field.kind === "boolean") {
      return (
        <input
          type="checkbox"
          aria-label={field.label}
          checked={Boolean(value)}
          onChange={(event) => change(field, event.target.checked)}
          {...focusGroup}
        />
      );
    }
    if (field.kind === "select") {
      const options = field.options ?? [];
      const current = typeof value === "string" ? value : "";
      return (
        <select
          aria-label={field.label}
          value={current}
          onChange={(event) => change(field, event.target.value)}
          {...focusGroup}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {themeWordSafe(option)}
            </option>
          ))}
        </select>
      );
    }
    const textValue = value == null ? "" : String(value);
    const optionalLabel = !field.screens && (path.endsWith(".label") || path === "window_title");
    return (
      <input
        aria-label={field.label}
        value={textValue}
        onChange={(event) => change(field, optionalLabel && event.target.value === "" ? null : event.target.value)}
        {...focusGroup}
      />
    );
  }

  return createPortal(
    <div
      ref={rootRef}
      className="visual-popover"
      role="dialog"
      aria-label={t("visual.configure")}
      data-testid="visual-popover"
      style={{
        left: placement.left,
        top: placement.top,
        width: placement.width,
        maxHeight: placement.maxHeight,
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerMove={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      <div className="visual-popover-head">
        <strong>{visualElementLabel(element)}</strong>
        <button
          type="button"
          className="icon"
          aria-label={t("visual.closePopover")}
          data-testid="visual-popover-close"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="visual-popover-body">
        {shared && (
          <p className="muted visual-shared-note" data-testid="visual-shared-note">
            {shared}
          </p>
        )}
        {fields.map((field) => (
          <div className="visual-popover-field" data-visual-field={field.path} key={field.path}>
            <span className="visual-popover-label">{field.label}</span>
            <div className="visual-popover-control">{renderControl(field)}</div>
            <ThemeIssues issues={issues} field={field.path} />
          </div>
        ))}
      </div>
      <div className="visual-popover-foot">
        <button
          type="button"
          className="small"
          data-testid="visual-all-settings"
          onClick={() => onAllSettings(element)}
        >
          {t("visual.allSettings")}
        </button>
        <button
          type="button"
          className="small"
          data-testid="visual-reset"
          disabled={!resetEnabled}
          onClick={reset}
        >
          {t("visual.resetDefault")}
        </button>
      </div>
    </div>,
    document.body,
  );
}

function themeWordSafe(value: string): string {
  return fontRoleLabel(value);
}
