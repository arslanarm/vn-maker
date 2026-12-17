# Author guide: animated images and talking animations

All of this is set up with editor forms (**Library → Import → Import
animation…**, the **Talk animation** of a character in **Library → Characters**,
and **Bind to character** in a **Show insert** step). You never write code; the
notes below explain what the editor stores and how the player behaves.

## Animated images

An animated image is a normal image asset plus a small sidecar
`<name>.anim.json` next to it. Create one from **Library → Import → Import
animation…** (Библиотека → Импорт → Импортировать анимацию…):

- **Animated file:** an animated GIF, APNG or animated WebP.
- **Frame sequence:** several PNG/WebP frames of the same size (you can reorder
  them in the dialog). The editor writes the frames and the sidecar.
- **Name:** the logical asset path (`assets/images/<name>.anim.json`). All image
  pickers (background, expression, insert) list it; the source frames are build
  inputs and are not shown in pickers (they stay visible in the Library for
  licensing/inspection).
- Video (webm/mp4) is not supported. A raw animated GIF without a sidecar is
  shown as its static first frame; the asset list hints that it can be imported
  as an animation.

Sidecar settings (editable in the dialog / metadata form):

| Field | Meaning |
| --- | --- |
| `fps` | playback rate for frame sequences, 1–60 (default 12) |
| `delays_ms` | optional per-frame delays in ms (10–10000) overriding fps/embedded delays |
| `mode` | `loop` (0..N-1, wraps to `loop_start`), `once` (0..N-1, holds `rest_frame ?? last`), `ping_pong` |
| `loop_start` | frame the loop/ping-pong returns to |
| `rest_frame` | frame shown when stopped / reduced motion (`once` default: last frame) |
| `scale` | 0.25–1.0; export downscales every frame and the player stretches it to the original logical size |

`scale` is the main tool for big backgrounds: an animated full-screen
background is expensive (each frame is stored in a GPU atlas). The dialog shows
an estimate and warns when the estimated atlas memory is high — use scale 0.5
and/or fewer frames.

Limits and export checks:

- Frame count: warning above 128, error above 512. Frames after scale must be
  ≤ 2048×2048 and each animation must fit a 4096×4096 atlas page.
- Per scene, the simultaneously resident animation atlases are counted: a
  **warning above 8 MP (~32 MB RGBA)** and an **error above 24 MP (~96 MB)**.
- Export decodes frames once and packs them into `assets/animations/atlas_*.png`
  with a root `animations.json`; source frames/sidecars used only by animations
  are not packed. The exported player plays atlas rectangles only.
- 2 px of duplicated edge pixels around every frame plus a half-texel UV inset
  prevent neighbour frames bleeding into each other when zoomed or filtered.

Where animations work: **backgrounds**, **character expressions** (idle
sprites), and **inserts** (image inserts and character-linked inserts). Theme
and UI images stay static in this version.

Playback details:

- General animations advance in real time (`dt` clamped to 100 ms, so a tab
  switch does not fast-forward them). `once` holds its rest frame, loops keep
  looping.
- The player preloads the animations a scene needs; if an atlas is missing it
  shows the rest frame and loads it in the background.
- During scene and background transitions, the incoming animated background and
  incoming scene sprites keep their animation clocks running (the transition
  composites live frames each frame). The outgoing scene stays as a frozen
  capture, and an outgoing animated background shows its frame captured when
  the background transition started.
- **Reduce motion** shows the rest/first frame (`rest_frame ?? 0`) instead of animating. Toggling it at runtime applies immediately: on snaps every animation to its rest frame; off resumes from the deterministic new/start state (`loop_start` for loops, frame 0 for once), not from where it stopped.
- Saving never stores animation phase: after loading or rolling back, `once`
  animations show their rest/last frame and loops start at their `loop_start`
  (then continue). Still previews behave the same way.

## Talking animations

A character can have a talk animation per expression, defined in
**Library → Characters** (Библиотека → Персонажи): select the character and choose
a **Talk animation** (Анимация речи) for the expression. The value must be an animation asset. The
picker suggests `loop` for new talk animations; the asset's own default stays
`once`.

- Only the character who is speaking (`speaker` on the line) plays a talk
  animation. Narration and free-text names that are not a character id animate nobody.
- **Every visible representation of the speaker animates**: the character sprite
  for that expression, and every character-linked insert for that character and
  expression.
- The talk asset's `mode` is respected: `once` plays once from frame 0 and holds
  `rest_frame ?? last`; `loop`/`ping_pong` loop while the line is being revealed,
  then switch to `rest_frame ?? last`.
- A `{w=...}` pause **freezes** the talk animation while text is paused; reveal
  continues and the talk picks up again.
- Click/Space/Enter to reveal the rest of a line, instant text speed, and Skip
  end the reveal immediately and jump the talk to its rest/last frame.
- When the line finishes, talk stops at `rest_frame ?? last` and **holds** that
  frame until the expression changes, another talk starts, or the sprite/insert
  is hidden.
- On a loaded or rolled-back line the talk shows its stop frame; the animation
  phase is never stored in saves.

### Character-linked inserts

A **Show insert** step can be **bound to a character**:

- Turn on **Bind to character** (Привязать к персонажу) and pick character + expression instead of an
  image asset. The insert shows that expression's image/animation and plays that
  expression's talk animation when the character speaks; the theme insert frame
  and fill still apply.
- Linked inserts are independent of the character sprite: changing the sprite's
  expression does not change the insert. To change a portrait's expression,
  issue another `insert_show` with the **same insert id** and the new expression
  — it replaces the insert as a cut, and starts its talk from frame 0 if the
  character is speaking at that moment.
- Unlinked inserts (with an explicit image asset) animate by their own metadata
  and never talk-sync.
