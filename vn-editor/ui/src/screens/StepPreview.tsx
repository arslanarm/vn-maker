import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { BannerSlotContext } from "../components/BannerSlot";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import { t } from "../i18n";
import { stageAssumedLine, withAfterChoice } from "../scene/assumedNote";
import { useEditor } from "../store";
import { assetCreditsJson } from "../project/assetCreditsScreen";
import { leadInsDiffer, visualStateAt, type VisualStateAt } from "../scene/visual-state";
import { parseRichText, type RichRun } from "../rich/rich-text";
import { DEFAULT_THEME } from "../theme/defaults";
import { endsHotspotEdit, hotspotsStepShown, stillPlays, useHotspotEdit, type StageSelection } from "../scene/hotspot-edit";
import { variableLabel } from "../variables/variables";
import { hotspotClickNote, isHotspotVisit, visitedZone, type HotspotVisit, type ZonesStepLike } from "../scene/hotspotClickNote";
import { pointerMayDrag, stillRequestKey, stillSettled } from "../scene/stillSettled";
import { HotspotEditOverlay } from "../components/HotspotEditOverlay";
import { PreviewErrorNotice } from "../components/PreviewErrorNotice";
import { connectStills, disconnectStills, stills } from "../visual/stills";
import { useGameFrame } from "../visual/gameFrame";
import { StoryStage } from "../visual/StoryStage";
import { leaveStage } from "../visual/stageLeave";
import { useSceneExitSelected } from "../v2/stage";
import { groupSceneMoments, showsExitChoice } from "../scene/moments";
import { firstPicture, parseStageCapabilities } from "../visual/stageProtocol";
import { withoutLayerMarks } from "../scene/layerMarks";
import { learnPlayer, sentTheme } from "../visual/olderPlayer";
import { OldTemplatesNote } from "../visual/OldTemplatesNote";
import { canHotSwap, PREVIEW_SWAP_LIMIT_BYTES, previewAssetSignature } from "../scene/preview-swap";
import { momentForStep } from "../scene/moments";
import { useStage } from "../visual/stageSession";
import { carriedOver, inboundWays, leadInChains, playerLeadIn } from "../scene/leadIn";
import { EffectStage } from "../visual/EffectStage";
import { CameraOnStage } from "../visual/CameraStage";
import { askedStep } from "../visual/selectedStep";
import { scrubModeFor, type EffectTarget } from "../visual/effectTarget";

const ASPECTS = [
  { id: "project", label: "project" },
  { id: "16:9", label: "16:9" },
  { id: "4:3", label: "4:3" },
  { id: "21:9", label: "21:9" },
] as const;

type AspectId = (typeof ASPECTS)[number]["id"];
type SlotId = "a" | "b";

function withVisualEdit(url: string): string {
  return `${url}${url.includes("?") ? "&" : "?"}visual_edit=1`;
}

/** How long the moment cards wait for a page on its way in. Less than a page
 * that loads but never draws is given (`firstPicture`): the page before it is
 * still there to draw them. */
const CARDS_WAIT_MS = 8_000;

let generationCounter = 0;
function nextGeneration(): string {
  generationCounter += 1;
  return `g${Date.now()}-${generationCounter}`;
}

function generationFromUrl(url: string): string | null {
  const match = url.match(/\/still\/([^/]+)\/player\.html/);
  return match ? match[1] : null;
}

function aspectRatio(id: AspectId, projectWidth: number, projectHeight: number): string {
  if (id === "project") return `${projectWidth} / ${projectHeight}`;
  if (id === "4:3") return "4 / 3";
  if (id === "21:9") return "21 / 9";
  return "16 / 9";
}

export function StepPreview({
  scene,
  step,
  stepIndex,
}: {
  scene: Scene;
  step: Step | undefined;
  stepIndex: number;
}) {
  const bannerSlot = useContext(BannerSlotContext);
  const snapshot = useEditor((state) => state.snapshot);
  const api = useEditor((state) => state.api);
  const infoMock = useEditor((state) => state.infoMock);
  const visualEditMode = useEditor((state) => state.visualEditMode);
  const [visible, setVisible] = useState(true);
  const [aspect, setAspect] = useState<AspectId>("project");
  const [stateAt, setStateAt] = useState<VisualStateAt | null>(null);
  const [fromState, setFromState] = useState<VisualStateAt | null>(null);
  const [slotUrls, setSlotUrls] = useState<Record<SlotId, string>>({ a: "", b: "" });
  const [visibleSlot, setVisibleSlot] = useState<SlotId>("a");
  const [error, setError] = useState<unknown>(null);
  const [playing, setPlaying] = useState(false);
  const [hotspotViewIndex, setHotspotViewIndex] = useState(0);
  // The theme each player was last given. What the player says of its frames
  // counts for this theme only (#qra592sy).
  const [slotThemes, setSlotThemes] = useState<Record<SlotId, string>>({ a: "", b: "" });
  const slotThemesRef = useRef(slotThemes);
  // The cards wait for the still below when only the theme went ahead of it.
  const cardsBehind = useRef(false);
  const swapSupported = useRef(false);
  const swapCapabilities = useRef<{ max: number } | null>(null);
  const loadedAssetSignature = useRef("");
  // The project a refused swap is being reloaded for ("" when none is), and
  // the last one that was: the reload settles it, or says what is wrong.
  const reloading = useRef("");
  const reloadedFor = useRef("");
  const [reloadTick, setReloadTick] = useState(0);
  const hotspotEdit = useHotspotEdit();
  const frameA = useRef<HTMLIFrameElement>(null);
  const frameB = useRef<HTMLIFrameElement>(null);
  const slotUrlsRef = useRef<Record<SlotId, string>>({ a: "", b: "" });
  const visibleSlotRef = useRef<SlotId>("a");
  const stateAtRef = useRef<VisualStateAt | null>(null);
  // The scene, step and end choice `stateAtRef` was built for.
  const stateForRef = useRef("");
  // The scenes whose stage this scene opens on (#9xu2ziyg), sent with the
  // state it was built from; only to a player with `still_lead_in`.
  const leadInRef = useRef<string[]>([]);
  const stillLeadIn = useStage((state) => state.stillLeadIn);
  // Joined, so the state is built again only when the chain itself changes
  // (not when a scene nothing leads into learns the player's capabilities).
  const leadInKey = snapshot?.project ? playerLeadIn(snapshot.project, scene.id, stillLeadIn).join("\u0000") : "";
  const generation = useRef(0);
  const contentKey = useRef("");
  const loadedScreens = useRef("");
  const pointerDown = useRef(false);
  // The scene's end choice has no step: the player is asked for the moment
  // one past the last step, where its answers are on the stage.
  const [exitSelected] = useSceneExitSelected();
  const exit = showsExitChoice(groupSceneMoments(scene.steps, scene.exit), stepIndex, exitSelected);
  const shownIndex = exit ? scene.steps.length : stepIndex;
  const shownKey = `${scene.id}\u0000${step?.id ?? ""}\u0000${exit ? 1 : 0}`;
  // The zones moment on the stage (not the end choice that shares its index),
  // and the zone edit session ends when the selection leaves it (F3).
  const shownSelection: StageSelection = { sceneId: scene.id, stepId: step?.id ?? null, stepType: step?.type ?? null, exitShown: exit };
  const zonesShown = hotspotsStepShown(shownSelection) != null;
  const editScene = useRef(scene.id);
  useEffect(() => {
    const editing = useHotspotEdit.getState();
    if (endsHotspotEdit({ sceneId: editScene.current, stepId: editing.stepId }, shownSelection)) editing.clear();
    editScene.current = scene.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.id, step?.id, step?.type, exit]);
  const exitRef = useRef(exit);
  exitRef.current = exit;
  // «Как видит игрок» on a zones moment: the still's zones take the mouse and
  // keys as in the game (`play`, still_play_version 1, #hmr64dus).
  const play = stillPlays(hotspotEdit.playerView, zonesShown);
  const playRef = useRef(play);
  playRef.current = play;
  // Keys go to the game only from a focused frame: the mode's button keeps the
  // focus in the editor otherwise (Space/Tab/H did nothing, #hmr64dus).
  useEffect(() => {
    if (play) frameFor(visibleSlotRef.current)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play]);
  // The last zone clicked «Как видит игрок» (still_play_version 2, #zaukrwkt):
  // the editor says what the game would do. Only the editor's state: the
  // project is untouched. Gone when the mode ends or another moment is shown;
  // the next click replaces it.
  const [zoneVisit, setZoneVisit] = useState<HotspotVisit | null>(null);
  useEffect(() => setZoneVisit(null), [play, shownKey]);
  // The effect opened from a chip of this moment (frame 08).
  const openedEffect = useStage((state) => state.effect);
  const effect = effectInMoment(openedEffect, scene, stepIndex);
  useEffect(() => {
    if (openedEffect && !effect) useStage.setState({ effect: null });
  }, [openedEffect, effect]);
  const cameraView = useStage((state) => state.cameraView);
  const aiming = effect?.kind === "camera" && cameraView === "aim";
  // Back from watching the move to aiming: show the moment again.
  const wasAiming = useRef(aiming);
  useEffect(() => {
    if (aiming && !wasAiming.current && slotUrlsRef.current[visibleSlotRef.current]) sendStateTo(visibleSlotRef.current);
    wasAiming.current = aiming;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiming]);
  // Closing it, or opening another chip, settles the stage on the moment
  // again: a scrubbed pose never stays under the next chip.
  const effectKey = effect ? `${effect.stepId}\u0000${effect.kind}` : "";
  const hadEffect = useRef("");
  useEffect(() => {
    // A chip that scrubs asks the player for its own picture; the others (and the
    // camera, which opens aiming) get the settled moment.
    const scrubsItself = effect != null && effect.kind !== "camera" && scrubModeFor(effect.kind, true, useStage.getState().sceneScrub) === "scrub";
    if (hadEffect.current && hadEffect.current !== effectKey && !scrubsItself && slotUrlsRef.current[visibleSlotRef.current]) sendStateTo(visibleSlotRef.current);
    hadEffect.current = effectKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectKey]);

  const projectWidth = Number((snapshot?.theme?.screen as Record<string, unknown> | undefined)?.base_width ?? 1280);
  const projectHeight = Number((snapshot?.theme?.screen as Record<string, unknown> | undefined)?.base_height ?? 720);
  // A player from before `keep_layer` gets a copy without it (and refuses the
  // project otherwise); the note above the stage says what looks different.
  const keepsLayers = useStage((state) => state.keepsLayers);
  const projectNow = snapshot?.project ?? null;
  const previewProject = useMemo(() => (projectNow && keepsLayers === false ? withoutLayerMarks(projectNow) : projectNow), [projectNow, keepsLayers]);
  const layersDiffer = previewProject !== projectNow;
  const projectJson = JSON.stringify(previewProject);
  const themeJson = JSON.stringify(snapshot?.theme ?? null);
  const screensJson = JSON.stringify(snapshot?.screens ?? null);
  // What the still below is built from. The frame says `data-still-settled`
  // once the player has been sent the state for exactly this (tests wait on it
  // instead of on time).
  const wantedStill = stillRequestKey([projectJson, themeJson, screensJson, scene.id, step?.id ?? "", shownIndex, hotspotViewIndex, hotspotEdit.stepId ?? "", hotspotEdit.path, hotspotEdit.index ?? -1, hotspotEdit.tool, reloadTick, leadInKey, infoMock ? 1 : 0, play ? 1 : 0]);
  const [sentStill, setSentStill] = useState("");
  const pendingStill = useRef("");

  function frameFor(slot: SlotId) {
    return slot === "a" ? frameA.current : frameB.current;
  }

  function setSlotUrl(slot: SlotId, url: string) {
    slotUrlsRef.current = { ...slotUrlsRef.current, [slot]: url };
    setSlotUrls((current) => ({ ...current, [slot]: url }));
  }

  function setSlotTheme(slot: SlotId, theme: string) {
    slotThemesRef.current = { ...slotThemesRef.current, [slot]: theme };
    setSlotThemes(slotThemesRef.current);
  }

  // What the stage should show now, for a page that comes in after its render.
  const latestKey = useRef("");
  latestKey.current = `${projectJson}\n${themeJson}\n${screensJson}`;
  const cardsWait = useRef<{ timer: number; over: boolean }>({ timer: 0, over: false });

  /** The page on the stage will be replaced: its pictures of the moments would
   * be of the look before, and drawn again by the next one (#z38hucpw). */
  function holdCards() {
    const wait = cardsWait.current;
    // After a page that never came they do not wait again, until one does.
    if (wait.over) return;
    stills.hold();
    if (wait.timer) return;
    wait.timer = window.setTimeout(() => {
      cardsWait.current = { timer: 0, over: true };
      stills.release();
    }, CARDS_WAIT_MS);
  }

  /** The page on the stage stays, unless another one is still loading. */
  function releaseCards() {
    if (slotUrlsRef.current[visibleSlotRef.current === "a" ? "b" : "a"]) return;
    window.clearTimeout(cardsWait.current.timer);
    cardsWait.current.timer = 0;
    stills.release();
  }

  /** Whether the player on the stage takes the project as it is now in place:
   * no reload, no new slot. */
  function swaps(): boolean {
    return screensJson === loadedScreens.current && canHotSwap({
      supported: swapSupported.current,
      currentUrl: slotUrlsRef.current[visibleSlotRef.current] ?? "",
      projectJson,
      themeJson,
      limit: swapCapabilities.current?.max ?? PREVIEW_SWAP_LIMIT_BYTES,
      assetsUnchanged: loadedAssetSignature.current === previewAssetSignature(snapshot?.assets ?? []),
    });
  }

  /** screens_json is carried too; the player rejects a changed screens snapshot
   * and the editor reloads the iframe (screens data is immutable in the loaded
   * bundle and menus cache its text). */
  function swapStage() {
    const slot = visibleSlotRef.current;
    const theme = sentTheme(themeJson);
    frameFor(slot)?.contentWindow?.postMessage(
      {
        type: "swap_project",
        project_json: projectJson,
        theme_json: theme,
        screens_json: screensJson,
        asset_credits_json: assetCreditsJson(projectJson, theme, snapshot?.assets ?? []),
      },
      "*",
    );
    contentKey.current = `${projectJson}\n${themeJson}\n${screensJson}`;
    setSlotTheme(slot, themeJson);
  }

  /** The editing frame shows every answer of a choice, also those a condition
   * hides (`all_answers`); «Как видит игрок» shows what the game does. */
  function sendStateTo(slot: SlotId) {
    const target = stateAtRef.current;
    const asked = askedStep(scene.steps, step, exitRef.current);
    if (!target || !asked) return;
    frameFor(slot)?.contentWindow?.postMessage(
      { type: "show_state", scene: scene.id, ...asked, ...(exitRef.current ? { exit: true } : {}), ...(leadInRef.current.length ? { lead_in: leadInRef.current } : {}), ...(playRef.current ? { play: true } : { all_answers: true }), still: true, state: target, mock: infoMock },
      "*",
    );
  }

  async function onSlotLoad(slot: SlotId) {
    const loaded = slotUrlsRef.current[slot];
    const frame = frameFor(slot)?.contentWindow;
    if (slot !== visibleSlotRef.current && frame && loaded.includes("still=1")) {
      sendStateTo(slot);
      await firstPicture(frame);
      // A newer preview took the slot, or it is gone.
      if (slotUrlsRef.current[slot] !== loaded || !frameFor(slot)) return;
    }
    if (slot !== visibleSlotRef.current) swapSupported.current = false;
    const previous = visibleSlotRef.current;
    const url = slotUrlsRef.current[slot];
    if (slot !== previous) {
      visibleSlotRef.current = slot;
      reloading.current = "";
      setVisibleSlot(slot);
      setError(null);
      // Drop the old frame (and its generation) once the preloaded one is shown.
      setSlotUrl(previous, "");
      // The cards ask this page once it says what it can do; not the one gone.
      disconnectStills(frameA);
      cardsWait.current.over = false;
      // Out of date already: they go on waiting for what the next run decides.
      if (contentKey.current === latestKey.current) releaseCards();
      const gen = generationFromUrl(url);
      if (gen) void api.previewStillCleanup({ keep: [gen] });
    }
    sendStateTo(slot);
    if (slot === visibleSlotRef.current && pendingStill.current) setSentStill(pendingStill.current);
    frameFor(slot)?.contentWindow?.postMessage({ type: "preview_capabilities_request" }, "*");
  }

  useEffect(() => () => {
    disconnectStills(frameA);
    window.clearTimeout(cardsWait.current.timer);
    stills.release();
  }, []);

  useEffect(() => {
    setHotspotViewIndex(0);
  }, [scene.id, step?.id]);

  useEffect(() => {
    if (hotspotEdit.stepId !== step?.id) return;
    const match = /^views\[(\d+)\]\.hotspots$/.exec(hotspotEdit.path);
    if (match) setHotspotViewIndex(Number(match[1]));
  }, [hotspotEdit.stepId, hotspotEdit.path, step?.id]);

  // Send edit-mode changes into the already loaded preview, only with the
  // state built for this moment: leaving a scene ends the zone edit before its
  // new state is built, and the old one must not go out under the new name.
  useEffect(() => {
    if (stateForRef.current !== shownKey) return;
    if (slotUrlsRef.current[visibleSlotRef.current]) sendStateTo(visibleSlotRef.current);
  }, [hotspotEdit.stepId, hotspotEdit.path, hotspotEdit.index, hotspotEdit.tool, reloadTick]);

  // Preview -> step edits and investigation view navigation.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameFor(visibleSlotRef.current)?.contentWindow) return;
      const data = event.data as {
        type?: string; direction?: string; message?: string;
        swap_project?: boolean; max_swap_bytes?: number;
      } | null;
      if (!data) return;
      if (isHotspotVisit(data)) {
        if (playRef.current && data.scene === scene.id && data.step === stepIndex) setZoneVisit(data);
        return;
      }
      if (data.type === "vn-preview-capabilities") {
        useStage.setState({ keepsLayers: (parseStageCapabilities(data)?.spriteLayer ?? 0) >= 1 });
        swapSupported.current = Boolean(data.swap_project);
        swapCapabilities.current = { max: Number(data.max_swap_bytes ?? PREVIEW_SWAP_LIMIT_BYTES) };
        // The player on the stage also draws the stills on the moment cards.
        connectStills(frameA, event.source as Window, slotUrlsRef.current[visibleSlotRef.current], data);
        return;
      }
      if (data.type === "vn-preview-error" && data.message) {
        // Any refused hot-swap (also the player's limit of them) falls back to
        // one bundle reload so a stale bundle/asset set cannot wedge the
        // preview until a manual reload. What goes away by itself is not said
        // (#7auctwe3); what the reload meets is.
        if (reloading.current) return;
        if (swapSupported.current && reloadedFor.current !== latestKey.current) {
          reloading.current = latestKey.current;
          reloadedFor.current = latestKey.current;
          swapSupported.current = false;
          contentKey.current = "";
          setSlotTheme(visibleSlotRef.current, "");
          setReloadTick((tick) => tick + 1);
          return;
        }
        setError(data.message);
        return;
      }
      if (data.type === "hotspot_nav" && step?.type === "hotspots" && !exitRef.current) {
        const hs = step as unknown as { views?: Array<{ id: string; nav?: { left?: string | null; right?: string | null; up?: string | null; down?: string | null } }> };
        if (!hs.views?.length) return;
        const current = hs.views[Math.min(hotspotViewIndex, hs.views.length - 1)];
        const targetId = current?.nav?.[data.direction as "left" | "right" | "up" | "down"];
        const nextIndex = hs.views.findIndex((view) => view.id === targetId);
        if (nextIndex >= 0) setHotspotViewIndex(nextIndex);
        return;
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [scene.id, stepIndex, step, hotspotViewIndex]);

  useEffect(() => {
    const down = (event: PointerEvent) => { pointerDown.current = pointerMayDrag(event.target as Element | null); };
    const up = () => { pointerDown.current = false; };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    // A choice made in a list ends any gesture, even one whose release never came.
    window.addEventListener("change", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("change", up, true);
    };
  }, []);

  // An edit of the theme alone goes to the player at once: until it is drawn,
  // the frames of the dialogue box and other theme elements are old, and the
  // stage takes no press (#qra592sy). The still below follows it as before.
  useEffect(() => {
    const given = slotThemesRef.current[visibleSlotRef.current];
    if (given === themeJson || contentKey.current !== `${projectJson}\n${given}\n${screensJson}`) return;
    if (stateForRef.current !== shownKey || !swaps()) return;
    swapStage();
    sendStateTo(visibleSlotRef.current);
    cardsBehind.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeJson]);

  // Debounced (150 ms) still state. Step/scene changes only send show_state into
  // the displayed player; content/theme changes prepare one new bundle into the
  // hidden A/B slot and swap on load (no remount, no black frame).
  useEffect(() => {
    if (!previewProject?.scenes) {
      releaseCards();
      return;
    }
    const project = previewProject;
    // From the edit on, not from the build below: edits in a row put that off.
    if (slotUrlsRef.current[visibleSlotRef.current] && contentKey.current !== latestKey.current && !swaps()) holdCards();
    const seq = generation.current + 1;
    generation.current = seq;
    const wanted = wantedStill;
    let cancelled = false;
    let timer = 0;
    const run = () => {
      // Never rebuild or repaint the preview while the artist is dragging a
      // step/option/variable (dnd-kit pointer gesture on a sibling panel).
      if (pointerDown.current) {
        timer = window.setTimeout(run, 40);
        return;
      }
      void (async () => {
        const key = `${projectJson}\n${themeJson}\n${screensJson}`;
        try {
          const leadIn = leadInKey ? leadInKey.split("\u0000") : [];
          const next = await visualStateAt(project, scene.id, shownIndex, leadIn, true);
          const prev = shownIndex > 0 ? await visualStateAt(project, scene.id, shownIndex - 1, leadIn) : null;
          if (cancelled || generation.current !== seq) return;
          // Enrich the mock/real player state with wasm-parsed rich runs and
          // resolved caption metadata (the source of truth is the line step).
          if (next.line) {
            let runs: RichRun[] | undefined;
            try {
              runs = (await parseRichText(next.line.text)).runs;
            } catch {
              runs = undefined;
            }
            const lineStep = step?.type === "line" ? (step as unknown as { presentation?: string; caption_style?: string }) : null;
            const caption = (lineStep?.presentation ?? next.line.presentation) === "caption";
            next.line.presentation = caption ? "caption" : "box";
            next.line.caption_style = caption ? (lineStep?.caption_style ?? next.line.caption_style ?? "default") : null;
            if (caption) {
              next.line.speaker = null;
              next.line.speaker_name = null;
              next.line.name_color = null;
            }
            next.line.runs = runs;
          }
          const enriched: VisualStateAt = next;
          if (next.choice?.length) {
            next.choice = await Promise.all(
              next.choice.map(async (option) => {
                try {
                  const runs = (await parseRichText(option.text)).runs;
                  return { ...option, runs } as typeof option & { runs?: RichRun[] };
                } catch {
                  return option;
                }
              }),
            );
          }
          if (step?.type === "hotspots" && !exit) {
            const hs = step as unknown as {
              hotspots?: VisualStateAt["hotspots"];
              views?: Array<{ id: string; background?: string | null; camera?: { zoom: number; x: number; y: number } | null; nav?: { left?: string | null; right?: string | null; up?: string | null; down?: string | null } | null; hotspots: VisualStateAt["hotspots"] }>;
            };
            if (hs.views?.length) {
              const view = hs.views[Math.min(hotspotViewIndex, hs.views.length - 1)] ?? hs.views[0];
              enriched.hotspots = view.hotspots ?? [];
              enriched.hotspotNav = view.nav ?? null;
              if (view.background) enriched.visual.background = view.background;
              if (view.camera) enriched.visual.camera = view.camera;
            } else {
              enriched.hotspots = hs.hotspots ?? [];
              enriched.hotspotNav = null;
            }
          }
          if (infoMock && typeof api.animationInfo === "function") {
            const paths = new Set<string>();
            const visual = next.visual;
            if (visual.background?.endsWith(".anim.json")) paths.add(visual.background);
            for (const sprite of Object.values(visual.sprites ?? {})) {
              if (sprite.asset?.endsWith(".anim.json")) paths.add(sprite.asset);
            }
            for (const item of Object.values(visual.inserts ?? {})) {
              if (item.asset?.endsWith(".anim.json")) paths.add(item.asset);
            }
            const talkMap: Record<string, Record<string, string>> = {};
            for (const character of Object.values(project.characters ?? {})) {
              if (character.talk && Object.keys(character.talk).length) {
                talkMap[character.id] = { ...character.talk };
                for (const path of Object.values(character.talk)) {
                  if (path.endsWith(".anim.json")) paths.add(path);
                }
              }
              for (const path of Object.values(character.expressions ?? {})) {
                if (path.endsWith(".anim.json")) paths.add(path);
              }
            }
            const animations: NonNullable<VisualStateAt["animations"]> = {};
            for (const path of paths) {
              try {
                const info = await api.animationInfo(path);
                const urls = (await Promise.all(info.frames.map((frame) => api.assetPreview(frame))))
                  .filter((url): url is string => Boolean(url));
                animations[path] = {
                  frames: urls,
                  delays_ms: info.delays_ms ?? null,
                  fps: info.fps ?? (info.source.kind === "sequence" ? info.source.fps : null),
                  mode: info.mode,
                  loop_start: info.loop_start,
                  rest_frame: info.rest_frame ?? null,
                  frame_count: info.frame_count,
                };
              } catch {
                // Keep the static fallback for this asset.
              }
            }
            enriched.animations = animations;
            enriched.talkMap = talkMap;
          }
          const styles = (snapshot?.theme as { captions?: { styles?: Record<string, unknown> } } | null)?.captions?.styles;
          const captionStyle = next.line?.presentation === "caption"
            ? ((styles?.[next.line.caption_style ?? "default"] ?? styles?.default ?? null) as Record<string, unknown> | null)
            : null;
          (enriched as VisualStateAt & { captionStyle?: unknown }).captionStyle = captionStyle;
          enriched.insertStyles = {
            ...(((DEFAULT_THEME as { inserts?: { styles?: Record<string, unknown> } }).inserts?.styles) ?? {}),
            ...(((snapshot?.theme as { inserts?: { styles?: Record<string, unknown> } } | null)?.inserts?.styles ?? {}) as Record<string, unknown>),
          };
          if (cancelled || generation.current !== seq) return;
          if (prev?.choice?.length) {
            next.assumed = withAfterChoice(next.assumed ?? [], t("preview.afterChoice"));
          }
          const displayed = visibleSlotRef.current;
          const currentUrl = slotUrlsRef.current[displayed];
          const contentChanged = key !== contentKey.current || !currentUrl;
          let nextUrl = currentUrl;
          let preloadSlot: SlotId | null = null;
          if (contentChanged && swaps()) {
            swapStage();
            releaseCards();
            stills.refresh();
          } else if (contentChanged) {
            const info = await api.previewStill({
              scene: scene.id,
              step_id: step?.id,
              play: false,
              project_json: projectJson,
              theme_json: themeJson,
              screens_json: screensJson,
              generation: nextGeneration(),
            });
            await learnPlayer(info);
            // Cancelled while it was built: the stage doesn't have this project
            // yet, so the next run has to send it.
            if (cancelled || generation.current !== seq) return;
            contentKey.current = key;
            loadedAssetSignature.current = previewAssetSignature(snapshot?.assets ?? []);
            loadedScreens.current = screensJson;
            nextUrl = withVisualEdit(info.url);
            if (!currentUrl) {
              preloadSlot = "a";
              setSlotTheme("a", themeJson);
              setSlotUrl("a", nextUrl);
            } else if (nextUrl !== currentUrl) {
              preloadSlot = displayed === "a" ? "b" : "a";
              setSlotTheme(preloadSlot, themeJson);
              setSlotUrl(preloadSlot, nextUrl);
            }
          }
          if (!contentChanged) releaseCards();
          if (!contentChanged && cardsBehind.current) stills.refresh();
          cardsBehind.current = false;
          stateAtRef.current = next;
          stateForRef.current = shownKey;
          leadInRef.current = leadIn;
          setStateAt(next);
          setFromState(prev);
          setError(null);
          pendingStill.current = wanted;
          if (!preloadSlot) {
            sendStateTo(displayed);
            setSentStill(wanted);
          }
        } catch (cause) {
          if (cancelled || generation.current !== seq) return;
          contentKey.current = key;
          reloading.current = "";
          releaseCards();
          setError(cause);
        }
      })();
    };
    timer = window.setTimeout(run, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [projectJson, themeJson, screensJson, scene.id, step?.id, stepIndex, shownIndex, api, snapshot?.project, infoMock, hotspotViewIndex, hotspotEdit.stepId, hotspotEdit.path, hotspotEdit.index, hotspotEdit.tool, reloadTick, leadInKey, wantedStill]);

  async function playMotion(which: Step | undefined = step) {
    const step = which;
    if (!step || playing) return;
    leaveStage();
    const duration = Number((step as { duration_ms?: number }).duration_ms ?? 0);
    setPlaying(true);
    if (infoMock) {
      const displayed = visibleSlotRef.current;
      frameFor(displayed)?.contentWindow?.postMessage(
        {
          type: "play_state",
          scene: scene.id,
          step: step.id,
          state: stateAt,
          from: fromState,
          motion: { kind: step.type, duration_ms: duration, easing: (step as { easing?: string }).easing ?? "linear", strength: (step as { strength?: number }).strength },
        },
        "*",
      );
      window.setTimeout(() => setPlaying(false), Math.max(120, duration + 120));
      return;
    }
    try {
      const playInfo = await api.previewStill({
        scene: scene.id,
        step_id: step.id,
        play: true,
        project_json: projectJson,
        theme_json: themeJson,
        screens_json: screensJson,
        generation: nextGeneration(),
      });
      const targetSlot: SlotId = visibleSlotRef.current === "a" ? "b" : "a";
      setSlotUrl(targetSlot, withVisualEdit(playInfo.url));
      window.setTimeout(async () => {
        try {
          const still = await api.previewStill({
            scene: scene.id,
            step_id: step.id,
            play: false,
            project_json: projectJson,
            theme_json: themeJson,
            screens_json: screensJson,
            generation: nextGeneration(),
          });
          const returnSlot: SlotId = visibleSlotRef.current === "a" ? "b" : "a";
          setSlotUrl(returnSlot, withVisualEdit(still.url));
          setPlaying(false);
        } catch {
          setPlaying(false);
        }
      }, Math.max(150, duration + 250));
    } catch (cause) {
      setPlaying(false);
      setError(cause);
    }
  }

  function playTransition() {
    leaveStage();
    if (infoMock && stateAt) {
      frameFor(visibleSlotRef.current)?.contentWindow?.postMessage({ type: "play_transition", state: stateAt, from: fromState }, "*");
    } else {
      void playMotion();
    }
  }

  /** ▶ on the bar of an effect that is not scrubbed. */
  function playEffect(target: EffectTarget) {
    if (target.kind === "sceneIn" || target.kind === "sceneOut") { playTransition(); return; }
    void playMotion(scene.steps.find((item) => item.id === target.stepId));
  }

  const canAnimate = step?.type === "camera" || step?.type === "camera_shake";
  const canPlayTransition = stepIndex > 0;
  /** Under the preview: where the stage says that every scene changed. */
  const [noteSlot, setNoteSlot] = useState<HTMLDivElement | null>(null);
  const [stageRef, gameFrameStyle] = useGameFrame(snapshot?.theme);
  const ratio = useMemo(() => aspectRatio(aspect, projectWidth, projectHeight), [aspect, projectWidth, projectHeight]);
  // Where the carried-over stage comes from, while the stage still shows some
  // of it (#9xu2ziyg), then the other assumptions: one line.
  const project = snapshot?.project;
  const ways = useMemo(
    () => (leadInKey && project ? inboundWays(project, scene.id, stillLeadIn) : []),
    [leadInKey, project, scene.id, stillLeadIn],
  );
  const leadWay = leadInRef.current.length ? ways[0] : undefined;
  // The line says there are other ways in only while they look different.
  const [waysDiffer, setWaysDiffer] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!project || ways.length < 2) { setWaysDiffer(false); return; }
    void leadInsDiffer(project, scene.id, shownIndex, leadInChains(project, scene.id, stillLeadIn))
      .then((differ) => { if (alive) setWaysDiffer(differ); })
      .catch(() => { if (alive) setWaysDiffer(false); });
    return () => { alive = false; };
  }, [project, scene.id, shownIndex, stillLeadIn, ways]);
  const carried = leadWay && project && stateAt ? carriedOver(scene.steps, Math.min(shownIndex, scene.steps.length - 1), stateAt.visual) : null;
  const leadIn = carried && project
    ? { what: carried, scene: project.scenes[leadWay!.from]?.title || leadWay!.from, way: leadWay!, ways: waysDiffer ? ways.length : 0 }
    : null;
  const titles = useMemo(
    () => Object.fromEntries(Object.values(project?.scenes ?? {}).map((item) => [item.id, item.title])),
    [project?.scenes],
  );
  const assumedLine = stateAt ? stageAssumedLine(leadIn, stateAt.assumed ?? [], scene, titles) : null;
  const assumedHint = stateAt ? stageAssumedLine(leadIn, stateAt.assumed ?? [], scene, titles, true) : null;
  const clickedZone = play && zoneVisit ? visitedZone(scene.steps[zoneVisit.step] as unknown as ZonesStepLike | undefined, zoneVisit) : null;
  const zoneNote = clickedZone && zoneVisit
    ? hotspotClickNote(clickedZone, scene.steps[zoneVisit.step] as unknown as ZonesStepLike, zoneVisit, (id) => titles[id] || id, (id) => (project ? variableLabel(project, id) : id))
    : null;

  const aspectLabel = (item: (typeof ASPECTS)[number]) => (item.id === "project" ? t("preview.projectAspect") : item.label);

  return (
    <section className={`panel step-preview-panel${visible ? "" : " collapsed"}`} data-testid="step-preview">
      {/* One row, so its parts share the room and never lie over each other. */}
      <div className="step-preview-bar">
      <div className="row spread step-preview-head">
        <strong>{t("preview.title")}</strong>
        <div className="row">
          {visible && canPlayTransition && (
            <button
              className="small"
              onClick={playTransition}
              disabled={playing || !stateAt}
              data-testid="preview-play-transition"
            >
              {t("preview.playTransition")}
            </button>
          )}
          {visible && play && (
            // The mode's toggle while it is on: out of the game frame, which
            // nothing but the click note covers (#cagsjbuh). Off from the
            // keyboard keeps the focus on the toggle, back in the zone toolbar.
            <button
              type="button"
              className="small active"
              aria-pressed={true}
              data-testid="hotspot-tool-player"
              onClick={(event) => {
                const keyboard = event.detail === 0;
                flushSync(() => useHotspotEdit.setState({ playerView: false }));
                if (keyboard) document.querySelector<HTMLElement>('[data-testid="hotspot-tool-player"]')?.focus();
              }}
            >
              ◉ {t("hotspots.toolPlayer")}
            </button>
          )}
          {visible && canAnimate && (
            <button className="small" onClick={() => void playMotion()} disabled={playing || !stateAt} data-testid="preview-play">
              {t("preview.playAnimation")}
            </button>
          )}
          </div>
      </div>
      {visible && <div ref={setNoteSlot} className="step-preview-note" data-testid="step-preview-note" />}
      {visible && (
        <div className="row step-preview-aspects" role="group" aria-label={t("preview.aspect")}>
          <span className="muted">{t("preview.aspect")}</span>
          {ASPECTS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`small${aspect === item.id ? " active" : ""}`}
              data-aspect={item.id}
              onClick={() => setAspect(item.id)}
            >
              {aspectLabel(item)}
            </button>
          ))}
          {/* Where the buttons have no room (styles.css shows one or the other). */}
          <select
            aria-label={t("preview.aspect")}
            title={t("preview.aspect")}
            value={aspect}
            data-testid="preview-aspect-select"
            onChange={(event) => setAspect(event.target.value as typeof aspect)}
          >
            {ASPECTS.map((item) => <option key={item.id} value={item.id}>{aspectLabel(item)}</option>)}
          </select>
        </div>
      )}
      </div>
      {visible && (
        <>
          {assumedLine && !play ? (
            <p className="muted preview-assumed" title={assumedHint ?? undefined} data-testid="preview-assumed">
              {assumedLine}
            </p>
          ) : null}
          {zoneNote ? (
            <p className="project-added-note hotspot-click-note" role="status" data-testid="hotspot-click-note" data-hotspot={zoneVisit?.hotspot_id}>
              {zoneNote}
            </p>
          ) : null}
          <OldTemplatesNote layers={layersDiffer} projectJson={projectJson} themeJson={themeJson} />
          {error !== null && (bannerSlot
            ? createPortal(<PreviewErrorNotice error={error} testId="preview-error" />, bannerSlot)
            : <PreviewErrorNotice error={error} testId="preview-error" />)}
          <div ref={stageRef} className={`step-preview-stage${aiming ? " camera-aim" : ""}`} style={{ aspectRatio: ratio }}>
            {(["a", "b"] as const).map((slot) =>
              slotUrls[slot] ? (
                <iframe
                  key={`slot-${slot}`}
                  ref={slot === "a" ? frameA : frameB}
                  className={`step-preview-frame${visibleSlot === slot ? "" : " step-preview-hidden"}`}
                  data-slot={slot}
                  data-testid={visibleSlot === slot ? "preview-frame" : `preview-frame-${slot}`}
                  data-still-settled={visibleSlot === slot && stillSettled(wantedStill, sentStill) ? "1" : "0"}
                  title={t("preview.frameTitle")}
                  src={slotUrls[slot]}
                  style={gameFrameStyle}
                  onLoad={() => void onSlotLoad(slot)}
                />
              ) : null,
            )}
            {zonesShown && step?.type === "hotspots" && (
              <HotspotEditOverlay
                scene={scene}
                step={step}
                stepIndex={stepIndex}
                viewIndex={hotspotViewIndex}
                stateAt={stateAt}
              />
            )}
            {!zonesShown && (
              <StoryStage
                noteSlot={noteSlot}
                sceneId={scene.id}
                stepIndex={stepIndex}
                stateAt={stateAt}
                choiceShown={exit || step?.type === "choice"}
                ending={exit}
                iframeRef={visibleSlot === "a" ? frameA : frameB}
                frameUrl={slotUrls[visibleSlot] ? `${visibleSlot}:${slotUrls[visibleSlot]}` : ""}
                drawnTheme={slotThemes[visibleSlot]}
              />
            )}
            {effect?.kind === "camera" && !zonesShown && (
              cameraView === "aim"
                ? <CameraOnStage sceneId={scene.id} stepId={effect.stepId} revision={stateAt} />
                : <button type="button" className="camera-aim-again" data-testid="camera-aim-again" onClick={() => useStage.setState({ cameraView: "aim" })}>{t("camera.aimAgain")}</button>
            )}
            {effect && !zonesShown && (
              <EffectStage sceneId={scene.id} effect={effect} revision={stateAt} onPlay={() => playEffect(effect)}
                idle={aiming}
                knownDurationMs={effect.kind === "camera" ? Number((scene.steps.find((item) => item.id === effect.stepId) as { duration_ms?: number | null } | undefined)?.duration_ms ?? 0) : 0}
                onWatch={effect.kind === "camera" ? () => { if (useStage.getState().cameraView !== "watch") useStage.setState({ cameraView: "watch" }); } : undefined} />
            )}
            {!slotUrls.a && !slotUrls.b && <span className="muted">{t("common.loadingPreview")}</span>}
          </div>
        </>
      )}
    </section>
  );
}

/** The opened effect while its moment is on the stage; null once the author
 * goes to another moment or scene. */
function effectInMoment(effect: EffectTarget | null, scene: Scene, stepIndex: number): EffectTarget | null {
  if (!effect) return null;
  const moments = groupSceneMoments(scene.steps, scene.exit);
  const here = momentForStep(moments, stepIndex);
  if (effect.kind === "sceneIn") return effect.stepId === scene.id && here === 0 ? effect : null;
  if (effect.kind === "sceneOut") return effect.stepId === scene.id && here === moments.length - 1 ? effect : null;
  const at = scene.steps.findIndex((item) => item.id === effect.stepId);
  return at >= 0 && momentForStep(moments, at) === here ? effect : null;
}
