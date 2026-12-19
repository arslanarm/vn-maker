import { useState } from "react";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import type { AssetEntry, Theme } from "../api/types";
import { t } from "../i18n";
import { AssetPicker } from "../components/AssetPicker";
import { TransitionPatchEditor } from "../components/TransitionPatchEditor";
import { useTransitionInherited } from "../scene/useTransitionInherited";
import { useHotspotEdit } from "../scene/hotspot-edit";
import { createStep } from "../scene/model";
// Examine sub-steps still use the step form; it goes when the old form does.
import { CharacterField, StepForm } from "../screens/SceneEditor";

type HotspotData = NonNullable<Extract<Step, { type: "hotspots" }>["hotspots"]>[number];
type HotspotViewData = NonNullable<Extract<Step, { type: "hotspots" }>["views"]>[number];

const HOTSPOT_SUBSTEP_TYPES = ["line", "insert_show", "insert_hide", "scene_effect", "camera", "set", "music", "sound"] as const;
const HOTSPOT_CURSORS = ["pointer", "default", "crosshair", "help"] as const;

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
  step: Extract<Step, { type: "hotspots" }>;
  assets: AssetEntry[];
  theme: Theme | null;
  onChange: (step: Step) => void;
}) {
  const raw = step;
  const inheritedScene = useTransitionInherited(theme, "scene");
  const inheritedShow = useTransitionInherited(theme, "show");
  const views: HotspotViewData[] | undefined = raw.views?.length ? raw.views : undefined;
  const update = (patch: Record<string, unknown>) => onChange({ ...raw, ...patch } as Step);
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));

  function switchToViews() {
    const list = raw.hotspots ?? [];
    let id = "view_1";
    let n = 1;
    update({ views: [{ id, background: null, camera: null, nav: null, hotspots: list }], hotspots: undefined });
    void n;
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
  function moveView(index: number, delta: number) {
    const list = (views ?? []).slice();
    const next = index + delta;
    if (next < 0 || next >= list.length) return;
    const [item] = list.splice(index, 1);
    list.splice(next, 0, item);
    update({ views: list });
  }
  const viewIds = (views ?? []).map((view) => view.id).filter(Boolean);
  // The stage edits whichever hotspots step it shows (R8), so leaving this
  // form keeps the chosen zone: the stage panel shows the same step.

  function renderHotspotList(
    list: HotspotData[],
    prefix: string,
    onList: (next: HotspotData[]) => void,
  ) {
    return (
      <div className="hotspot-list" data-hotspot-list={prefix}>
        {list.map((hotspot, index) => (
          <HotspotEditor
            key={`${prefix}-${index}`}
            stepId={step.id}
            listPrefix={prefix}
            project={project}
            scene={scene}
            assets={assets}
            theme={theme}
            hotspot={hotspot}
            index={index}
            prefix={`${prefix}[${index}]`}
            scenes={scenes}
            onChange={(next) => onList(list.map((item, i) => (i === index ? next : item)))}
            onMove={(delta) => {
              const next = index + delta;
              if (next < 0 || next >= list.length) return;
              const copy = list.slice();
              const [item] = copy.splice(index, 1);
              copy.splice(next, 0, item);
              onList(copy);
            }}
            onRemove={() => onList(list.filter((_, i) => i !== index))}
          />
        ))}
        <button
          type="button"
          className="small"
          data-testid={`add-hotspot-${prefix}`}
          onClick={() => onList([...list, makeHotspot(list)])}
        >
          {t("hotspots.addHotspot")}
        </button>
      </div>
    );
  }

  return (
    <div className="form hotspots-form">
      <label>
        {t("hotspots.complete")}
        <select data-issue-field="complete" value={raw.complete ?? "manual"} onChange={(event) => update({ complete: event.target.value })}>
          <option value="manual">{t("hotspots.completeManual")}</option>
          <option value="all_required">{t("hotspots.completeAllRequired")}</option>
        </select>
      </label>
      <TransitionPatchEditor
        value={raw.appear_transition ?? null}
        inherited={inheritedShow}
        context="show"
        field="appear_transition"
        onChange={(appear_transition) => update({ appear_transition })}
        mode="compact"
      />
      <TransitionPatchEditor
        value={raw.hover_transition ?? null}
        inherited={inheritedShow}
        context="show"
        field="hover_transition"
        onChange={(hover_transition) => update({ hover_transition })}
        mode="compact"
      />
      {views ? (
        <>
          <TransitionPatchEditor
            value={raw.view_transition ?? null}
            inherited={inheritedScene}
            context="scene"
            field="view_transition"
            onChange={(view_transition) => update({ view_transition })}
            mode="compact"
          />
          <div className="row spread">
            <strong>{t("hotspots.views")}</strong>
            <button type="button" className="small" onClick={switchToFlat}>{t("hotspots.singleView")}</button>
          </div>
          {views.map((view, vi) => (
            <div className="hotspot-view" key={`view-${vi}`} data-testid={`hotspot-view-${vi}`}>
              <div className="row spread">
                <strong>{t("hotspots.viewNumber", { number: vi + 1 })}</strong>
                <div className="row">
                  <button type="button" className="small" disabled={vi === 0} onClick={() => moveView(vi, -1)}>↑</button>
                  <button type="button" className="small" disabled={vi === views.length - 1} onClick={() => moveView(vi, 1)}>↓</button>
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
                  onChange={(event) =>
                    updateView(vi, { ...view, camera: event.target.checked ? { zoom: 1, x: 0.5, y: 0.5 } : null })
                  }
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
                    {t(`hotspots.nav_${side}` as Parameters<typeof t>[0])}
                    <select
                      aria-label={`${t("hotspots.nav")} ${t(`hotspots.nav_${side}` as Parameters<typeof t>[0])}`}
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
              {renderHotspotList(view.hotspots ?? [], `views[${vi}].hotspots`, (next) => updateView(vi, { ...view, hotspots: next }))}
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
        <>
          <div className="row spread">
            <strong>{t("hotspots.title")}</strong>
            <button type="button" className="small" onClick={switchToViews}>{t("hotspots.multipleViews")}</button>
          </div>
          {renderHotspotList(raw.hotspots ?? [], "hotspots", (next) => update({ hotspots: next }))}
        </>
      )}
    </div>
  );
}

export function HotspotEditor({
  stepId,
  listPrefix,
  project,
  scene,
  assets,
  theme,
  hotspot,
  index,
  prefix,
  scenes,
  onChange,
  onMove,
  onRemove,
}: {
  stepId: string;
  listPrefix: string;
  project: Project;
  scene: Scene;
  assets: AssetEntry[];
  theme: Theme | null;
  hotspot: HotspotData;
  index: number;
  prefix: string;
  scenes: Scene[];
  onChange: (hotspot: HotspotData) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}) {
  const update = (patch: Record<string, unknown>) => onChange({ ...hotspot, ...patch } as HotspotData);
  const [newSubstep, setNewSubstep] = useState<string>("camera");
  const selectHotspot = useHotspotEdit((state) => state.select);
  const setTool = useHotspotEdit((state) => state.setTool);
  const editTool = useHotspotEdit((state) => state.tool);
  const editPath = useHotspotEdit((state) => state.path);
  const editIndex = useHotspotEdit((state) => state.index);
  const editStepId = useHotspotEdit((state) => state.stepId);
  const selected = editStepId === stepId && editPath === listPrefix && editIndex === index;
  const then = hotspot.then as { goto?: string; examine?: { steps?: Step[] } } | "continue" | null;
  const thenObj = typeof then === "object" && then ? then : null;
  const thenMode = thenObj?.examine ? "examine" : thenObj?.goto ? "goto" : "continue";
  const area = hotspot.area ?? null;
  const target = hotspot.target ?? null;
  function setAreaKind(kind: "rect" | "polygon") {
    if (kind === "rect") {
      update({ target: null, area: { kind: "rect", x: 0.1, y: 0.1, w: 0.25, h: 0.25 } });
    } else {
      update({ target: null, area: { kind: "polygon", points: [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.1 }, { x: 0.25, y: 0.4 }] } });
    }
  }
  function setThenMode(mode: string) {
    if (mode === "continue") update({ then: "continue" });
    else if (mode === "goto") update({ then: { goto: scenes.find((item) => item.id !== scene.id)?.id ?? scene.id } });
    else update({ then: { examine: { steps: [] } } });
  }
  const substeps: Step[] = thenMode === "examine" ? (thenObj?.examine?.steps ?? []) : [];
  return (
    <div className={`hotspot-item${selected ? " selected" : ""}`} data-testid={`hotspot-${prefix}`} onClick={() => selectHotspot(stepId, listPrefix, index)}>
      <div className="row spread">
        <strong>{t("hotspots.hotspotNumber", { number: index + 1 })}</strong>
        <div className="row">
          <button type="button" className="small" onClick={() => onMove(-1)} aria-label={t("animation.moveUpFrame", { number: index + 1 })}>↑</button>
          <button type="button" className="small" onClick={() => onMove(1)} aria-label={t("animation.moveDownFrame", { number: index + 1 })}>↓</button>
          <button type="button" className="small danger" onClick={onRemove}>{t("common.remove")}</button>
        </div>
      </div>
      <div className="row hotspot-tools">
        <button type="button" className={`small${selected && editTool === "rect" ? " active" : ""}`} data-testid="hotspot-draw-rect" onClick={(event) => { event.stopPropagation(); selectHotspot(stepId, listPrefix, index); setTool("rect"); }}>
          {t("hotspots.drawRect")}
        </button>
        <button type="button" className={`small${selected && editTool === "polygon" ? " active" : ""}`} data-testid="hotspot-draw-polygon" onClick={(event) => { event.stopPropagation(); selectHotspot(stepId, listPrefix, index); setTool("polygon"); }}>
          {t("hotspots.drawPolygon")}
        </button>
        <button type="button" className={`small${selected && editTool === "sprite" ? " active" : ""}`} data-testid="hotspot-stamp-sprite" onClick={(event) => { event.stopPropagation(); selectHotspot(stepId, listPrefix, index); setTool("sprite"); }}>
          {t("hotspots.stampSprite")}
        </button>
        <button type="button" className={`small${selected && editTool === "insert" ? " active" : ""}`} data-testid="hotspot-stamp-insert" onClick={(event) => { event.stopPropagation(); selectHotspot(stepId, listPrefix, index); setTool("insert"); }}>
          {t("hotspots.stampInsert")}
        </button>
      </div>
      <label>
        {t("hotspots.id")}
        <input data-issue-field={`${prefix}.id`} value={hotspot.id ?? ""} onChange={(event) => update({ id: event.target.value })} />
      </label>
      <label>
        {t("hotspots.tooltip")}
        <input data-issue-field={`${prefix}.tooltip`} value={hotspot.tooltip ?? ""} onChange={(event) => update({ tooltip: event.target.value || null })} />
      </label>
      <div className="row">
        <label>
          {t("hotspots.cursor")}
          <select data-issue-field={`${prefix}.cursor`} value={hotspot.cursor ?? "pointer"} onChange={(event) => update({ cursor: event.target.value })}>
            {HOTSPOT_CURSORS.map((cursor) => (
              <option key={cursor} value={cursor}>{t(`hotspots.cursor_${cursor}` as Parameters<typeof t>[0])}</option>
            ))}
          </select>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={Boolean(hotspot.required)} onChange={(event) => update({ required: event.target.checked })} />
          {t("hotspots.required")}
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={Boolean(hotspot.once)} onChange={(event) => update({ once: event.target.checked })} />
          {t("hotspots.once")}
        </label>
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
      <label>
        {t("hotspots.targetMode")}
        <select value={target ? "target" : "area"} onChange={(event) => {
          if (event.target.value === "target") {
            const first = Object.values(project.characters)[0];
            update({ area: null, target: first ? { kind: "sprite", character: first.id } : { kind: "insert", insert: "" } });
          } else {
            setAreaKind("rect");
          }
        }}>
          <option value="area">{t("hotspots.area")}</option>
          <option value="target">{t("hotspots.target")}</option>
        </select>
      </label>
      {area && (
        <div className="hotspot-area">
          <label>
            {t("hotspots.areaKind")}
            <select value={area.kind} onChange={(event) => setAreaKind(event.target.value as "rect" | "polygon")}>
              <option value="rect">{t("hotspots.areaRect")}</option>
              <option value="polygon">{t("hotspots.areaPolygon")}</option>
            </select>
          </label>
          {area.kind === "rect" ? (
            <div className="row">
              {(["x", "y", "w", "h"] as const).map((key) => (
                <label key={key}>
                  {key}
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.01}
                    data-issue-field={`${prefix}.area.${key}`}
                    value={area[key]}
                    onChange={(event) => update({ area: { ...area, [key]: Math.max(0, Math.min(1, Number(event.target.value) || 0)) } })}
                  />
                </label>
              ))}
            </div>
          ) : (
            <div className="hotspot-points">
              {(area.points ?? []).map((point: { x: number; y: number }, pi: number) => (
                <div className="row" key={pi}>
                  <span>#{pi + 1}</span>
                  <input type="number" min={0} max={1} step={0.01} aria-label={`X ${pi + 1}`} value={point.x} onChange={(event) => {
                    const points = area.points.map((p: { x: number; y: number }, i: number) => i === pi ? { ...p, x: Math.max(0, Math.min(1, Number(event.target.value) || 0)) } : p);
                    update({ area: { ...area, points } });
                  }} />
                  <input type="number" min={0} max={1} step={0.01} aria-label={`Y ${pi + 1}`} value={point.y} onChange={(event) => {
                    const points = area.points.map((p: { x: number; y: number }, i: number) => i === pi ? { ...p, y: Math.max(0, Math.min(1, Number(event.target.value) || 0)) } : p);
                    update({ area: { ...area, points } });
                  }} />
                  <button type="button" className="small danger" onClick={() => update({ area: { ...area, points: area.points.filter((_: { x: number; y: number }, i: number) => i !== pi) } })}>×</button>
                </div>
              ))}
              <button
                type="button"
                className="small"
                disabled={(area.points?.length ?? 0) >= 64}
                data-testid="hotspot-add-point"
                onClick={() => {
                  if ((area.points?.length ?? 0) >= 64) return;
                  update({ area: { ...area, points: [...(area.points ?? []), { x: 0.5, y: 0.5 }] } });
                }}
              >
                {t("hotspots.addPoint")} ({(area.points?.length ?? 0)}/64)
              </button>
            </div>
          )}
        </div>
      )}
      {target && (
        <div className="hotspot-target">
          <label>
            {t("hotspots.targetKind")}
            <select value={target.kind} onChange={(event) => {
              if (event.target.value === "sprite") {
                const first = Object.values(project.characters)[0];
                update({ target: { kind: "sprite", character: first?.id ?? "" } });
              } else update({ target: { kind: "insert", insert: "" } });
            }}>
              <option value="sprite">{t("hotspots.targetSprite")}</option>
              <option value="insert">{t("hotspots.targetInsert")}</option>
            </select>
          </label>
          {target.kind === "sprite" ? (
            <CharacterField field={`${prefix}.target.character`} value={target.character ?? ""} characters={Object.values(project.characters)} onChange={(character) => update({ target: { ...target, character } })} />
          ) : (
            <label>
              {t("scene.insertId")}
              <input data-issue-field={`${prefix}.target.insert`} value={target.insert ?? ""} onChange={(event) => update({ target: { ...target, insert: event.target.value } })} />
            </label>
          )}
        </div>
      )}
      <label>
        {t("hotspots.then")}
        <select value={thenMode} onChange={(event) => setThenMode(event.target.value)}>
          <option value="continue">{t("hotspots.thenContinue")}</option>
          <option value="goto">{t("scene.goToScene")}</option>
          <option value="examine">{t("hotspots.thenExamine")}</option>
        </select>
      </label>
      {thenMode === "goto" && (
        <label>
          {t("scene.targetScene")}
          <select data-issue-field={`${prefix}.then.goto`} value={thenObj?.goto ?? ""} onChange={(event) => update({ then: { goto: event.target.value } })}>
            {scenes.map((item) => <option key={item.id} value={item.id}>{item.title} ({item.id})</option>)}
          </select>
        </label>
      )}
      {thenMode === "examine" && (
        <div className="hotspot-examine">
          <strong>{t("hotspots.examineSteps")}</strong>
          {substeps.map((substep, si) => (
            <div className="hotspot-substep" key={`${substep.id}-${si}`}>
              <div className="row spread">
                <span>{t(`step.${substep.type}` as Parameters<typeof t>[0])}</span>
                <div className="row">
                  <button type="button" className="small" disabled={si === 0} onClick={() => {
                    const copy = substeps.slice(); const [item] = copy.splice(si, 1); copy.splice(si - 1, 0, item);
                    update({ then: { examine: { steps: copy } } });
                  }}>↑</button>
                  <button type="button" className="small" disabled={si === substeps.length - 1} onClick={() => {
                    const copy = substeps.slice(); const [item] = copy.splice(si, 1); copy.splice(si + 1, 0, item);
                    update({ then: { examine: { steps: copy } } });
                  }}>↓</button>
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
                onChange={(next) => update({ then: { examine: { steps: substeps.map((item, i) => i === si ? next : item) } } })}
              />
            </div>
          ))}
          <div className="row">
            <select value={newSubstep} onChange={(event) => setNewSubstep(event.target.value)} aria-label={t("hotspots.substepType")}>
              {HOTSPOT_SUBSTEP_TYPES.map((type) => (
                <option key={type} value={type}>{t(`step.${type}` as Parameters<typeof t>[0])}</option>
              ))}
            </select>
            <button type="button" className="small" onClick={() => {
              const created = createStep(newSubstep as Step["type"], project, scene);
              update({ then: { examine: { steps: [...substeps, created] } } });
            }}>{t("hotspots.addSubstep")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
