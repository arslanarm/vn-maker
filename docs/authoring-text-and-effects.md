# Author guide: styled text, scene effects, inserts and captions

Everything here is edited with forms in the editor (Line step, choice labels,
**Add step → Scene effect / Show insert / Hide insert**, or the **+** on the
strip, where they are called **Blur, dim, tint** and **Picture on top**).
The styles for inserts and captions are in **Screens → Design → All settings…**
(Все настройки…). You never have to write code; the examples below show what
the forms put into the project files.

## Styled text in lines, captions and choice labels

Select the words in a line or in an answer, on the stage or in the panel, and use
the formatting controls (or Ctrl/Cmd+B, I, U). On the stage a small bar appears
over the selected words; in the panel the same controls are under **Selected
words** (Выделенные слова). A hotkey wraps the selected words and pressing it
again removes the style; with nothing selected it does nothing. Answer fields
show the words without tags, and editing them keeps the existing formatting.
Pause and typing speed are only for lines; answers appear at once. The editor
inserts tags around the selection:

| Tag | Effect |
| --- | --- |
| `{b}…{/b}` | bold |
| `{i}…{/i}` | italic |
| `{u}…{/u}` | underline |
| `{s}…{/s}` | strikethrough |
| `{color=#ff3333}…{/color}` | text colour (`#rgb` or `#rrggbb`) |
| `{size=150%}…{/size}` | relative size, 50–200% |
| `{font=ui}…{/font}` | use a theme font role (`dialogue`, `name`, `ui`) or a player font choice |
| `{shake=8}…{/shake}` | per-letter jitter, 1–25 (default 8) |
| `{wave=10}…{/wave}` | gentle vertical wave, 1–50 (default 10) |

- Write `{{` for a literal `{` (for example `{{sigh}` shows `{sigh}`). When an
  older project is upgraded, existing `{` characters are escaped automatically.
- Tags may be nested. Bold and italic use a real font face when the theme
  provides one, otherwise the player draws a faux style (the export report warns
  when a custom font has no bold/italic face).
- `{shake}` and `{wave}` animate during playback, stay still in the backlog,
  still previews and screenshots, and are disabled by the **Reduce motion**
  setting.
- Choice labels accept the same style and motion tags. Timing tags are not
  allowed in choices (validation reports them).

### Pauses and text speed (line text only)

- `{w=2.0}` pauses the typewriter (and auto-advance) for that many seconds;
  range 0–10.
- `{speed=2}` multiplies reveal speed inside `{speed}…{/speed}`; range 0.25–4.
- Clicking or pressing Space/Enter while a line is revealing or paused shows the
  whole page immediately and skips the remaining pauses; the next click moves on.
- Skip (Ctrl or the Skip toggle) also ignores pauses.
- Saving during a pause stores the line text; loading shows the line fully
  revealed with pauses completed.

## Letters a font lacks

The default font shows Latin, Russian and Ukrainian letters, other Cyrillic,
Chinese and Japanese, and signs such as № € ♥. A [font of your
own](authoring-editor.md#a-font-of-your-own) may know fewer letters. The game then
takes the letter it lacks from the default font, so the word stays whole.

Some signs, for example ☕ and emoji, are in none of these fonts: the game leaves
a blank spot. **Problems** (Проблемы) names the letter, the scene and the line,
and its button takes you there. Replace the sign or choose another font. This is
a warning: the game can still be exported, and the export window repeats it.

## Scene effects

Add **Scene effect** as a step (`scene_effect`). It filters the **background
only** — character sprites, inserts and menus stay sharp.

- Blur 0–24, Dim 0–1, Tint (`#rrggbb`) + Tint strength 0–1, Desaturate 0–1.
- Duration 0–5000 ms and easing (`linear`, `ease_in`, `ease_out`, `ease_in_out`).
  Omitted properties keep their current value; an effect animates from the
  current values to the new ones.
- Effects apply after the camera in screen space, and reset when a new scene
  starts. They stay in effect while the scene continues (so a following line
  shows the blurred/dimmed background).
- With **Reduce motion**, Skip or a still preview, transitions snap to their end
  state instead of animating; loading a save restores the settled effect.

## Image inserts

- **Show insert** (`insert_show`): give the insert an id (for example `mug`),
  pick an image, position (X/Y as fractions of the frame, default centre),
  width fraction (for example `0.24`), optional height, style (made in **Screens →
  Design → All settings…**, search for *insert*) and z-order.
  Showing the same id again replaces it. An insert can
  instead be linked to a character and expression (no image asset).
- **Hide insert** (`insert_hide`) removes it, optionally with a transition.
- Inserts draw above sprites and below dialogue/choices/menus; they are saved,
  shown in thumbnails/previews, and reset at scene start. They never take clicks.
- Transition kind (`none`, `fade`, `dissolve`, `slide`, `zoom`, `fade_zoom`),
  duration and easing are edited in the step form; leave a field empty to inherit
  the theme transition (default fade 200 ms). Scale-from/to apply only to `zoom`
  and `fade_zoom`.

## Caption lines

Select a Line step and choose **Caption** instead of the dialogue box.

- A caption is large text drawn directly over the scene (no dialogue box, name
  plate or continue arrow). Its look and place come from the caption
  style: font, size 12–240, colour, letter spacing, line spacing, outline,
  shadow, position, max width/height and alignment. See
  [Caption styles](#caption-styles).
- A caption is narration: the speaker field is hidden and a speaker on a caption
  is a validation error.
- Long captions wrap and paginate; **H** hides the caption and the quick menu,
  pressing **H** or clicking while hidden brings the caption back without
  advancing. A caption hides automatically when a choice appears.
- The backlog lists captions as narration and keeps their styles (motion tags
  are shown still). Every line of the story is shown there whole: long text
  wraps inside the screen and follows the player's text scale.
- Saves do not store caption settings; on load the caption style is taken from
  the project step, so changing a caption style updates existing saves.
- Letters the caption's font lacks are reported just like in lines (see
  [Letters a font lacks](#letters-a-font-lacks)).

### Caption styles

A caption style is shared by every caption that uses it. Open **Screens** (Экраны)
→ **Design** → **All settings…** (Все настройки…) and search for *caption*.
There you can also add the default style, if your story has none, and a frame.

| Part | What you can set |
| --- | --- |
| **Letters** (Буквы) | Font, size, colour, space between letters and between lines, and which side the lines stand on. |
| **Outline** (Обводка) | A line around the letters, so that they read well on any picture. |
| **Shadow** (Тень) | Colour, shift and softness. |
| **Place** (Место) | Where the caption is and how much of the screen it can take. A longer one continues after a click. |
| **Frame** (Рамка) | A picture or a colour behind the words, see [captions with a frame](authoring-hotspots.md#captions-with-a-frame). |

In older versions of VN-Maker the outline, the shadow, the spacing and the side of
the lines could be filled in, but the game did not show them. When you open an
older story or import an older style, the editor clears them, so captions look the
same as before. Set them again if you want them.
