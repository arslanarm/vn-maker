/** More expressions for the character in the panel: the other pictures of the
 * file it was made from, and "+ Expression" for any picture. */
import { expressionLabel } from "../scene/expressionLabel";
import { assetDisplayName } from "../project/assetNames";
import { useEffect, useRef, useState } from "react";
import { AssetPicker, AssetThumb } from "../components/AssetPicker";
import { t, tp } from "../i18n";
import { useEditor } from "../store";
import { cleanAssetName } from "../scene/moments";
import { expressionFromFile } from "./pictureUse";
import { addExpressions, currentMoment, useStage } from "./stageSession";

const thumb = (path: string) => ({ path, kind: path.endsWith(".anim.json") ? ("animation" as const) : ("image" as const), bytes: 0 });

/** The offer goes when another character or another moment is selected; a
 * click on the background or another tab of the editor keeps it. */
export function useOfferLife(character: string | null, sceneId: string, stepIndex: number) {
  const offer = useStage((state) => state.offer);
  const gone = useEditor((state) => Boolean(offer && !state.snapshot?.project.characters[offer.character]));
  useEffect(() => {
    if (!offer) return;
    if (gone || (character && character !== offer.character) || sceneId !== offer.sceneId || currentMoment() !== offer.moment) {
      useStage.setState({ offer: null });
    }
  }, [offer, gone, character, sceneId, stepIndex]);
}

/** "More pictures for Mira": tick the ones to add as expressions. */
export function MorePictures({ character, name }: { character: string; name: string }) {
  const offer = useStage((state) => (state.offer?.character === character ? state.offer : null));
  const expressions = useEditor((state) => state.snapshot?.project.characters[character]?.expressions);
  const [unticked, setUnticked] = useState<string[]>([]);
  const worn = Object.values(expressions ?? {});
  const pictures = offer?.pictures.filter(({ asset }) => !worn.includes(asset)) ?? [];
  if (pictures.length === 0) return null;
  const ticked = pictures.filter(({ asset }) => !unticked.includes(asset));
  const title = t("stage.morePictures", { name });
  const close = () => useStage.setState({ offer: null });
  return (
    <div className="stage-more-pictures" role="group" aria-label={title} data-testid="stage-more-pictures">
      <strong>{title}</strong>
      <div className="stage-more-list">
        {pictures.map(({ asset, expression }) => (
          <label key={asset} title={assetDisplayName(asset)}>
            <AssetThumb asset={thumb(asset)} lazy />
            <span>
              <input
                type="checkbox"
                checked={!unticked.includes(asset)}
                onChange={(event) => setUnticked(event.target.checked ? unticked.filter((path) => path !== asset) : [...unticked, asset])}
              />
              <span>{expressionLabel(expression)}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="stage-more-actions">
        <button
          type="button"
          className="small primary"
          disabled={ticked.length === 0}
          onClick={() => {
            addExpressions(character, ticked);
            close();
          }}
        >
          {tp("stage.addExpressions", ticked.length)}
        </button>
        <button type="button" className="small" onClick={close}>{t("stage.notNow")}</button>
      </div>
    </div>
  );
}

/** "+ Expression": the Library's picture picker, then the expression's name,
 * filled in from the file name. */
export function AddExpression({ character }: { character: string }) {
  const assets = useEditor((state) => state.snapshot?.assets ?? null);
  const [picked, setPicked] = useState<{ asset: string; name: string } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const asset = picked?.asset;
  useEffect(() => {
    if (!asset) return;
    field.current?.focus();
    field.current?.select();
  }, [asset]);
  if (!assets) return null;
  const add = () => {
    if (!picked?.name.trim()) return;
    addExpressions(character, [{ asset: picked.asset, expression: picked.name }]);
    setPicked(null);
  };
  if (picked) {
    return (
      <div className="stage-new-expression" data-testid="stage-new-expression">
        <AssetThumb asset={thumb(picked.asset)} />
        <input
          ref={field}
          className="v2-field"
          aria-label={t("characters.newExpressionName")}
          value={picked.name}
          onChange={(event) => setPicked({ ...picked, name: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setPicked(null);
            }
          }}
        />
        <button type="button" className="small primary" disabled={!picked.name.trim()} onClick={add}>{t("common.add")}</button>
        <button type="button" className="small" onClick={() => setPicked(null)}>{t("common.cancel")}</button>
      </div>
    );
  }
  return (
    <AssetPicker
      label={t("characters.newExpressionImage")}
      kind="image"
      assets={assets}
      value={null}
      onChange={(path) => { if (path) setPicked({ asset: path, name: expressionFromFile(path, useEditor.getState().snapshot?.assets ?? assets, cleanAssetName(path)) }); }}
      trigger={(open) => (
        <button type="button" className="small stage-add-expression" onClick={open} data-testid="stage-add-expression">
          {t("stage.addExpression")}
        </button>
      )}
    />
  );
}
