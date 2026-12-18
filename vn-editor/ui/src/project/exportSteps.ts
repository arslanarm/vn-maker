import { t, type MessageKey } from "../i18n";

/** The progress lines vn-export sends (plain English), each mapped to the
 * editor's own first-person step. */
const STEPS: Record<string, MessageKey> = {
  "Reading the project": "export.step.read",
  "Checking the story": "export.step.check",
  "Packing animations": "export.step.animations",
  "Packing the game bundle": "export.step.bundle",
  "Export finished": "export.step.finished",
};

/** `ExportTarget::display_name` in vn-export → the step's target word. */
const TARGETS: Record<string, MessageKey> = {
  Linux: "export.step.target.linux",
  Windows: "export.step.target.windows",
  web: "export.step.target.web",
  macOS: "export.step.target.macos",
};

/** One export progress line in the current locale. Unknown lines (a newer
 * exporter, template builds) are shown as they came. */
export function exportStepText(message: string): string {
  const key = STEPS[message];
  if (key) return t(key);
  const write = /^Writing the (.+) build$/.exec(message);
  if (write) {
    const target = TARGETS[write[1]];
    return t("export.step.write", { target: target ? t(target) : write[1] });
  }
  return message;
}

/** A file size in the editor's locale: "3.2 MB" / "3,2 МБ" (decimal units). */
export function formatFileSize(bytes: number, locale: "en" | "ru"): string {
  const units = locale === "ru" ? ["Б", "КБ", "МБ", "ГБ"] : ["B", "kB", "MB", "GB"];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const number = new Intl.NumberFormat(locale === "ru" ? "ru-RU" : "en-US", {
    maximumFractionDigits: unit === 0 ? 0 : 1,
    minimumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
  return `${number} ${units[unit]}`;
}
