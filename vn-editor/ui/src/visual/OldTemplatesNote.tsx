import { useContext, useMemo } from "react";
import { createPortal } from "react-dom";
import { useEditor } from "../store";
import type { AssetEntry } from "../api/types";
import { StageNoteSlotContext } from "../components/BannerSlot";
import { t, tp, type MessageKey } from "../i18n";
import { assetCreditsEmpty } from "../project/assetCreditsScreen";
import { themeForPlayer } from "./olderPlayer";
import { useStage } from "./stageSession";

const NO_ASSETS: AssetEntry[] = [];

/** Setting groups named before «and N more». */
const NAMED = 3;

/** The settings of these gates as they stand inside the sentence. */
export function leftOutSettings(gates: string[]): string {
  const names = gates.slice(0, NAMED).map((gate) => {
    const name = t(`preview.oldTemplates.gate.${gate}` as MessageKey);
    return name.charAt(0).toLowerCase() + name.slice(1);
  }).join(", ");
  const more = gates.length - NAMED;
  return more > 0 ? `${names} ${tp("preview.oldTemplates.more", more)}` : names;
}

/** Above the stage while the player templates are older than what the project
 * uses: how the preview differs from the game. */
export function OldTemplatesNote({ layers, projectJson, themeJson }: {
  /** Characters come to the front, as before `keep_layer`. */
  layers: boolean;
  projectJson: string;
  themeJson: string;
}) {
  const slot = useContext(StageNoteSlotContext);
  const behind = useStage((state) => state.themeGatesBehind);
  const assets = useEditor((state) => state.snapshot?.assets ?? NO_ASSETS);
  const leftOut = useMemo(
    // An asset authors page with nothing on it is in no game.
    () => themeForPlayer(themeJson, behind).left_out.filter((gate) => gate !== "asset_credits_screen" || !assetCreditsEmpty(projectJson, themeJson, true, assets)),
    [themeJson, behind, projectJson, assets],
  );
  if (!layers && leftOut.length === 0) return null;
  const why = leftOut.length === 0
    ? t("preview.oldTemplates.layers")
    : t(layers ? "preview.oldTemplates.both" : "preview.oldTemplates.theme", { settings: leftOutSettings(leftOut) });
  const note = <p className="stage-warning" role="status" data-testid="old-templates-note">{why} {t("preview.oldTemplates.install")}</p>;
  return slot ? createPortal(note, slot) : note;
}
