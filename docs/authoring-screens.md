# Screens, Extras, Jukebox and achievements

The optional root `screens.json` (`screens_version: 1`) holds the player's
screen content; `theme.json` controls how those screens look. Unknown keys are
rejected and assets/achievement references are validated at export.

## Splash, Help and Credits

```jsonc
{
  "screens_version": 1,
  "splash": [
    { "id": "studio", "text": "A work of fiction", "click_to_continue": true }
  ],
  "help": [
    { "id": "keys", "title": "Keyboard", "rows": [
      { "keys": "Space / Enter", "action": "Advance" }
    ] }
  ],
  "credits": [
    { "id": "main", "title": "Credits", "sections": [
      { "heading": "Story", "body": "By …" }
    ] }
  ]
}
```

Splash entries show in order before the title (`duration_ms` auto-advances;
`0`/omitted waits for click/Enter). Help and Credits tabs/sections come from
this file; empty help/credits hide their title-menu actions. Help with content
is also shown in the in-game pause menu (after Extras, before Settings); Back
returns to the pause menu.

## Extras tabs

Extras has three fixed collections: `jukebox`, `achievements`, `credits`.
`extras_order` sets their order; unknown or duplicate ids are validation
errors. Empty collections are hidden, and non-empty collections omitted from
`extras_order` are appended in the default order
(`jukebox`, `achievements`, `credits`). If all collections are empty the Extras
action is hidden. If `screens.json` would contain only `extras_order` (all
collections empty), it is not saved; the order is kept only while some
collection has content.

## Jukebox tracks and unlocks

```jsonc
"jukebox": { "tracks": [
  { "id": "theme", "title": "Crystal Cave",
    "asset": "assets/audio/theme.ogg", "loop": true,
    "requires_achievement": null },
  { "id": "bonus", "title": "Completion Sound",
    "asset": "assets/audio/chime.mp3", "loop": false,
    "requires_achievement": "rooftop_talk" }
] }
```

- `asset` must be an audio file present in the project (`ogg`/`wav` on native;
  export converts `mp3` to `ogg`). MP3→OGG conversion trims the LAME/Xing (Info)
  encoder delay and padding (or the standard 529-sample decoder delay when a
  file has no tag), so looping MP3s do not get an audible seam. OGG is still
  recommended for seamless loops because it is played directly without
  transcoding; MP3 works too after conversion.
- `loop` sets the loop toggle's initial state when the track starts.
- `requires_achievement` is `null` or an achievement id from `achievements`.
  A locked track shows the theme's `extras.achievements.locked_text` (default
  `"???"`) and cannot be played. Unlocks are global and checked live, so a
  track becomes playable as soon as its achievement unlocks.
- Playback uses the music bus, so master volume, music volume and mute-all
  apply. The jukebox volume slider edits the same persistent music-volume
  setting as Settings (there is no separate jukebox volume).
- Entering the Jukebox suspends the current title/in-game music; leaving the
  Jukebox or Extras stops the jukebox and restores the previous music asset and
  loop setting. The progress bar is display-only (seeking is not supported).
- Transport controls and track rows use the release-activated button rule and
  arrow/Enter keyboard focus; reduce motion has no animated transport effects.

## Achievements

```jsonc
"achievements": [
  { "id": "rooftop_talk", "title": "At the rooftop",
    "description": "Talk to Anna on the rooftop.", "hidden": false,
    "condition": { "all": [
      { "variable": "met_anna", "op": "eq", "value": true }
    ] } }
]
```

Conditions reuse story variables and are evaluated after state changes.
Unlocked ids persist globally (persistent v2) and are never undone by load or
rollback. Hidden achievements show `extras.achievements.locked_text` until
unlocked; the Extras gallery shows unlocked, locked and hidden cards.

## In-game ADV mode and the drawer quick menu

`theme.dialogue.mode: "adv"` draws dialogue without a box/border/padding over a
bottom gradient (`dialogue.adv.gradient`: `height`, `top_opacity`,
`bottom_opacity`, `color`). `dialogue.adv` controls the look:

- `name_style` / `text_style`: font role, colour, size and line spacing
  (`text_scale` multiplies the ADV font size; text wraps to `text_width` at
  `position` and paginates inside the gradient band, never clipping). In box
  mode `text_scale` scales only the dialogue text, not the speaker name/plate;
  text wraps inside the box and each page keeps at least two lines at every
  allowed scale (the default size slider 1.0/1.25/1.5).
- `show_name`: draw the speaker name (character `name_color` when set, else
  `name_style.color`) using the `fonts.name` role.
- `quote_open` / `quote_close` (default `«` / `»`): wrapped around spoken lines
  only; narration and captions are never quoted. Box mode is unchanged.
- `continue_indicator`: `glyph`, `font`, `color`, `size`, `anchor`,
  `position` (fractions of the content area), optional `image`, and `pulse`.
  The optional image is editable in Theme → Design → Dialogue on a clean theme.
  Reduce motion disables the pulse. Captions and inserts keep their own
  rendering.

`theme.quick_bar.mode` selects the in-game quick menu:

- `inline` (default): the strip inside the dialogue box, unchanged.
- `drawer`: hides the inline strip, shows the vertical `MENU` handle
  (`quick_bar.drawer.handle`: width, height, offset_y, style, `label_key`), and
  slides in a side panel (`side`, `width`, `max_height`, `margin`, `frame`
  9-slice style, `item` variant/gap/align, `open_ms`). The handle or **Q**
  toggles it; **Esc**, **Q**, the handle, or a click outside closes it. While
  open, auto/skip timers pause and every click is consumed; a click under the
  panel or an outside-close click never advances the story. Up/Down move focus
  through enabled items, Enter/Space activates, and focus returns to the story
  on close. Reduce motion makes open/close instant.
- `hidden`: no quick bar at all; keyboard shortcuts (F5/F9/Esc/PageUp/…) still
  work.

All modes share one availability table: quick-save is disabled at End/Blank;
quick-load without a quick save; backlog when empty; save without resumable
state; load with no save slots; settings always; auto at Choice/End; skip at
Choice/End or when nothing is skippable. Disabled items use the button
`disabled` style, ignore hover/press/click/sounds and are skipped by focus;
active Auto/Skip uses the `pressed` style, and buttons act on release.

`examples/demo/theme-adv.json` is the demo's second theme with ADV + drawer
enabled (the main `theme.json` stays box + inline). To try it, copy the demo to
a temp folder and replace `theme.json` with `theme-adv.json` before packing:

```
cp -r examples/demo /tmp/demo-adv
cp /tmp/demo-adv/theme-adv.json /tmp/demo-adv/theme.json
cargo run -p vn-export --example pack -- /tmp/demo-adv /tmp/demo-adv.vnb
cargo run -p vn-player --features runtime --release -- /tmp/demo-adv.vnb --start-scene rooftop
```


## In-game keys: Screenshot, Skip and Hide UI

- **S** captures the current frame (in-game or in any menu, including during a
  transition, without settling it) as a PNG. Native saves it under the game's
  user data directory in `screenshots/screenshot-YYYYMMDD-HHMMSS-mmm.png`
  (same data-dir rules as saves); web downloads it through
  `vn_screenshot.js`. The "Screenshot saved"/"Screenshot downloaded" toast is
  queued after the capture, so it never appears in the image. On failure a
  toast shows the error. Strings: `strings.toasts.screenshot_saved`,
  `screenshot_downloaded`, `screenshot_failed` (the last contains `{error}`).
- **H** hides the in-game UI: box/ADV text, captions, choices, quick bar/drawer
  handle, continue indicator, hotspot markers/hint/arrows and toasts. The same
  global hide state covers dialogue, hotspots and ADV. Any other key or click
  restores it and is consumed (it never advances the story or activates a
  hotspot); **S** while hidden captures a UI-free screenshot and keeps the UI
  hidden.
- **F11 / Alt+Enter (desktop)** toggle fullscreen from any screen (title,
  story, menus, Options, Extras, splash, hotspots), flip the saved
  `settings.fullscreen`, update the Options → Fullscreen row immediately, and
  show a short toast (`strings.toasts.fullscreen` / `windowed`, defaults
  "Fullscreen" / "Windowed"). Alt+Enter never confirms, advances the story or
  activates a focused button. Leaving fullscreen requests the last usable
  windowed size (or the theme base size) through the normal resize path so
  dialogue re-lays out without text loss. On web F11 stays the browser's own
  fullscreen (not swallowed) and Alt+Enter is ignored; the Options row is
  disabled and shows `strings.settings.fullscreen_web_hint` (default "Use F11 /
  browser fullscreen"). A quick Alt+Enter tap inside one frame still counts as
  Alt+Enter, not plain Enter.
- **Tab** toggles Skip (same as the quick-menu Skip button, same availability
  rule and SKIP badge). It does nothing in menus, on the hotspots screen (Tab
  moves focus there), or when Skip is unavailable (choices/end/unskippable
  line).

## Menu backdrop blur and dim

`menus.chrome.backdrop` controls the frozen game frame behind menus opened over
the game (in-game pause menu, Save/Load, Settings/Options, Backlog, Extras and
Help):

```jsonc
"menus": { "chrome": { "backdrop": {
  "game_frame_blur": 12.0,   // logical pixels, clamped to 24
  "game_frame_dim": 0.25     // 0..1 black overlay
} } }
```

- Defaults are `0` / `0`: the menus look unchanged.
- `game_frame_blur > 0` captures the game frame once when the menu opens,
  renders it into a reduced-resolution pooled render target and blurs it with
  the player's separable blur; the blurred frame is reused for every sub-menu
  while it stays open and is frozen behind the menu. A window resize rescales
  the frozen frame (no new capture). The radius is capped at **24** logical
  pixels (the shader kernel is 49 taps).
- `game_frame_blur: 0` with `game_frame_dim > 0` only dims the live game frame.
- If the render target or blur shader is unavailable, the player logs a
  one-time warning and falls back to `game_frame_dim` for that menu; no crash.
- Title and splash screens have no game frame behind them and are unaffected.
- `examples/demo/theme-adv.json` enables a modest blur (12) + dim (0.25); the
  main demo `theme.json` keeps both at 0.

## Web loading screen

The exported browser game shows a loading overlay before the first game frame:
the project title, a progress bar with percent and MB loaded/total (indeterminate
when the server sends no `Content-Length`), then the game. A failed download
shows a plain error message and a Reload button; a damaged/unsupported bundle
(or another player error before the first frame) is shown in the same overlay
with Reload; `prefers-reduced-motion` disables the indeterminate animation.

The look comes from the project, filled in at export: the title from
`project.json`; the background from `theme.title.background_color`; text from
`theme.menus.heading.color`; the progress bar from
`theme.menus.button.normal.border.color`, falling back to
`theme.menus.button.hover.color`; and `theme.title.background` as a cover image
only when the file is ≤ 300 KB (larger images are skipped with an export
warning). Without a theme the overlay is black with white text and bar. No
theme format change is needed.

## Editing content in the editor

The editor's **Screens** tab → **Content** mode has the forms for every `screens.json`
collection; no JSON editing is needed:

- **Splash** — add, remove and reorder entries; edit the multiline text,
  "Click to continue" and duration (0 waits for a click).
- **Help** — add, remove and reorder tabs and their key/action rows.
- **Credits** — pages with sections (heading and body); add, remove and reorder
  both levels.
- **Jukebox** — tracks with an id, title, audio asset (chosen with the audio
  AssetPicker, with Play/Stop preview), loop and optional
  `requires_achievement` (pick a defined achievement or none).
- **Achievements** — id, title, description, hidden, optional icon and an unlock
  condition using the same condition editor as scenes, over the project's
  variables.
- **Extras order** — reorder the Jukebox / Achievements / Credits tabs. Empty
  collections are hidden in the game, and when everything is empty no
  `screens.json` is written.

New items get a stable generated id; ids are editable and must be unique within
their collection (lowercase letters, digits and underscores). Renaming an
achievement immediately updates jukebox `requires_achievement` references, and a
duplicate or malformed id is refused with a message. Validation problems from
`screens.json` appear inline under the field; clicking a Screens issue in
**Problems** opens the Screens tab at that item. The form content itself is game
content and is not translated by the editor.


## Editor Screens workspace (Design)

The editor's **Screens** tab has **Design** (theme groups, unchanged) and **Content** (the content forms above). Design shows the real player preview of the selected screen: Title, Settings, Save, Load, Extras, Help, Splash or In-game with its state selector, at 1280×720 or 1920×1080. Preview never reads or writes game saves; Save/Load show sample slots. All previews and **Play from here** pack the editor's current, possibly unsaved project, theme and `screens.json`; nothing is written to the project folder automatically.

## Design forms (Screens workspace)

The Screens workspace has **Design** and **Content** modes. The Design forms for
these theme blocks live in the Settings, Save slots and Fonts sections and update
the real player preview (Settings / Load) through the same debounced preview as
the rest of the theme:

- **Options layout** (`options.tabs`, `options.groups`): tab orientation, style
  variant, gap, tabs (id + `label_key`, add/remove/reorder) and setting groups
  (id, tab, column 0/1, `title_key`, ordered built-in settings picked from the
  14 options — no free text). Validator warnings/errors for omitted settings,
  duplicate/unknown ids, empty tabs and unknown tabs show inline. "Use default
  layout" removes the `options` section.
- **Save / Load** (`save_slots`): pages enabled, manual pages 1..10, page arrow
  variant, page labels and included page kinds; slots per page columns 1..3 ×
  rows 1..6; grid columns/rows/gaps; card background, opacity, border,
  padding, card image + 9-slice, thumbnail size/fit and frame image + 9-slice.
  The form shows the manual slot total, the thumbnail limit (large ≤ 16 slots,
  small/off ≤ 60) and the §5.3 web storage estimate next to the pages controls;
  validator limit errors appear inline.
- **Player font choices** (`fonts.player_choices`, at most 3): id, label, font
  file and licence file pickers, roles and optional bold/italic faces. Licence
  and font-path issues from the validator appear inline, and the hint mentions
  the export warning above 2 MB of added font data.

Each block has a reset action (options to the default layout, save slots and
player choices to their defaults); the section reset also clears these blocks.

### Design forms: chrome, buttons, art, title extras, ADV and drawer

- **Menu chrome** (`menus.chrome`): decorations (add/remove/reorder; image or
  flat colour, anchor, position, size, opacity, layer back/front, optional
  9-slice), optional watermark, side tab and close button (add/remove; their
  fields then stay editable), and backdrop blur/dim.
- **Button styles** (title, menus, quick bar, drawer handle, side tab, close
  button, choices): `variant` box/text/image, underline, and a state switcher
  normal/hover/pressed/disabled. An unset disabled state is shown as dimmed
  normal; saving omits a disabled state equal to that implicit value.
- **Slider and checkbox art** (`menus.slider`, `menus.checkbox`): optional
  knob/track/fill/off/on images and switch knob images; empty means the colour
  fallbacks are used. `menus.slider.settings_art` (default on) also uses the
  filled-part and hover/drag knob pictures on the Settings sliders; old projects
  with slider art get it switched off by the theme migration so their Settings
  screen keeps its old plain look.
- **Title extras** (`title.logo_reflection`, `title.version_label`,
  `title.decorations`): reflection, version label and title decorations
  (same decoration editor as menu chrome).
- **In-game** (`dialogue.mode` box/adv, `quick_bar.mode` inline/drawer/hidden):
  ADV name/text/gradient/quotes/width/position/continue indicator, and drawer
  side/width/frame + 9-slice/handle/item style/`open_ms`. For `screen=game` a
  drawer theme renders the drawer open in the preview; normal games are
  unchanged.

All fields are translated (en/ru) and update the real player preview through
the debounced preview path.

### Decorations (`title.decorations`, `menus.chrome.decorations`)

A decoration is a picture or flat colour drawn on a screen (behind or in front
of the content). `anchor` picks the point of the decoration that sticks to the
screen (`top_left`, `top_center`, `top_right`, `center_left`, `center`,
`center_right`, `bottom_left`, `bottom_center`, `bottom_right`). `position` is
in **fractions of the stage** (`0..1`), measured to that anchor point: `x: 0`
is the left edge, `x: 1` the right edge, `y: 0` the top, `y: 1` the bottom.
The default is `anchor: "center"` with `position: { "x": 0.5, "y": 0.5 }` —
the centre of the stage. A `bottom_right` decoration at `{ "x": 0.96, "y":
0.94 }` sits just inside the bottom-right corner. `width` and `height` are in
theme units (scaled with the stage), not fractions; `opacity` is `0..1`; `layer`
is `back` or `front`; `slice` (optional) keeps a nine-slice frame.

```jsonc
"title": { "decorations": [
  { "anchor": "bottom_right", "position": { "x": 0.96, "y": 0.94 },
    "color": "#ffffff", "width": 160, "height": 90, "opacity": 1.0,
    "layer": "front" }
] }
```

Use **Title extras → Decorations** or **Menu chrome → Decorations** to add,
remove, reorder and preview them; the result is the same `title.decorations`
or `menus.chrome.decorations` list in `theme.json`.
