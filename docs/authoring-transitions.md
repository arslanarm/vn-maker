# Author guide: transitions

Transitions are set up with the shared **Transition** picker in the editor
(scene properties, jump steps, choice options, background/show/hide/insert
steps, and **Screens → Design → Advanced editors… → Transitions** for the whole
game; in Russian: Экраны → Дизайн → Дополнительные редакторы… →
Переходы). This guide explains what the fields
mean and how the player behaves; the examples show what the forms store.

## The shared Transition value

Every transition uses the same fields; leave a field empty to inherit it from
the theme/category default.

| Field | Meaning |
| --- | --- |
| `kind` | `none`, `fade`, `dissolve`, `slide`, `push`, `wipe`, `zoom`, `fade_zoom` (which kinds are allowed depends on where you use it — see the table below). |
| `duration_ms` | 0–5000 ms. `0` or `kind: "none"` is an instant cut. |
| `easing` | `linear`, `ease_in` (starts slow), `ease_out` (ends slow), `ease_in_out` (default, smooth at both ends). |
| `direction` | Source side: `left`, `right`, `up` (from the top), `down` (from the bottom) for slide/push/wipe; `in`/`out` for zoom/fade_zoom. |
| `color` | Full-frame `fade` only: the colour to fade through (`#rgb` or `#rrggbb`). |
| `phase` | Full-frame `fade` only: `out_in` (default — old scene fades to colour, then colour fades to the new scene) or `in` (cut to the new scene under the colour, then fade the colour out). |
| `scale_from` / `scale_to` | `zoom` / `fade_zoom` only, 0.1–4.0. |
| `skippable` | Default on. Click/Space/Enter finishes a blocking transition instantly without advancing the story; off = input ignored until it naturally ends. |
| `wait` | Elements only (show/hide/insert), default off. Makes the element transition block the story like a scene transition; an error on scene/background transitions. |

Allowed kinds by context:

| Where | Allowed kinds |
| --- | --- |
| Scene change, background change | `none`, `fade`, `dissolve`, `slide`, `push`, `wipe`, `zoom` |
| Show / hide (sprite or insert) | `none`, `fade`, `dissolve`, `slide`, `zoom`, `fade_zoom` |
| Move (position, height or size change) | `none`, `slide` |
| Expression change | `none`, `dissolve` |

Direction is a **source side**: for slide/push/wipe the new content comes from
that side (a wipe starts at that side); for hide the element exits toward that
side; move derives its direction from the old and new x/y position (a size
change animates together with it) and ignores `direction`.

Defaults for `zoom`/`fade_zoom`: full-frame `in` scales 0.92→1.0, `out` scales
1.08→1.0; show 0.92→1.0; hide 1.0→0.92. Explicit `scale_from`/`scale_to` are
used as given, except that a show transition always settles at scale 1.0:
validation warns about `scale_to` on show (the editor shows that warning) and
the player ignores it. Hide with explicit values uses them exactly. A hide
`zoom` only shrinks the element (default 1.0→0.92, no fade); use `fade_zoom` to
fade while zooming.

## Theme defaults and old themes

Transition defaults are **all `none`** (instant) for `scene`,
`background`, `show`, `hide`, `move` and `expression`; each category also has
its own `skippable` default (on). `theme.transitions.color` is the fallback
fade colour (default `#000000`).

A theme saved in the older v2 format with `scene_fade_ms > 0` is migrated: both
the `scene` and `background` defaults become `{kind:"fade", duration_ms:
scene_fade_ms, easing:"linear", color:<legacy colour>, phase:"in",
skippable:true}`. That keeps the old look — a scene change and a background
change inside a scene both fade in after a cut through the colour. If
`scene_fade_ms` was 0, defaults stay `none`. Open the story in the editor and
press **Save** to store it in the current format; the legacy field is not
written any more.

## Scene changes and priority

Scenes have `enter_transition` and optional `exit_transition` in Scene
properties. When a scene change happens, the player picks **one** transition
using this priority:

1. an explicit transition on the step/jump/choice option that causes the change
   (an explicit `kind:"none"` is an override and disables the effect);
2. the source scene's `exit_transition`;
3. the destination scene's `enter_transition`;
4. the theme's `transitions.scene` default.

Exit choice, branch and `goto` use the source exit first, then the target
enter, then the theme. A choice's `then:"continue"` has no transition of its
own (the editor shows a hint). Hotspot `goto` follows the same source
exit → target enter → theme rule. Step/option values merge field-wise over the
resolved lower layer, so you can override only `duration_ms` and inherit the
rest.

During a scene change the outgoing scene is captured as a **frozen** frame
(background + scene effects + camera + sprites + inserts, no dialogue/UI), then
the new scene renders live and the two are composited. Animated backgrounds on
the outgoing scene stop at the captured frame; animations in the incoming scene
start normally. Dialogue, typewriter and transitions' UI are hidden until the
transition settles.

## Background changes inside a scene

A background step has its own `transition` (inherits the theme `background`
default, which is instant unless the theme was migrated from v2). The old
background stays **live** alongside the new one until the transition ends: both
are drawn through the current camera and scene effects, animated old
backgrounds keep playing, then the combined background gets the scene effects
(blur/dim/tint/desaturate), and sprites, inserts and UI are drawn on top. Scene
effects do not reset when the background changes.

## Character and insert transitions

On a **show** step:

- not visible yet → `transition` (appearance; the sprite starts at the new
  position and size);
- visible and only the expression changes → `expression_transition`
  (`dissolve` smoothly cross-fades the old texture into the new one);
- visible and only the x/y position or size changes → `move_transition`
  (`slide` interpolates x, y and size together);
- visible and both the position/size and the expression change → both run
  together (`move_transition` and `expression_transition`);
- no change → no animation.

A **hide** step uses `transition`; direction is the side the sprite leaves
toward. Hide `zoom` defaults to shrinking from 1.0 to 0.92 (scale only, no
fade); use `fade_zoom` for a fade together with the zoom.

**Inserts** use the same transition shape on Show insert / Hide insert. The
theme insert frame/fill stays around the image during the transition. Showing
the same insert id again replaces it starting from its current interpolated
position/scale/alpha; a second transition on the same element starts from the
current visual state and replaces the old target.

## Blocking, clicks and saving

- Scene and background transitions **always block** the story (UI hidden, no
  advance until settled). Element transitions are non-blocking unless you set
  `wait: true`; non-blocking transitions continue while the next line shows.
- While blocking work is active, a click/Space/Enter finishes **skippable**
  blocking work and is consumed (it does not advance). Non-skippable work
  ignores clicks until it naturally completes. If several blocking things run
  together (for example a camera `wait` move and a transition), a click finishes
  all skippable ones; the story advances only after all blocking work is done.
- **Camera `wait`** is always skippable; skip and Reduce motion make it instant.
- **Reduce motion** and **Skip** make all transitions and camera waits instant,
  even non-skippable ones.
- Esc/right-click pause, F5/F9 quick save/load, opening a menu, saving or
  loading all settle active transitions first. Save/load/rollback never resume
  a transition mid-way: saves store the settled target state and loading or
  rolling back shows the settled frame. A skippable transition can be rolled
  back through; a non-skippable one refuses rollback until it ends.
- Still previews (`Play transition`, preview still) render the settled frame.

## Editor and Map

- **Scene properties → Transitions** has the scene's enter and exit
  transition pickers. Leaving a field empty shows the inherited theme value;
  use the reset button to inherit again.
- Every shared picker offers kind, direction, duration, easing, colour/phase
  (full-frame fade only), scale from/to (zoom/fade_zoom only), **Skippable** and
  **Wait** (elements only), a tiny animated thumbnail (respects Reduce motion),
  and inline validation.
- The **Map** (Карта) shows the resolved scene transition as a badge on the
  arrows between scenes: kind, duration, and a lock if the player can't skip it.
  Point at the badge to see the direction too. Jump and choice-option
  overrides show on their own edges
  when different from the scene default; scene property changes update the
  Map immediately.
- **Play transition** in the step preview plays the previous settled state into
  the current step, using the real player; the still preview shows the settled
  result.
- The effect marks on a moment card open that transition on the stage: an
  entrance, exit, move, expression change, background change, insert or camera
  move. A bar under the stage shows it part-way, drawn by the player; drag along
  it or press ▶. The panel has the kind, **Time** (0–5 s), **Pace**, **A click
  can skip it** and **Use for every …**, which makes it the theme default in one
  undo step (see [the editor guide](authoring-editor.md#effects-on-the-stage)).
  **Scene starts** and **Scene ends** scrub the scene change too: the bar
  blends the scene the story comes from (at its last moment) into the next one
  (at its first moment), with the transition the game would pick by the
  priority above. "Scene ends" goes to the first scene the ending leads to;
  "Scene starts" comes from the first scene that leads here, or from the
  transition colour for the start scene. A scene change without an effect says
  so on a grey bar. Shakes and blur/dim/tint have ▶ only. With Reduce motion the
  effect doesn't play by itself; dragging the bar still works. A player template
  older than this feature shows a still picture with a grey bar; one from
  before scene-change scrubbing keeps ▶ only for scene changes.

## Performance notes

A full-frame transition uses up to two frame-sized render targets while it is
active (about 7.4 MB at 720p, 16.6 MB at 1080p for the pair) and releases them
when it settles. Instant cuts (`none`, duration 0, Reduce motion, Skip) do not
allocate them. Element transitions do not need full-frame targets.

For QA reference, `scripts/perf/` measures a 1080p fixture (`perf_off`,
`perf_blur12`, `perf_blur24`). The QA box had **no usable GPU**, so the numbers
below are **software-renderer only** (native: Xvfb + Mesa software; web:
headless Chromium/SwiftShader) and are **not representative of a real GPU**:

| scene | native software 1080p | web SwiftShader 1080p |
| --- | --- | --- |
| blur off | ~58–63 fps | ~3–9 fps |
| blur 12 | ~26 fps | ~1.5–6.5 fps |
| blur 24 | ~21 fps | ~1–6 fps |

On software rendering background blur 12/24 is noticeably expensive (native
roughly halves–thirds the no-blur frame rate; web numbers fluctuate and are
dominated by 1080p software rasterisation). **Authors are advised to use blur
0 (the default) or a small radius** unless targeting hardware with a real GPU,
and to keep `reduce_motion`-friendly transitions short. Re-run `scripts/perf/` on a machine
with a GPU for hardware figures; software numbers should never be used to size
GPU budgets.

### Direct world rendering and the shared RT pool

Outside a scene transition the world is drawn straight to the screen; no
full-frame targets are created and no extra full-screen pass runs. A scene
transition takes its two full-frame targets from the shared render-target pool
(the same bounded pool the background blur uses) and returns them when it
settles; the pool keeps at most two free targets per size and four in total,
drops targets whose size was not requested in the previous frame, and drops
excess targets at the start of the next frame, never mid-frame. Instant cuts and element transitions allocate nothing.

Before/after in one session on the same software-only box using `scripts/perf/`
(native 1080p Xvfb + Mesa software; web 1920×1080 Chromium SwiftShader; "main"
= before this optimisation, "head" = direct world render + shared pool):

| scene | main native avg / fps | head native avg / fps | main web fps | head web fps |
| --- | --- | --- | --- | --- |
| `perf_off` | 12.6 ms / 79.5 | 3.9 ms / 256.6 | 14.1 | 24.6 |
| `perf_blur12` | 29.5 ms / 33.8 | 21.2 ms / 47.3 | 8.5 | 12.2 |
| `perf_blur24` | 38.9 ms / 25.7 | 28.1 ms / 35.5 | 10.5 | 11.4 |

Native RSS on a scene→transition→10 s static scenario (1080p release): main
194,604 kB after 2 s and after 10 s; head 195,436 kB after 2 s and after 10 s —
the transition targets are returned to the pool and dropped on the next
frames, but the OS RSS does not visibly shrink because glibc/GL retain the
pages.

These are software-renderer figures only; re-run `scripts/perf/` on hardware
with a GPU before drawing hardware conclusions.
