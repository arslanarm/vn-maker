// The hotspot panel's fields (§13.2, #uda4n6az): zone cards, the chosen
// zone's settings, «Завершение», the «Переходы» fold with R8's effect panel,
// and «+ Активная зона». Zones are drawn and moved on the stage; here the
// points are only a fold of numbers in %.

import { useEffect, useState } from "react";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import type { Condition } from "../gen/Condition";
import type { AssetEntry, Theme } from "../api/types";
import { useI18n } from "../I18nProvider";
import { getLocale, t, type MessageKey } from "../i18n";
import { useEditor } from "../store";
import { AssetPicker } from "../components/AssetPicker";
import { ConditionsEditor } from "../components/ConditionsEditor";
import { DetailsFold } from "../components/DetailsFold";
import { hotspotName, useHotspotEdit } from "../scene/hotspot-edit";
import { createStep } from "../scene/model";
import { characterName } from "../scene/moments";
import { themeForEditing } from "../theme/defaults";
import { NumberField, Segments, Switch } from "../v2/controls";
// Examine sub-steps still use the step form; it goes when the old form does.
import { CharacterField, StepForm } from "../screens/SceneEditor";
import { EffectPanel } from "./EffectPanel";
import { cleanPatch, HOTSPOT_EFFECT_FIELD, useForEvery, withHotspotThemeDefault, withPatch, type EffectPatch, type HotspotEffect } from "./effectChoice";
import { changedTransitions, fractionOf, hotspotEffects, percentOf, zoneOfField, type HotspotThemeDefaults } from "./hotspotPanel";
import { undoNote } from "./stageSession";

type HotspotsStep = Extract<Step, { type: "hotspots" }>;
type HotspotData = NonNullable<HotspotsStep["hotspots"]>[number];
type HotspotViewData = NonNullable<HotspotsStep["views"]>[number];
type Point = { x: number; y: number };

const HOTSPOT_SUBSTEP_TYPES = ["line", "insert_show", "insert_hide", "scene_effect", "camera", "set", "music", "sound"] as const;
const HOTSPOT_CURSORS = ["pointer", "default", "crosshair", "help"] as const;
const MAX_POINTS = 64;

function nextHotspotId(list: HotspotData[]): string {
  let n = 1;
  while (list.some((item) => item.id === `hotspot_${n}`)) n += 1;
  return `hotspot_${n}`;
}

function makeHotspot(list: HotspotData[]): HotspotData {
  return {
    id: nextHotspotId(list),
    area: { kind: "rect", x: 0.1, y: 0.1, w: 0.25, h: 0.25 },
    target: null,
    tooltip: null,
    cursor: "pointer",
    hover_image: null,
    condition: null,
    effects: [],
    once: false,
    required: false,
    then: "continue",
  } as HotspotData;
}

function move<T>(list: T[], index: number, delta: number): T[] | null {
  const next = index + delta;
  if (next < 0 || next >= list.length) return null;
  const copy = list.slice();
  const [item] = copy.splice(index, 1);
  copy.splice(next, 0, item);
  return copy;
}

export function HotspotsFields({
  project,
  scene,
  step,
  assets,
  theme,
  onChange,
}: {
  project: Project;
  scene: Scene;
  step: HotspotsStep;
  assets: AssetEntry[];
  theme: Theme | null;
  onChange: (step: Step) => void;
}) {
  useI18n();
  const raw = step;
  const views: HotspotViewData[] | undefined = raw.views?.length ? raw.views : undefined;
  const update = (patch: Record<string, unknown>) => onChange({ ...raw, ...patch } as Step);
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  const select = useHotspotEdit((state) => state.select);
  const editStepId = useHotspotEdit((state) => state.stepId);
  const editPath = useHotspotEdit((state) => state.path);
  const editIndex = useHotspotEdit((state) => state.index);
  const requestedField = useEditor((state) => state.requestedField);
  const [pointsOpen, setPointsOpen] = useState(false);

  // Problems → Fix on a zone's field chooses that zone (and opens its numbers).
  const stepIndex = scene.steps.findIndex((item) => item.id === step.id);
  useEffect(() => {
    const zone = zoneOfField(requestedField, stepIndex);
    if (!zone) return;
    select(step.id, zone.path, zone.index);
    if (zone.rest.startsWith(".area")) setPointsOpen(true);
  }, [requestedField, select, step.id, stepIndex]);

  function listAt(path: string): HotspotData[] {
    if (path === "hotspots") return raw.hotspots ?? [];
    const match = /^views\[(\d+)\]\.hotspots$/.exec(path);
    return match ? views?.[Number(match[1])]?.hotspots ?? [] : [];
  }
  function setList(path: string, next: HotspotData[]) {
    if (path === "hotspots") return update({ hotspots: next });
    const match = /^views\[(\d+)\]\.hotspots$/.exec(path);
    if (match && views) updateView(Number(match[1]), { ...views[Number(match[1])], hotspots: next });
  }
  function switchToViews() {
    update({ views: [{ id: "view_1", background: null, camera: null, nav: null, hotspots: raw.hotspots ?? [] }], hotspots: undefined });
  }
  function switchToFlat() {
    const list = views?.[0]?.hotspots ?? [];
    const next = { ...raw, hotspots: list };
    delete next.views;
    onChange(next as Step);
  }
  function updateView(index: number, view: HotspotViewData) {
    update({ views: (views ?? []).map((item, i) => (i === index ? view : item)) });
  }
  const viewIds = (views ?? []).map((view) => view.id).filter(Boolean);

  const chosenPath = editStepId === step.id ? editPath : "hotspots";
  const chosenIndex = editStepId === step.id ? editIndex : null;
  const chosenList = listAt(chosenPath);
  const chosen = chosenIndex != null ? chosenList[chosenIndex] : undefined;

  function renderCards(list: HotspotData[], path: string) {
    return (
      <div className="hotspot-cards" role="list" data-hotspot-list={path}>
        {list.map((hotspot, index) => {
          const selected = chosenPath === path && chosenIndex === index;
          const target = hotspot.target as { kind: string; character?: string; insert?: string } | null | undefined;
          const area = hotspot.area as { kind: string } | null | undefined;
          const kind = target
            ? t("hotspots.toolAround", { name: target.kind === "sprite" ? characterName(project as never, target.character) : target.insert ?? "" })
            : area?.kind === "polygon" ? t("hotspots.kindFree") : t("hotspots.kindRect");
          return (
            <div key={`${path}-${index}`} role="listitem" className={`hotspot-card${selected ? " selected" : ""}`} data-testid={`hotspot-${path}[${index}]`}>
              <button type="button" className="hotspot-card-main" aria-pressed={selected} onClick={() => select(step.id, path, index)}>
                <span className="hotspot-card-name" title={hotspotName(hotspot, index)}>{hotspotName(hotspot, index)}</span>
                <span className="hotspot-card-kind">{kind}</span>
              </button>
              {list.length > 1 && (
                <>
                  <button type="button" className="hotspot-icon" aria-label={t("hotspots.moveUp")} title={t("hotspots.moveUp")} disabled={index === 0}
                    data-testid="hotspot-move-up"
                    onClick={() => { const next = move(list, index, -1); if (next) { setList(path, next); if (selected) select(step.id, path, index - 1); } }}>
                    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 8l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                  </button>
                  <button type="button" className="hotspot-icon" aria-label={t("hotspots.moveDown")} title={t("hotspots.moveDown")} disabled={index === list.length - 1}
                    data-testid="hotspot-move-down"
                    onClick={() => { const next = move(list, index, 1); if (next) { setList(path, next); if (selected) select(step.id, path, index + 1); } }}>
                    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                  </button>
                </>
              )}
              <button type="button" className="hotspot-icon" aria-label={t("hotspots.removeZone")} title={t("hotspots.removeZone")} data-testid="hotspot-remove"
                onClick={() => {
                  setList(path, list.filter((_, i) => i !== index));
                  if (selected) select(step.id, path, null);
                  else if (chosenPath === path && chosenIndex != null && chosenIndex > index) select(step.id, path, chosenIndex - 1);
                  undoNote(t("hotspots.zoneRemoved"));
                }}>
                ✕
              </button>
            </div>
          );
        })}
      </div>
    );
  }

  function addButton(path: string) {
    const list = listAt(path);
    return (
      <button type="button" className="small hotspot-add" data-testid={`add-hotspot-${path}`}
        onClick={() => { setList(path, [...list, makeHotspot(list)]); select(step.id, path, list.length); }}>
        {t("hotspots.addHotspot")}
      </button>
    );
  }

  return (
    <div className="form hotspots-form">
      {views ? (
        <>
          <div className="row spread">
            <strong>{t("hotspots.views")}</strong>
            <button type="button" className="small" onClick={switchToFlat}>{t("hotspots.singleView")}</button>
          </div>
          {views.map((view, vi) => (
            <div className="hotspot-view" key={`view-${vi}`} data-testid={`hotspot-view-${vi}`}>
              <div className="row spread">
                <strong>{t("hotspots.viewNumber", { number: vi + 1 })}</strong>
                <div className="row">
                  <button type="button" className="small" disabled={vi === 0} onClick={() => { const next = move(views, vi, -1); if (next) update({ views: next }); }}>↑</button>
                  <button type="button" className="small" disabled={vi === views.length - 1} onClick={() => { const next = move(views, vi, 1); if (next) update({ views: next }); }}>↓</button>
                  <button type="button" className="small danger" onClick={() => update({ views: views.filter((_, i) => i !== vi) })}>{t("common.remove")}</button>
                </div>
              </div>
              <label>
                {t("hotspots.viewId")}
                <input data-issue-field={`views[${vi}].id`} value={view.id ?? ""} onChange={(event) => updateView(vi, { ...view, id: event.target.value })} />
              </label>
              <AssetPicker
                label={t("hotspots.viewBackground")}
                kind="image"
                assets={assets}
                value={view.background ?? null}
                field={`views[${vi}].background`}
                allowEmpty
                onChange={(background) => updateView(vi, { ...view, background: background ?? null })}
              />
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={view.camera != null}
                  onChange={(event) => updateView(vi, { ...view, camera: event.target.checked ? { zoom: 1, x: 0.5, y: 0.5 } : null })}
                />
                {t("hotspots.viewCamera")}
              </label>
              {view.camera && (
                <div className="row">
                  <label>
                    {t("scene.cameraZoom")}
                    <input type="number" min={1} max={8} step={0.1} value={view.camera.zoom} onChange={(event) => updateView(vi, { ...view, camera: { zoom: Math.max(1, Math.min(8, Number(event.target.value) || 1)), x: Number(view.camera?.x ?? 0.5), y: Number(view.camera?.y ?? 0.5) } })} />
                  </label>
                  <label>
                    X
                    <input type="number" min={0} max={1} step={0.01} value={view.camera.x} onChange={(event) => updateView(vi, { ...view, camera: { zoom: Number(view.camera?.zoom ?? 1), x: Math.max(0, Math.min(1, Number(event.target.value) || 0)), y: Number(view.camera?.y ?? 0.5) } })} />
                  </label>
                  <label>
                    Y
                    <input type="number" min={0} max={1} step={0.01} value={view.camera.y} onChange={(event) => updateView(vi, { ...view, camera: { zoom: Number(view.camera?.zoom ?? 1), x: Number(view.camera?.x ?? 0.5), y: Math.max(0, Math.min(1, Number(event.target.value) || 0)) } })} />
                  </label>
                </div>
              )}
              <div className="hotspot-nav">
                <span>{t("hotspots.nav")}</span>
                {(["left", "right", "up", "down"] as const).map((side) => (
                  <label key={side}>
                    {t(`hotspots.nav_${side}` as MessageKey)}
                    <select
                      aria-label={`${t("hotspots.nav")} ${t(`hotspots.nav_${side}` as MessageKey)}`}
                      data-issue-field={`views[${vi}].nav.${side}`}
                      value={view.nav?.[side] ?? ""}
                      onChange={(event) =>
                        updateView(vi, {
                          ...view,
                          nav: { ...(view.nav ?? {}), [side]: event.target.value === "" ? null : event.target.value } as HotspotViewData["nav"],
                        })
                      }
                    >
                      <option value="">{t("hotspots.navNone")}</option>
                      {viewIds.filter((id) => id && id !== view.id).map((id) => (
                        <option key={id} value={id}>{id}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <span className="nav-arrow-preview" data-testid={`nav-preview-${vi}`}>
                  {view.nav?.left ? `← ${view.nav.left}` : ""} {view.nav?.right ? `→ ${view.nav.right}` : ""} {view.nav?.up ? `↑ ${view.nav.up}` : ""} {view.nav?.down ? `↓ ${view.nav.down}` : ""}
                </span>
              </div>
              {renderCards(view.hotspots ?? [], `views[${vi}].hotspots`)}
              {addButton(`views[${vi}].hotspots`)}
            </div>
          ))}
          <button
            type="button"
            className="small"
            data-testid="add-hotspot-view"
            onClick={() => {
              let n = 1;
              while (views.some((view) => view.id === `view_${n}`)) n += 1;
              update({ views: [...views, { id: `view_${n}`, background: null, camera: null, nav: null, hotspots: [] }] });
            }}
          >
            {t("hotspots.addView")}
          </button>
        </>
      ) : (
        renderCards(raw.hotspots ?? [], "hotspots")
      )}
      {chosen && chosenIndex != null && (
        <ZoneFields
          key={`${chosenPath}[${chosenIndex}]`}
          project={project}
          scene={scene}
          stepIndex={stepIndex}
          assets={assets}
          theme={theme}
          hotspot={chosen}
          index={chosenIndex}
          prefix={`${chosenPath}[${chosenIndex}]`}
          scenes={scenes}
          pointsOpen={pointsOpen}
          onPointsOpen={setPointsOpen}
          onChange={(next) => setList(chosenPath, chosenList.map((item, i) => (i === chosenIndex ? next : item)))}
        />
      )}
      <div className="hotspot-complete" data-issue-field="complete">
        <span className="hotspot-label">{t("hotspots.complete")}</span>
        <Segments
          label={t("hotspots.complete")}
          value={(raw.complete ?? "manual") as "manual" | "all_required"}
          options={[
            { value: "manual", label: t("hotspots.completeManual") },
            { value: "all_required", label: t("hotspots.completeAllRequired") },
          ]}
          onChange={(complete) => update({ complete })}
        />
      </div>
      <TransitionsFold step={raw} theme={theme} onChange={onChange} />
      {!views && (
        <div className="row hotspot-add-row">
          {addButton("hotspots")}
          <button type="button" className="small" onClick={switchToViews}>{t("hotspots.multipleViews")}</button>
        </div>
      )}
    </div>
  );
}

/** The chosen zone's settings, in §13.2 order. */
function ZoneFields({
  project,
  scene,
  stepIndex,
  assets,
  theme,
  hotspot,
  index,
  prefix,
  scenes,
  pointsOpen,
  onPointsOpen,
  onChange,
}: {
  project: Project;
  scene: Scene;
  stepIndex: number;
  assets: AssetEntry[];
  theme: Theme | null;
  hotspot: HotspotData;
  index: number;
  prefix: string;
  scenes: Scene[];
  pointsOpen: boolean;
  onPointsOpen: (open: boolean) => void;
  onChange: (hotspot: HotspotData) => void;
}) {
  const update = (patch: Record<string, unknown>) => onChange({ ...hotspot, ...patch } as HotspotData);
  const [newSubstep, setNewSubstep] = useState<string>("camera");
  const [conditionOpen, setConditionOpen] = useState(false);
  const then = hotspot.then as { goto?: string; examine?: { steps?: Step[] } } | "continue" | null;
  const thenObj = typeof then === "object" && then ? then : null;
  const thenMode = thenObj?.examine ? "examine" : thenObj?.goto ? "goto" : "continue";
  const target = hotspot.target ?? null;
  const condition = (hotspot.condition ?? null) as Condition | null;
  function setThenMode(mode: string) {
    if (mode === "continue") update({ then: "continue" });
    else if (mode === "goto") update({ then: { goto: scenes.find((item) => item.id !== scene.id)?.id ?? scene.id } });
    else update({ then: { examine: { steps: [] } } });
  }
  const substeps: Step[] = thenMode === "examine" ? (thenObj?.examine?.steps ?? []) : [];
  return (
    <div className="hotspot-fields" data-testid="hotspot-fields" data-zone={prefix}>
      <label className="hotspot-field">
        <span className="hotspot-label">{t("hotspots.tooltip")}</span>
        <small className="hotspot-note">{t("hotspots.tooltipNote")}</small>
        <input className="v2-field" data-issue-field={`${prefix}.tooltip`} value={hotspot.tooltip ?? ""} onChange={(event) => update({ tooltip: event.target.value || null })} />
      </label>
      <label className="hotspot-field">
        <span className="hotspot-label">{t("hotspots.cursor")}</span>
        <select className="v2-field" data-issue-field={`${prefix}.cursor`} value={hotspot.cursor ?? "pointer"} onChange={(event) => update({ cursor: event.target.value })}>
          {HOTSPOT_CURSORS.map((cursor) => (
            <option key={cursor} value={cursor}>{t(`hotspots.cursor_${cursor}` as MessageKey)}</option>
          ))}
        </select>
      </label>
      <label className="hotspot-field">
        <span className="hotspot-label">{t("hotspots.then")}</span>
        <select className="v2-field" value={thenMode} onChange={(event) => setThenMode(event.target.value)}>
          <option value="continue">{t("hotspots.thenContinue")}</option>
          <option value="goto">{t("scene.goToScene")}</option>
          <option value="examine">{t("hotspots.thenExamine")}</option>
        </select>
      </label>
      {thenMode === "goto" && (
        <label className="hotspot-field">
          <span className="hotspot-label">{t("scene.targetScene")}</span>
          <select className="v2-field" data-issue-field={`${prefix}.then.goto`} value={thenObj?.goto ?? ""} onChange={(event) => update({ then: { goto: event.target.value } })}>
            {scenes.map((item) => <option key={item.id} value={item.id}>{item.title || item.id}</option>)}
          </select>
        </label>
      )}
      {thenMode === "examine" && (
        <div className="hotspot-examine">
          <strong>{t("hotspots.examineSteps")}</strong>
          {substeps.map((substep, si) => (
            <div className="hotspot-substep" key={`${substep.id}-${si}`}>
              <div className="row spread">
                <span>{t(`step.${substep.type}` as MessageKey)}</span>
                <div className="row">
                  <button type="button" className="small" disabled={si === 0} onClick={() => { const copy = move(substeps, si, -1); if (copy) update({ then: { examine: { steps: copy } } }); }}>↑</button>
                  <button type="button" className="small" disabled={si === substeps.length - 1} onClick={() => { const copy = move(substeps, si, 1); if (copy) update({ then: { examine: { steps: copy } } }); }}>↓</button>
                  <button type="button" className="small danger" onClick={() => update({ then: { examine: { steps: substeps.filter((_, i) => i !== si) } } })}>×</button>
                </div>
              </div>
              <StepForm
                key={`${substep.id}-${si}`}
                project={project}
                scene={scene}
                step={substep}
                assets={assets}
                theme={theme}
                onChange={(next) => update({ then: { examine: { steps: substeps.map((item, i) => (i === si ? next : item)) } } })}
              />
            </div>
          ))}
          <div className="row">
            <select value={newSubstep} onChange={(event) => setNewSubstep(event.target.value)} aria-label={t("hotspots.substepType")}>
              {HOTSPOT_SUBSTEP_TYPES.map((type) => (
                <option key={type} value={type}>{t(`step.${type}` as MessageKey)}</option>
              ))}
            </select>
            <button type="button" className="small" onClick={() => {
              const created = createStep(newSubstep as Step["type"], project, scene);
              update({ then: { examine: { steps: [...substeps, created] } } });
            }}>{t("hotspots.addSubstep")}</button>
          </div>
        </div>
      )}
      <div className="hotspot-condition">
        <button type="button" className="small" aria-expanded={conditionOpen} data-testid="hotspot-condition" onClick={() => setConditionOpen(!conditionOpen)}>
          {t("hotspots.condition")}
        </button>
        {condition && !conditionOpen && (
          <button type="button" className="hotspot-condition-summary" data-testid="hotspot-condition-summary" onClick={() => setConditionOpen(true)}>
            {t("hotspots.conditionIf")} {condition.all.map((item) => item.variable).filter(Boolean).join(", ")}
          </button>
        )}
        {conditionOpen && (
          <div className="hotspot-condition-editor" data-testid="hotspot-condition-editor">
            <span className="hotspot-label">{t("hotspots.conditionTitle")}</span>
            <ConditionsEditor
              variables={project.meta.variables}
              condition={condition ?? { all: [{ variable: "", op: "eq", value: false }] } as Condition}
              showAllLabel={false}
              canAdd={Boolean(condition)}
              addLabel={t("scene.addAnotherCondition")}
              onChange={(next) => {
                if (condition || next.all[0]?.variable) update({ condition: next });
              }}
              fieldPrefix={`${prefix}.condition`}
            />
            {condition && (
              <button type="button" className="small" data-testid="hotspot-remove-condition"
                onClick={() => { update({ condition: null }); setConditionOpen(false); undoNote(t("hotspots.conditionRemoved")); }}>
                {t("hotspots.removeCondition")}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="hotspot-switches">
        <span className="hotspot-switch"><Switch label={t("hotspots.required")} checked={Boolean(hotspot.required)} onChange={(required) => update({ required })} /><span aria-hidden="true">{t("hotspots.required")}</span></span>
        <span className="hotspot-switch"><Switch label={t("hotspots.once")} checked={Boolean(hotspot.once)} onChange={(once) => update({ once })} /><span aria-hidden="true">{t("hotspots.once")}</span></span>
      </div>
      <AssetPicker
        label={t("hotspots.hoverImage")}
        kind="image"
        assets={assets}
        value={hotspot.hover_image ?? null}
        field={`${prefix}.hover_image`}
        allowEmpty
        onChange={(path) => update({ hover_image: path ?? null })}
      />
      {target && target.kind === "sprite" && (
        <CharacterField field={`${prefix}.target.character`} value={target.character ?? ""} characters={Object.values(project.characters)} onChange={(character) => update({ target: { ...target, character } })} />
      )}
      {hotspot.area && <PointsFold area={hotspot.area as ZoneArea} prefix={prefix} open={pointsOpen} onOpen={onPointsOpen} onArea={(area) => update({ area })} />}
      <DetailsFold details={{ code: "hotspot", path: `scenes.${scene.id}.steps[${stepIndex}].${prefix}`, details: `id: ${hotspot.id}` }} />
    </div>
  );
}

type ZoneArea = { kind: "rect"; x: number; y: number; w: number; h: number } | { kind: "polygon"; points: Point[] };

/** «Точки (N)» (a free shape) or «Место и размер» (a rectangle): numbers in %,
 * closed by default; the shape itself is edited on the stage. */
function PointsFold({ area, prefix, open, onOpen, onArea }: {
  area: ZoneArea;
  prefix: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  onArea: (area: ZoneArea) => void;
}) {
  const percent = (label: string, value: number, set: (fraction: number) => void, field?: string) => (
    <span className="hotspot-percent" data-issue-field={field}>
      <NumberField label={label} value={percentOf(value)} min={0} max={100} step={1} decimal onChange={(next) => set(fractionOf(next))} />
      <em>%</em>
    </span>
  );
  const title = area.kind === "polygon" ? t("hotspots.points", { count: area.points.length }) : t("hotspots.frame");
  return (
    <details className="hotspot-points" data-testid="hotspot-points" open={open} onToggle={(event) => onOpen(event.currentTarget.open)}>
      <summary>{title}</summary>
      {open && (
        <div className="hotspot-points-body">
          {area.kind === "rect" ? (
            <div className="hotspot-rect">
              {(["x", "y", "w", "h"] as const).map((key) => (
                <label key={key} className="hotspot-point-row">
                  <span className="hotspot-label">{t(key === "x" ? "hotspots.left" : key === "y" ? "hotspots.top" : key === "w" ? "hotspots.width" : "hotspots.height")}</span>
                  {percent(t(key === "x" ? "hotspots.left" : key === "y" ? "hotspots.top" : key === "w" ? "hotspots.width" : "hotspots.height"), area[key], (fraction) => onArea({ ...area, [key]: fraction }), `${prefix}.area.${key}`)}
                </label>
              ))}
            </div>
          ) : (
            <>
              {area.points.map((point, pi) => (
                <div className="hotspot-point-row" key={pi} data-testid={`hotspot-point-${pi}`}>
                  <span className="hotspot-label">{pi + 1}</span>
                  {percent(`X ${pi + 1}`, point.x, (x) => onArea({ ...area, points: area.points.map((p, i) => (i === pi ? { ...p, x } : p)) }))}
                  {percent(`Y ${pi + 1}`, point.y, (y) => onArea({ ...area, points: area.points.map((p, i) => (i === pi ? { ...p, y } : p)) }))}
                  <button type="button" className="hotspot-icon" aria-label={t("hotspots.removePoint", { number: pi + 1 })} title={t("hotspots.removePoint", { number: pi + 1 })}
                    disabled={area.points.length <= 3}
                    onClick={() => onArea({ ...area, points: area.points.filter((_, i) => i !== pi) })}>✕</button>
                </div>
              ))}
            </>
          )}
          <small className="hotspot-units">{t("hotspots.pointsUnits")}</small>
          {area.kind === "polygon" && (
            <button type="button" className="small" data-testid="hotspot-add-point" disabled={area.points.length >= MAX_POINTS}
              onClick={() => { if (area.points.length < MAX_POINTS) onArea({ ...area, points: [...area.points, { x: 0.5, y: 0.5 }] }); }}>
              {t("hotspots.addPoint")} ({area.points.length}/{MAX_POINTS})
            </button>
          )}
        </div>
      )}
    </details>
  );
}

/** «Переходы (N)»: R8's effect panel for each of the step's own transitions
 * (zones appear, hover image, and view change with views). Closed, it names
 * the changed ones or says they are the game's usual ones. */
function TransitionsFold({ step, theme, onChange }: { step: HotspotsStep; theme: Theme | null; onChange: (step: Step) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<{ kind: "same" | "wrote"; effect: HotspotEffect } | null>(null);
  const ru = getLocale() === "ru";
  const defaults = (themeForEditing(theme) as unknown as { hotspots: HotspotThemeDefaults }).hotspots;
  const effects = hotspotEffects(step);
  const names = { zonesIn: t("effect.chip.zonesIn"), hoverIn: t("effect.chip.hoverIn"), viewChange: t("effect.chip.viewChange") };
  const changed = changedTransitions(step as unknown as Record<string, unknown>, defaults, names, ru);
  const line = changed.length ? t("hotspots.transitionsChanged", { list: changed.join("; ") }) : t("hotspots.transitionsSame");
  const write = (effect: HotspotEffect, patch: EffectPatch | null) => onChange(withPatch(step, HOTSPOT_EFFECT_FIELD[effect], patch) as Step);
  const useEvery = (effect: HotspotEffect) => {
    const field = HOTSPOT_EFFECT_FIELD[effect];
    const plan = useForEvery(cleanPatch(step[field] as EffectPatch | null | undefined), defaults[field]);
    if (plan.kind === "nothing") return;
    const editor = useEditor.getState();
    editor.endHistoryGroup();
    editor.beginHistoryGroup();
    write(effect, null);
    if (plan.kind === "write") {
      const now = useEditor.getState().snapshot?.theme ?? null;
      useEditor.getState().updateTheme(withHotspotThemeDefault(themeForEditing(now), effect, plan.theme));
    }
    useEditor.getState().endHistoryGroup();
    setNote({ kind: plan.kind === "write" ? "wrote" : "same", effect });
  };
  return (
    <details className="hotspot-transitions" data-testid="hotspot-transitions" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="hotspot-transitions-title">{t("hotspots.transitions", { count: effects.length })}</span>
        {!open && <span className="hotspot-transitions-line" data-testid="hotspot-transitions-line">{line}</span>}
      </summary>
      {open && effects.map((effect) => {
        const field = HOTSPOT_EFFECT_FIELD[effect];
        return (
          <div key={effect} className="hotspot-transition" data-effect={effect}>
            <h3>{names[effect]}</h3>
            <EffectPanel chip={effect} patch={step[field] as EffectPatch | null | undefined} theme={defaults[field]}
              onChange={(patch) => write(effect, patch)} onUseForEvery={() => useEvery(effect)}
              note={note?.effect === effect ? { kind: note.kind, onUndo: () => { useEditor.getState().undo(); setNote(null); } } : null} />
          </div>
        );
      })}
    </details>
  );
}
