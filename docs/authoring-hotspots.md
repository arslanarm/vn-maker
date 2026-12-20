# Author guide: hotspots and investigation mode

Hotspots are added with **Add step → Hotspots** and edited in the step
inspector and directly on the live preview. Everything here is set through
forms; the examples show what the editor stores.

## A hotspots step

A step is either a flat list of hotspots (`hotspots: [...]`) or multi-view
investigation (`views: [...]`) — never both.

```jsonc
{
  "type": "hotspots", "id": "roof_scan",
  "complete": "manual",                    // manual (default) | all_required
  "appear_transition": { "kind": "fade", "duration_ms": 150 },
  "hover_transition": { "kind": "dissolve", "duration_ms": 100 },
  "hotspots": [
    {
      "id": "door",                        // slug, unique within the step across all views
      "area": { "kind": "rect", "x": 0.62, "y": 0.18, "w": 0.16, "h": 0.62 },
      // or polygon: { "kind": "polygon", "points": [{ "x": 0.1, "y": 0.2 }, ...] }
      // or target:  { "kind": "sprite", "character": "anna" }
      //          or { "kind": "insert", "insert": "mug" }
      "tooltip": "Open the door",           // optional plain text
      "cursor": "pointer",                  // pointer | default | crosshair | help
      "hover_image": "assets/images/glow.png", // optional outline/glow over the area
      "condition": { "all": [] },           // hidden while false
      "effects": [],                        // applied on activation, before then
      "once": false,                        // remove after first activation
      "required": false,                    // counted for all_required / hint / progress
      "then": { "goto": "hallway" }         // {goto scene} | "continue" | { "examine": { "steps": [...] } }
    }
  ]
}
```

### Areas and targets

- **Rect / polygon** coordinates are `0..1` of the background image (the same
  world coordinates the camera uses). Rect: `0 ≤ x,y ≤ 1`, `w,h > 0`,
  `x+w ≤ 1`, `y+h ≤ 1`. Polygon: 3–64 points, simple (no self-intersection),
  non-zero area. Up to 64 hotspots per view.
- **Sprite target** (`character`) follows the currently drawn sprite rectangle,
  including position, expression/animation frame and camera. It is inactive
  while that sprite is not visible.
- **Insert target** (`insert`) follows the insert's drawn rectangle including
  its theme frame/padding (inserts are screen-space). It is inactive while the
  insert is not shown.
- A hotspot needs exactly one of `area` or `target`. Areas are covered by the
  camera zoom/pan/cover mapping; the validator warns when a hotspot may fall
  outside the visible frame at **16:9, 4:3 or 21:9** with the step camera.
- Hotspots are checked in declaration order; the later one wins when areas
  overlap (the validator warns about overlaps and tiny hotspots under 24×24 px
  at 1280×720).

### Behaviour on activation

`then` is required:

- `{ "goto": "scene_id" }` — leave to that scene (an arrow on the
  Map; scene transition priority applies as usual).
- `"continue"` — finish the step and go to the next step/exit.
- `{ "examine": { "steps": [...] } }` — show an inline linear sequence of steps
  on top of the current scene, then return to the same hotspots step with
  conditions, `once` and `visited` re-evaluated.

Allowed examine substeps: `line`, `insert_show`, `insert_hide`,
`scene_effect`, `camera`, `set`, `music`, `sound`. Interactive steps
(`hotspots`, `choice`, `jump`, nested examine), `background`, `show` and
`hide` are errors inside examine. Examine lines use the normal dialogue box
(including rich text, pauses, talking animations and transitions); the theme's
`hotspots.dialogue` setting (`hidden` default, or `keep` to keep the last line
and quick bar while waiting) only applies while waiting on the hotspot screen.

**Camera inside examine:** the player remembers the current camera before the
examine starts. `camera` substeps inside examine zoom/move normally; a `camera`
step with `wait: true` blocks like a camera wait and is always skippable by a
click. When the examine returns, the camera goes back to the remembered view
using the theme's `examine_camera_return_transition`: `none` (default cut) or
`slide` (interpolates back, direction ignored). Effects, inserts and variables
changed during examine persist unless you reset them (for example `scene_effect`
with zeros or `insert_hide`).

### Conditions, effects, once and visited

- `condition` filters the hotspot out while false; hidden hotspots are skipped
  by hover, clicks, focus and hidden again after load/rollback.
- `effects` (e.g. set a variable) run when the hotspot is activated, before
  `then`.
- `once: true` removes the hotspot after its first activation.
- Non-once hotspots stay clickable after activation and get the theme's
  visited look (dim/tint/mark). Visited state is per story state: it is saved,
  loaded and rolled back, and resets on New Game. Visited does not affect
  conditions.
- If **all** hotspots in the step (across all views) are filtered out, the step
  is skipped like an all-hidden choice and the story continues; the validator
  warns about it.

## Investigation mode: views, required objects, progress and hints

A step with `views` is a multi-view investigation screen:

```jsonc
{
  "type": "hotspots", "id": "hall", "complete": "all_required",
  "view_transition": { "kind": "slide", "duration_ms": 300, "easing": "ease_in_out", "skippable": true },
  "views": [
    { "id": "front", "background": "assets/images/hall_front.png",
      "camera": { "zoom": 1.0, "x": 0.5, "y": 0.5 },
      "nav": { "left": "stairs", "right": "door" },
      "hotspots": [ /* ... */ ] }
  ]
}
```

- 1–16 views; view ids are unique within the step. `background` is optional
  (defaults to the scene background) and may be an animated image. `camera`
  (`zoom` 1–8, `x`/`y` 0–1, default scene camera) behaves as the view's camera
  end state and is clamped like a camera step. `nav` links to existing view ids
  for the four directions; cycles are allowed. `views`/`view_transition` are
  errors on a flat hotspots step.
- `view_transition` on the step overrides the theme's `hotspots.view_transition`
  (built-in default: slide 300 ms ease_in_out, skippable). It uses any
  full-frame transition kind. Only the old and new view background+camera are
  composited; sprites, inserts and UI stay above. Hotspot overlays and nav
  arrows are hidden during the transition and the new view's appear when it
  settles.
- While stepping through views, the game's saved visual state (background and
  camera for save/load, rollback and still previews) follows the current view.
  After the step completes, the **last view's** background and camera remain,
  as if set by background/camera steps.
- Navigation arrows come from the theme (`hotspots.nav_arrows`, left/right
  default edge arrows plus optional up/down); if no image is set the player
  draws a simple chevron. Arrows are shown only when the current view has a
  link in that direction.
- **Keyboard in multi-view:** Left/Right switch views when linked; Up/Down
  switch when those links exist, otherwise move focus; Tab/Shift+Tab always
  move focus among hotspots in the current view; Enter activates the focused
  hotspot; Space shows all (it does not activate); H hides the in-game UI
  (markers, tooltips, focus ring, captions and quick bar) — H, any key or a
  click restores it without activating a hotspot; Esc or right-click pauses. During a view transition Left/Right/Up/Down are
  ignored, click/Enter/Space only finish a skippable transition without
  activating anything, and Esc/pause works. Switching views clears focus.
- **Save/load and rollback** store the current view, pending hotspots, visited
  set and examine state. Loading a save with a missing view falls back to the
  first view; missing hotspots are dropped; if nothing visible remains the step
  is skipped. Rollback restores the view and camera.

### Required objects and `complete`

Set `required: true` on hotspots that must be visited. `complete` is `manual`
(default) or `all_required`:

- `manual`: the step waits until a hotspot's `then` continues, jumps or
  examines-and-returns (a `"continue"` hotspot, a goto, or a non-continue
  examine that returns to the screen).
- `all_required`: the step waits until every required hotspot across all views
  has been visited. On activating the last unvisited required hotspot its
  `then` runs first: `goto` leaves to the target scene; `examine` runs and
  **on return** completes the step (the next step/exit runs instead of
  re-showing the hotspots); `continue` completes immediately. Non-required
  hotspots never block completion. If all required are already visited when
  the step is presented or loaded, it completes at once without flashing.
- Validation: `all_required` with zero required hotspots is an **error**; a
  required hotspot with a `condition` is a **warning** (completion may be
  impossible); a required hotspot whose `then` is `goto` gets a warning when it
  is not the only remaining required one (goto wins on activation, so
  completion may become unreachable).
- **Progress** (**Show the count**, Показывать счёт): `progress.show` defaults off and is
  shown only for `complete: "all_required"`; manual steps hide it. `format`
  uses `{done}` and `{total}` (default `{done}/{total}`, e.g. `1/2`), computed
  from visited required hotspots across all views. It is hidden during view
  transitions and examine lines and needs no extra save field.

### Hint button and quick-bar hint

The theme controls the hint button (`hotspots.hint_button`: optional picture and
picture when pointed at, position default top-right, size, opacity, fallback `?`)
and quick-bar action **Hint**; `hotspots.hint_seconds` (1–10, default 3) sets
how long the highlight lasts and `hotspots.hint_cooldown_seconds` (0–30, default
0) blocks re-use after a hint is shown.

- Eligible targets are unvisited `required: true` hotspots across all views
  that are currently visible/activatable (hidden targets are skipped). When
  none are left the hint button and the Hint quick-bar action are hidden.
- Selection is deterministic: the current view first (declaration order), then
  the step's view order and declaration order. If the target is in another
  view, the player switches to that view (same view transition rules) and
  highlights it after the transition settles; in the same view it highlights
  immediately.
- The highlight uses the theme's hotspot/focus outline or `hover_image` (and is
  independent of hover/focus) for `hint_seconds`; it does not activate or mark
  the hotspot visited. Switching view/target clears the previous highlight;
  save/load/rollback clears it (it is presentation only, never saved).
- Both the highlight timer and cooldown run in **game time** and pause while
  the pause menu or another menu (save/load/settings/backlog/drawer) is open.
  Cooldown starts when the hint is shown; the button is disabled/dimmed and
  clicks are ignored during it.

### Outline, hover image and tooltips

- Each hotspot can set a `hover_image` (hand-drawn outline/glow PNG). It is
  drawn aligned to the hotspot area bounding box (rect or polygon bbox) on
  hover; without an image the theme's `hotspots.outline` draws a stroke along
  the actual rect/polygon geometry (colour, width 0–8, opacity, optional fill).
- The theme's `hotspots.highlight`/`focus` blocks set fill/outline/glow/image
  and opacity for show-all, hover, focus and hint markers. Defaults keep
  highlights hidden until hover/focus/show-all; visited marks are visible.
  The optional `hotspots.hover_image`, `hotspots.visited.tint`/`mark`,
  `hotspots.hint_button.image`/`hover_image`, `hotspots.progress.background`,
  `hotspots.outline.fill` and highlight/focus colours are all set in the editor
  (see [Changing how hotspots look](#changing-how-hotspots-look)). The player
  does not draw the highlight/focus `glow` and `image` yet.
  `visited.tint` tints the base/highlight style only;
  hover and focus keep their own fill so keyboard focus stays visible, while
  `visited.dim` scales marker opacity and `visited.mark` is drawn for visited
  hotspots.
- Tooltips are plain text (no rich tags), shown near the hovered/focused
  hotspot, clamped inside the frame and wrapped to the theme's tooltip max
  width. Touch has no hover tooltip or cursor: a tap activates the topmost
  hotspot directly. The cursor changes over hotspots (pointer/default/crosshair/
  help) and arrows.

### Captions with a frame

Caption styles can add a decorative frame behind caption text:

```jsonc
"captions": { "styles": { "framed": {
  "size": 30, "color": "#ffffff", "position": { "x": 0.5, "y": 0.5 },
  "max_width": 0.68, "max_height": 0.42, "align": "center",
  "frame": { "image": "assets/images/frame.png", "mode": "stretch",
             "slice": { "left": 24, "right": 24, "top": 24, "bottom": 24, "scale": 1 },
             "padding": { "left": 52, "top": 34, "right": 52, "bottom": 34 },
             "opacity": 1.0, "color": "#281830" }
}}}
```

Choose the style on a caption line (`presentation: "caption"` +
`caption_style: "framed"`). Modes: `nine_slice` (uses slice/scale),
`fit` (whole frame scaled to fit the text block) and `stretch` (stretch to the
block). The frame is drawn behind the text sized to the text block plus
padding and may extend beyond it; text stays on top inside the padding. It
follows the caption position/max size/alignment/text scale and reflows **per
page** when a long caption paginates. A choice appearing over a caption hides
the caption and its frame as usual. Captions with a frame also show in still
previews and the editor preview. H hides all in-game UI including captions and
the quick bar; pressing H again or clicking while hidden restores it without
advancing.

### Tutorial recipe (no extra features)

A tutorial screen is just ordinary steps with the right theme styles:

1. Dim (and optionally blur) the scene with a `scene_effect` step
   (e.g. `dim: 0.45`, `duration_ms: 0`) — background only, sprites stay sharp.
2. Define a theme insert style `plain` with `frame: null`, `background: null`,
   `border.width: 0`, `shadow: null`, and show authored arrow PNGs with
   `insert_show` using that style. Arrows are drawn as-is; there is no rotation
   in this version, so draw each arrow at the angle you need.
3. Add a `line` with `presentation: "caption"` and a tutorial caption style
   (large centred text, no frame); arrows stay dimmed below and caption text is
   drawn above them.
4. Hide the arrows (`insert_hide`) and clear the dim/blur (`scene_effect` with
   zeros), then continue with dialogue or a hotspots investigation step.

## Changing how hotspots look

The look of hotspots is the same in the whole game. Open **Screens** (Экраны),
choose **In-game** (В игре), press **All settings…** (Все настройки…) and search
for *hotspot*. The same settings are found there with the search, or by choosing a hotspot on
the stage.

| Part | What you can set |
| --- | --- |
| **All hotspots shown** (Когда показаны все зоны), **Chosen hotspot** (Выбранная зона) | Colour, outline colour, see-through. |
| **Outline** (Контур) | Colour and thickness of the line, how see-through it is, the colour inside. |
| **Already visited** (Уже осмотренные) | How much fainter, colour, and a small mark such as a tick. |
| **Name by the pointer** (Название у курсора) | Font, letter size, colour and space between lines; the fill behind the name and how see-through it is; **Widest size** (Предел ширины), where a long name goes to a new line. |
| **How many are found** (Сколько найдено) | Whether the count is shown, its words, font and place, the fill behind it and how see-through that is. |
| **Hint button** (Кнопка подсказки) | Your own pictures, place, size, how long the hint stays and the wait before the next one. |
| **Arrow left / right / up / down** (Стрелка влево / вправо / вверх / вниз) | Your own pictures, place and size. |

Faded settings are not used by the game yet. Most of them are the extra looks of
the hint button.

In a story from an older VN-Maker a few of these were filled in, but the game did
not show them: the font and width of the name, the fill behind the count and how
see-through the outline is. They are empty after the upgrade, so your hotspots
look the same. Set them again if you want them.

## Input summary

- **Mouse:** move to hover (highlight, hover image, tooltip, cursor); left click
  activates the topmost hotspot; empty clicks do nothing; right-click opens the
  pause menu. No dragging.
- **Touch:** tap activates the topmost hotspot directly; use the quick bar's
  **Show hotspots** toggle to reveal all areas and **Hint** to get a hint.
- **Keyboard:** Tab/Shift+Tab and arrows move focus in a single view (focus ring
  + tooltip); Enter activates the focused hotspot; Space does **not** activate —
  hold it to show all hotspots; H hides the in-game UI (markers, tooltips,
  focus ring, captions and quick bar; any key or click restores it and never
  activates a hotspot while hidden); Esc pauses; F5/F9 quick save/load;
  PageUp/PageDown rollback/redo. While a blocking element/camera transition is
  active the same skippable-click rules as dialogue apply. On the web build the
  browser's Tab default is prevented so focus stays in the game canvas.
- **Quick bar:** on a hotspots screen the quick bar stays available and includes
  the **Show hotspots** toggle (pressed state while on) and **Hint** when the
  theme lists these actions. They are hidden on non-hotspot screens.

## Editor, preview and validation

- Click the hotspots moment in the strip. The zones are drawn on the big stage
  and their settings are in the panel beside it. In the editor a hotspot is
  called a **Zone** (Зона), named by its number and tooltip, for example
  **Zone 2 · Old key** (Зона 2 · Старый ключ). Step-by-step drawing is in
  [the editor guide](authoring-editor.md#hotspots-on-the-stage).
- The toolbar under the picture (**Draw zones**, Рисование зон) has
  **Rectangle** (Прямоугольник), **Free shape** (Свободная форма) and **Around
  …** (Вокруг: …) for each character or insert on the stage. With no zone
  selected, drawing makes a new zone and selects it. With a zone selected, the
  tool redraws that zone's area. Free shape follows the pointer and keeps up to
  64 points.
- Drag a zone to move it, drag its handles to resize a rectangle or move a
  point, double-click the selected free shape to add a point and Alt-click a
  point to remove it. Each zone is a named button: Tab reaches it, the arrows
  move it and **Delete** removes it.
- In the panel you can reorder zones (**Up**/**Down**, Выше/Ниже; later = on
  top) and set **Tooltip** (Подсказка), **Cursor** (Курсор), **On activation**
  (При активации: **Continue**, **Go to scene** or **Inline examine** — the
  `continue`/`goto`/`examine` above), **Condition** (Условие), **Required**
  (Обязательная), **Once** (Один раз), **Hover image / outline** and the zone
  in per cent (**Position and size**, Место и размер, or **Points**, Точки).
  **Transitions** (Переходы) holds the step's appear, hover and view
  transitions. The stage and the numbers stay in step; zooming the preview does
  not change the coordinates.
- **Zones on a camera step.** The stage shows the moment through its camera
  (zoom or pan). A zone you draw or move there is saved on the background
  picture, where the game checks it, so the game shows it exactly where you
  drew it. **Position and size** are per cent of the background, not of the
  zoomed view. A zone may reach outside the zoomed view; editing it never cuts
  off the part you can't see.
- **Hotspots drawn on a camera step in older editor versions.** Earlier, the
  editor saved a hotspot drawn on a step with a camera zoom or pan relative to
  the visible frame, so in the game it could end up in a different place. The
  editor now saves and shows hotspots on the background, exactly where the game
  checks them. If a hotspot on such a step is not where you drew it, move it
  back — the game will match what you see.
- **Show as player sees** (Как видит игрок) hides the editing handles and the
  zone tools, so nothing but the click note covers the game frame (the quick
  menu is fully visible). The pressed button moves to the **Step preview**
  (Превью шага) row. The mode lets you try the moment as the player: hover and tooltips, Tab/arrow focus,
  show-all (Space), hint, H and views/nav. A click marks the zone visited (a
  **Once** zone disappears) but stays on the moment: it does not run the zone's
  action. Instead, a note in the top-left corner of the preview says what the game would do, for
  example **In the game: goes to “Talking with Anna”** (В игре: переход к
  «Talking with Anna») or **In the game: done, required hotspots left: 1**. The
  note goes away on the next click, when you leave the mode or pick another
  moment, and it changes nothing in the project. Press the button again to go
  back to editing. **Aspect** (16:9 / 4:3 / 21:9) shows how the zones sit in
  other window shapes.
- Multi-view steps have a views editor (add/reorder; per-view background, camera,
  nav links, hotspot list), required/complete controls and a hint/progress
  preview. Examine substeps are edited as a small linear list (only the allowed
  kinds are offered).
- The look of hotspots is set in **Screens**, see
  [Changing how hotspots look](#changing-how-hotspots-look). To put **Show
  hotspots** and **Hint** on the quick bar, choose the **In-game** screen and use
  **Add element → Quick menu button** (Добавить элемент → Кнопка быстрого меню).
- Map arrows show hotspot `goto` targets labelled with the tooltip/id; continue
  and examine produce no scene edges. Validation reports structured problems
  (click to jump to the field): duplicate hotspot ids across views, bad
  rect/polygon geometry, area XOR target, unknown targets, unknown goto,
  all-hidden warnings, disallowed examine substeps, camera outside examine,
  transition field errors, tiny/overlap/aspect warnings and the
  required/`all_required` errors and warnings listed above. Export blocks
  errors.
