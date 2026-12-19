# Author guide: placing and sizing characters

A **Show character** step puts a character on the stage. When the same
character is already on screen, another Show step can move or resize it. All of
this is set in the step form; the examples show what the editor stores in the
scene file. You never write code.

## The Show character step

In the scene editor choose **Add step → Show character**, or select an existing
Show step. (On the strip's **+** menu the same step is called **Character enters**,
Персонаж входит.) The step form has:

| Form control | What it sets |
| --- | --- |
| **Character**, **Expression** | Who appears and which expression is shown. |
| **Position** | `Left`, `Center`, `Right` — preset horizontal positions — or `Custom…` (the **Other** position) to set any horizontal position. |
| **Custom position** (only with `Custom…`) | X, a fraction of the stage width: the slider and number accept **−0.5 … 1.5**. `0` is the left edge, `1` the right edge; values outside `0..1` put part of the character off screen. |
| **Vertical position** | Y, a fraction of the stage height: **0 … 3**. `0` is the top, `1` the bottom; values above `1` put the feet below the frame (close-ups). |
| **Size** | A percentage, **10–400%**; `100%` is the usual size. In the scene file this is stored as `scale` `0.1…4.0` (150% = `1.5`). |

All positions are measured at the **feet** — the bottom centre of the
character picture. `x` is where that point sits across the stage and `y` is
where it sits down the stage. The character picture keeps its aspect ratio and
grows upward from the feet when you increase **Size**: `100%` makes it 80% of
the stage height, `50%` makes it 40%, `250%` makes it 200%.

The three preset positions are the same fractions every time:

| Position | x | Default y |
| --- | --- | --- |
| `left` | `0.18` | `0.92` |
| `center` | `0.5` | `0.92` |
| `right` | `0.82` | `0.92` |

`y = 0.92` is the normal "standing on the bottom of the stage" line. Changing
Y to any other value, or changing Size from 100%, stores a custom point and/or
`scale` in the Show step:

```jsonc
{
  "type": "show", "id": "anna_center",
  "character": "anna", "expression": "neutral",
  "position": "center",              // left | center | right
  "scale": 1.0                       // omitted when 1.0 (100%)
}
```

```jsonc
{
  "type": "show", "id": "anna_custom",
  "character": "anna", "expression": "neutral",
  "position": { "x": 0.35, "y": 0.92 }, // x may also be outside 0..1
  "scale": 1.25                         // Size 125%
}
```

If Position stays a preset and Y is unchanged, the presets keep their simple
string form. Choosing **Custom…** with Y still `0.92` writes `{ "x": … }`
without a `y` field. Returning Y to `0.92` on a preset column brings the preset
back (for example `center`), so the form keeps showing `Center`.

## Examples

**Half off the left edge** — X is negative; the feet are outside the frame, so
part of the character is cut off by the left edge. (Use any x below `0` or above
`1`; the allowed range is −0.5…1.5.)

```jsonc
{
  "type": "show", "id": "anna_peek",
  "character": "anna", "expression": "smile",
  "position": { "x": -0.15, "y": 0.92 }, // feet left of the stage edge
  "scale": 1.0
}
```

**Close-up with the feet below the frame** — Y above `1` puts the feet below
the stage and a larger Size makes the character big; the head may also leave
the top of the frame. Use the scene preview to frame the face.

```jsonc
{
  "type": "show", "id": "anna_closeup",
  "character": "anna", "expression": "neutral",
  "position": { "x": 0.5, "y": 1.2 }, // feet below the bottom edge
  "scale": 2.5                        // Size 250%
}
```

**A smaller character in the background** — `50%` size and a higher Y (smaller
fraction from the top) make the character look farther away.

```jsonc
{
  "type": "show", "id": "anna_far",
  "character": "anna", "expression": "neutral",
  "position": { "x": 0.25, "y": 0.85 }, // feet at 85% of the stage height
  "scale": 0.5                           // Size 50%
}
```

## Moving between two Shows

A Show step for a character who is **already visible** can move and resize that
character. Add `move_transition` to animate from the old x/y/size to the new
ones; `slide` is the transition for moves (`none` is an instant jump). The same
transition animates **x, y and size together**.

```jsonc
[
  {
    "type": "show", "id": "anna_enter",
    "character": "anna", "expression": "neutral",
    "position": "left", "scale": 0.8       // appears at the left, 80% size
  },
  {
    "type": "show", "id": "anna_move",
    "character": "anna", "expression": "neutral",
    "position": { "x": 0.7, "y": 0.85 },   // new horizontal and vertical place
    "scale": 1.5,                           // and a new size (150%)
    "move_transition": { "kind": "slide", "duration_ms": 600, "easing": "ease_in_out" }
  }
]
```

- The first Show makes the character visible; its appearance uses `transition`
  (instant by default), not `move_transition`.
- The second Show sees the same character already visible and only
  position/size change, so `move_transition` runs. Direction comes from the old
  and new positions; `direction` is ignored for moves. If the second Show also
  changes the expression, `expression_transition` runs together with the move.
- A Show for a character who is not visible yet starts at the new place and
  size; it does not slide from a hidden position.
- **Screens → Design → All settings…** (search for *transition*) sets the
  default `move` transition for the whole game; leave `move_transition` out of
  a step to inherit it. See
  [Author guide: transitions](authoring-transitions.md) for the shared
  transition fields (`duration_ms`, `easing`, `wait`, `skippable`, etc.).

## Player templates and export

Free height (`position.y` other than `0.92`) and non-default Size (`scale`
other than `1.0`) are format v8 features. A project that uses them needs player
templates with `character_placement_version: 1` in `template.json`; projects
that only use the presets, `{ "x": … }` and `scale: 1.0` do not.

With an older player template, export refuses with the plain message:

```text
Templates are outdated, rebuild them with scripts/build-player.sh (Linux: it supports character placement v0 but the project uses character placement v1; player 0.1.0).
```

(the target name and version numbers depend on the template). Rebuild the player
templates from the current source (or install a current editor whose bundled
templates include `character_placement_version: 1`), then export again. Editor
previews use the current player and show the placement immediately.

## Editor note

Today the exact values (X when Custom, Y and Size) are edited in the Show step
form and previewed in **Step preview** / **Play from here**. Dragging and
resizing characters directly on the stage arrives with the new editor.
