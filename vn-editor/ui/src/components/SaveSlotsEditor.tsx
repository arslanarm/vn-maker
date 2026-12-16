import type { AssetEntry } from "../api/types";
import type { Issue } from "../gen/Issue";
import { t } from "../i18n";
import { defaultAt, type Theme } from "../theme/defaults";
import {
  SAVE_PAGE_INCLUDE,
  resetSaveSlots,
  saveSlotEstimate,
  saveSlotsForEditing,
  updateSaveSlots,
  type SaveSlotsLike,
} from "../theme/designMapping";
import { AssetPicker } from "./AssetPicker";
import { ThemeIssues } from "./ThemeIssues";

const SLICE_SIDES = ["left", "right", "top", "bottom"] as const;

function ColorField({
  label,
  value,
  field,
  onChange,
}: {
  label: string;
  value: unknown;
  field?: string;
  onChange: (value: string) => void;
}) {
  const text = String(value ?? "#000000");
  const hex = /^#[0-9a-fA-F]{6}$/.test(text) ? text : "#000000";
  return (
    <label className="theme-field" data-theme-path={field}>
      <span>{label}</span>
      <div className="theme-control">
        <input type="color" value={hex} onChange={(event) => onChange(event.target.value)} />
        <input value={text} onChange={(event) => onChange(event.target.value)} />
      </div>
    </label>
  );
}

function SliceEditor({
  label,
  slice,
  onChange,
}: {
  label: string;
  slice: Record<string, any> | undefined;
  onChange: (next: Record<string, any>) => void;
}) {
  const value = slice ?? { left: 0, right: 0, top: 0, bottom: 0, scale: 1 };
  return (
    <div className="theme-slice design-slice" data-design-slice={label}>
      <span className="muted">{label}</span>
      {SLICE_SIDES.map((side) => (
        <label key={side} className="theme-axis">
          <span>{t(`design.slice.${side}` as Parameters<typeof t>[0])}</span>
          <input
            type="number"
            min={0}
            value={Number(value[side] ?? 0)}
            onChange={(event) =>
              onChange({ ...value, [side]: Math.max(0, Number(event.target.value) || 0) })
            }
          />
        </label>
      ))}
      <label className="theme-axis">
        <span>{t("design.slice.scale")}</span>
        <input
          type="number"
          min={0.1}
          step={0.1}
          value={Number(value.scale ?? 1)}
          onChange={(event) =>
            onChange({ ...value, scale: Math.max(0.1, Number(event.target.value) || 1) })
          }
        />
      </label>
    </div>
  );
}

export function SaveSlotsEditor({
  theme,
  assets,
  issues,
  onChange,
  onPreview,
}: {
  theme: Theme;
  assets: AssetEntry[];
  issues: Issue[];
  onChange: (path: string, value: unknown) => void;
  onPreview: () => void;
}) {
  const slots = saveSlotsForEditing(theme);
  const estimate = saveSlotEstimate(slots);
  const card = slots.card ?? {};
  const thumb = card.thumb ?? {};
  const pages = slots.pages ?? ({} as SaveSlotsLike["pages"]);

  const setSlots = (next: SaveSlotsLike) => {
    onChange("save_slots", next);
    onPreview();
  };
  const update = (fn: (current: SaveSlotsLike) => SaveSlotsLike) => {
    const next = updateSaveSlots(theme, fn);
    setSlots(saveSlotsForEditing(next));
  };
  const setCard = (patch: Record<string, any>) =>
    update((current) => ({ ...current, card: { ...current.card, ...patch } }));
  const setThumb = (patch: Record<string, any>) =>
    setCard({ thumb: { ...thumb, ...patch } });
  const setPages = (patch: Record<string, any>) =>
    update((current) => ({ ...current, pages: { ...current.pages, ...patch } }));

  return (
    <div className="theme-subgroup design-block" data-design-block="save-slots">
      <div className="row spread">
        <span className="theme-subtitle">{t("design.save.title")}</span>
        <button
          type="button"
          className="small"
          data-design-action="reset-save-slots"
          onClick={() => {
            resetSaveSlots(theme);
            onChange("save_slots", defaultAt("save_slots"));
            onPreview();
          }}
        >
          {t("design.save.reset")}
        </button>
      </div>
      <ThemeIssues issues={issues} field="save_slots" />

      <div className="design-grid">
        <label className="theme-field" data-theme-path="save_slots.thumbnail">
          <span>{t("design.save.thumbnail")}</span>
          <select
            value={slots.thumbnail}
            data-save-field="thumbnail"
            onChange={(event) =>
              update((current) => ({ ...current, thumbnail: event.target.value as SaveSlotsLike["thumbnail"] }))
            }
          >
            <option value="off">{t("design.save.thumbnail.off")}</option>
            <option value="small">{t("design.save.thumbnail.small")}</option>
            <option value="large">{t("design.save.thumbnail.large")}</option>
          </select>
        </label>
        <label className="theme-field">
          <span>{t("design.save.layout")}</span>
          <select
            value={slots.layout}
            onChange={(event) =>
              update((current) => ({ ...current, layout: event.target.value as SaveSlotsLike["layout"] }))
            }
          >
            <option value="list">{t("design.save.layout.list")}</option>
            <option value="grid">{t("design.save.layout.grid")}</option>
          </select>
        </label>
        <label className="theme-field">
          <span>{t("design.save.columns")}</span>
          <input
            type="number"
            min={1}
            max={3}
            value={slots.columns}
            data-save-field="columns"
            onChange={(event) =>
              update((current) => ({
                ...current,
                columns: Math.min(3, Math.max(1, Number(event.target.value) || 1)),
              }))
            }
          />
        </label>
        <label className="theme-field">
          <span>{t("design.save.rows")}</span>
          <input
            type="number"
            min={1}
            max={6}
            value={slots.rows}
            data-save-field="rows"
            onChange={(event) =>
              update((current) => ({
                ...current,
                rows: Math.min(6, Math.max(1, Number(event.target.value) || 1)),
              }))
            }
          />
        </label>
      </div>

      <div className="design-subblock">
        <strong>{t("design.save.pages")}</strong>
        <div className="design-grid">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={Boolean(pages.enabled)}
              data-save-field="pages-enabled"
              onChange={(event) => setPages({ enabled: event.target.checked })}
            />
            {t("design.save.pagesEnabled")}
          </label>
          <label className="theme-field">
            <span>{t("design.save.manualPages")}</span>
            <input
              type="number"
              min={1}
              max={10}
              value={pages.manual_pages}
              data-save-field="manual-pages"
              onChange={(event) =>
                setPages({
                  manual_pages: Math.min(10, Math.max(1, Number(event.target.value) || 1)),
                })
              }
            />
          </label>
          <label className="theme-field">
            <span>{t("design.save.pageArrows")}</span>
            <select
              value={pages.page_arrows?.variant ?? "text"}
              data-save-field="page-arrows"
              onChange={(event) =>
                setPages({
                  page_arrows: { ...(pages.page_arrows ?? {}), variant: event.target.value },
                })
              }
            >
              <option value="box">{t("design.save.variant.box")}</option>
              <option value="text">{t("design.save.variant.text")}</option>
              <option value="image">{t("design.save.variant.image")}</option>
            </select>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={pages.show_page_labels !== false}
              data-save-field="show-labels"
              onChange={(event) => setPages({ show_page_labels: event.target.checked })}
            />
            {t("design.save.showLabels")}
          </label>
        </div>
        <div className="row">
          <span className="muted">{t("design.save.include")}</span>
          {SAVE_PAGE_INCLUDE.map((kind) => (
            <label key={kind} className="checkbox">
              <input
                type="checkbox"
                checked={(pages.include ?? []).includes(kind)}
                onChange={(event) =>
                  setPages({
                    include: event.target.checked
                      ? [...(pages.include ?? []), kind]
                      : (pages.include ?? []).filter((item: string) => item !== kind),
                  })
                }
              />
              {t(`design.save.include.${kind}` as Parameters<typeof t>[0])}
            </label>
          ))}
        </div>
        <p
          className={estimate.manualSlots > estimate.slotLimit ? "error-text" : "muted"}
          data-testid="save-storage-estimate"
        >
          {t("design.save.stats", {
            slots: estimate.manualSlots,
            limit: estimate.slotLimit,
            mb: estimate.estimateMB.toFixed(2),
          })}
        </p>
        {estimate.manualSlots > estimate.slotLimit && (
          <p className="error-text" role="alert">
            {t("design.save.limitExceeded", {
              slots: estimate.manualSlots,
              limit: estimate.slotLimit,
            })}
          </p>
        )}
      </div>

      <div className="design-subblock">
        <strong>{t("design.save.gridLayout")}</strong>
        <div className="design-grid">
          <label className="theme-field">
            <span>{t("design.save.gridColumns")}</span>
            <input
              type="number"
              min={1}
              value={Number(slots.grid?.columns ?? 2)}
              onChange={(event) =>
                update((current) => ({
                  ...current,
                  grid: { ...current.grid, columns: Math.max(1, Number(event.target.value) || 1) },
                }))
              }
            />
          </label>
          <label className="theme-field">
            <span>{t("design.save.gridRows")}</span>
            <input
              type="number"
              min={1}
              value={Number(slots.grid?.rows ?? 3)}
              onChange={(event) =>
                update((current) => ({
                  ...current,
                  grid: { ...current.grid, rows: Math.max(1, Number(event.target.value) || 1) },
                }))
              }
            />
          </label>
          <label className="theme-field">
            <span>{t("design.save.gapX")}</span>
            <input
              type="number"
              min={0}
              value={Number(slots.grid?.gap_x ?? 0)}
              onChange={(event) =>
                update((current) => ({
                  ...current,
                  grid: { ...current.grid, gap_x: Math.max(0, Number(event.target.value) || 0) },
                }))
              }
            />
          </label>
          <label className="theme-field">
            <span>{t("design.save.gapY")}</span>
            <input
              type="number"
              min={0}
              value={Number(slots.grid?.gap_y ?? 0)}
              onChange={(event) =>
                update((current) => ({
                  ...current,
                  grid: { ...current.grid, gap_y: Math.max(0, Number(event.target.value) || 0) },
                }))
              }
            />
          </label>
          <label className="theme-field">
            <span>{t("design.save.gridAlign")}</span>
            <select
              value={slots.grid?.align ?? "center"}
              onChange={(event) =>
                update((current) => ({
                  ...current,
                  grid: { ...current.grid, align: event.target.value as SaveSlotsLike["grid"]["align"] },
                }))
              }
            >
              <option value="left">{t("design.save.align.left")}</option>
              <option value="center">{t("design.save.align.center")}</option>
              <option value="right">{t("design.save.align.right")}</option>
            </select>
          </label>
        </div>
      </div>

      <div className="design-subblock">
        <strong>{t("design.save.card")}</strong>
        <div className="design-grid">
          <ColorField
            label={t("design.save.cardBackground")}
            value={card.background}
            field="save_slots.card.background"
            onChange={(value) => setCard({ background: value })}
          />
          <label className="theme-field">
            <span>{t("design.save.cardOpacity")}</span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.01}
              value={Number(card.opacity ?? 1)}
              onChange={(event) =>
                setCard({ opacity: Math.min(1, Math.max(0, Number(event.target.value) || 0)) })
              }
            />
          </label>
          <ColorField
            label={t("design.save.borderColor")}
            value={card.border?.color}
            field="save_slots.card.border.color"
            onChange={(value) => setCard({ border: { ...(card.border ?? {}), color: value } })}
          />
          <label className="theme-field">
            <span>{t("design.save.borderWidth")}</span>
            <input
              type="number"
              min={0}
              step={0.5}
              value={Number(card.border?.width ?? 0)}
              onChange={(event) =>
                setCard({
                  border: {
                    ...(card.border ?? {}),
                    width: Math.max(0, Number(event.target.value) || 0),
                  },
                })
              }
            />
          </label>
          <label className="theme-field">
            <span>{t("design.save.padding")}</span>
            <input
              type="number"
              min={0}
              value={Number(card.padding ?? 0)}
              onChange={(event) =>
                setCard({ padding: Math.max(0, Number(event.target.value) || 0) })
              }
            />
          </label>
        </div>
        <div className="design-asset-row">
          <div data-theme-path="save_slots.card.image">
            <AssetPicker
              label={t("design.save.cardImage")}
              kind="image"
              assets={assets}
              value={card.image ?? null}
              field="save_slots.card.image"
              allowEmpty
              onChange={(path) => setCard({ image: path })}
            />
          </div>
          <SliceEditor
            label={t("design.save.cardImageSlice")}
            slice={card.slice}
            onChange={(next) => setCard({ slice: next })}
          />
        </div>
        <div className="design-grid">
          <label className="theme-field">
            <span>{t("design.save.thumbWidth")}</span>
            <input
              type="number"
              min={40}
              max={1000}
              value={Number(thumb.width ?? 160)}
              onChange={(event) =>
                setThumb({ width: Math.max(40, Number(event.target.value) || 40) })
              }
            />
          </label>
          <label className="theme-field">
            <span>{t("design.save.thumbHeight")}</span>
            <input
              type="number"
              min={20}
              max={1000}
              value={Number(thumb.height ?? 90)}
              onChange={(event) =>
                setThumb({ height: Math.max(20, Number(event.target.value) || 20) })
              }
            />
          </label>
          <label className="theme-field">
            <span>{t("design.save.thumbFit")}</span>
            <select
              value={thumb.fit ?? "cover"}
              onChange={(event) => setThumb({ fit: event.target.value })}
            >
              <option value="cover">{t("design.save.fit.cover")}</option>
              <option value="contain">{t("design.save.fit.contain")}</option>
            </select>
          </label>
        </div>
        <div className="design-asset-row">
          <div data-theme-path="save_slots.card.thumb.frame_image">
            <AssetPicker
              label={t("design.save.thumbFrameImage")}
              kind="image"
              assets={assets}
              value={thumb.frame_image ?? null}
              field="save_slots.card.thumb.frame_image"
              allowEmpty
              onChange={(path) => setThumb({ frame_image: path })}
            />
          </div>
          <SliceEditor
            label={t("design.save.thumbFrameSlice")}
            slice={thumb.frame_slice}
            onChange={(next) => setThumb({ frame_slice: next })}
          />
        </div>
      </div>
    </div>
  );
}
