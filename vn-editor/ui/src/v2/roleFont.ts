import { withRoleFont, type ThemeFontRole } from "../project/fontLicence";
import { useEditor } from "../store";
import { themeNow } from "../theme/editNow";

/** Gives a role a font with its licence in an Undo step of its own. */
export function setRoleFont(role: ThemeFontRole, font: { path: string; license: string } | null): void {
  const editor = useEditor.getState();
  if (!editor.snapshot) return;
  editor.endHistoryGroup();
  editor.updateTheme(withRoleFont(themeNow(editor.snapshot.theme, {}), role, font));
  editor.endHistoryGroup();
}
