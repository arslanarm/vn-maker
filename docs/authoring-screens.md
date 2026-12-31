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
- With the `inline` quick menu the words never lie over its buttons. A page that
  would reach the row stands right above it, or right below a row placed at the
  top of the band. A longer line goes on to another page. A page that doesn't
  reach the row stays at `position`.
- `show_name`: draw the speaker name (character `name_color` when set, else
  `name_style.color`) using the `fonts.name` role.
- `quote_open` / `quote_close` (default `«` / `»`): wrapped around spoken lines
  only; narration and captions are never quoted. Box mode is unchanged.
- `continue_indicator`: `glyph`, `font`, `color`, `size`, `anchor`,
  `position` (fractions of the content area), optional `image`, and `pulse`.
  Choose the picture in **Screens → Design → All settings…**: search for
  *continue*.
  Reduce motion disables the pulse. Captions and inserts keep their own
  rendering.

`theme.quick_bar.mode` selects the in-game quick menu:

- `inline` (default): the strip inside the dialogue box. The buttons have one
  width while every word fits. A longer word gets a wider button. **Word margins**
  (Поля у слов, `quick_bar.word_margin`) says how close to the edge a word may
  come before that: 7 in a new project, 0 in an older one, where only a word that
  doesn't fit changes the row. When the row is still too narrow, all the words get smaller alike (down to 12 px), and only
  then the longest are cut with "…".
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

- Defaults are `0` / `0`: the menus look unchanged. A **new project** starts with
  blur `8` and dim `0.25`, so words of the game don't show through a menu.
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

Its words are Russian for a story written in Russian and English for any other.
There is nothing to set: the export looks at the text of the story, and at the
menu words only while the story has no text yet.

The look comes from the project, filled in at export: the title from
`project.json`; the background from `theme.title.background_color`; text from
`theme.menus.heading.color`; the progress bar from
`theme.menus.button.normal.border.color`, falling back to
`theme.menus.button.hover.color`; and `theme.title.background` as a cover image
only when the file is ≤ 300 KB (larger images are skipped with an export
warning). Without a theme the overlay is black with white text and bar. No
theme format change is needed.

## Changing how screens look

Open **Screens** (Экраны) on the left. For the rest of the window, see
[getting around the editor](authoring-editor.md).

- The **strip** lists the game's screens: Title, Settings, Save, Load, Extras,
  Help, Splash, In-game, Pause menu and Backlog (Титул, Настройки, Сохранение,
  Загрузка, Дополнительно, Помощь, Заставка, В игре, Меню паузы, Журнал). In a
  narrow window the cards stand in two rows or more. Each
  card has a small picture of the screen, drawn by the game itself. Rest the
  pointer on a card for a larger picture; click it to put the screen on the stage.
  The stage shows it as in the game's own window when the game opens (1280×720),
  made smaller or larger as one picture to fit the editor.
- **Game window** (Окно игры), at the right end of the strip, shows the same
  screen as in a larger window: **1920×1080** is full screen on a common monitor,
  where sizes set in screen pixels look smaller. It only changes the view: nothing
  is saved to the project. It isn't there when **On other screen sizes** (На
  других экранах) is **Stretch to fill** (Растянуть) or **Scale with bars**
  (Вписать с полосами): both sizes look the same then.
- **While the preview updates** after an edit, the selected frame is dimmed and the
  preview does not react to the mouse, usually for less than a blink. The settings
  on the right keep working. If it takes longer than a second, the preview says
  **Updating preview…** (Превью обновляется…).
- **In-game** (В игре) has one more row, **Show it with** (Показать с): Normal,
  Choice, End, No quick save, Empty backlog, Nothing to skip and Toast (Обычное,
  Выбор, Конец, Нет быстрого сохранения, Пустой журнал, Нечего пропускать,
  Уведомление). Use it to check how the same screen looks in each case.
- The **panel** has three tabs: **Design** (Дизайн) for the look, **Content**
  (Содержимое) for the words, tracks and achievements, and **Styles** (Стили) for
  ready-made looks.

The stage is the real player showing your current changes, saved or not. It never
touches anyone's saves; Save and Load show sample cards.

### Click what you want to change

In **Design**, click anything on the stage: the dialogue box, a button, the
background. It gets a violet outline, and the panel shows its main settings. The
violet line under the panel title says where the change shows in the game:

- **In-game, every scene** (В игре, в каждой сцене): things you see while
  playing, such as the dialogue box, choices, the quick menu, captions and
  transitions.
- A screen from the strip under the preview, such as **On the Title screen**
  (На экране «Титул»), **On Extras › Credits** (На экране «Дополнительно» ›
  «Титры») or **On the Save and Load screens** (На экранах «Сохранение» и
  «Загрузка»): only there.
- **On all screens** (На всех экранах): the shared look of the menus (buttons,
  headings, sliders, switches), short messages such as "Quick saved", fonts and
  the game window.

- Point at a setting to read what it does at the bottom of the panel.
- A changed setting has a reset button that returns it to the original look.
- See-through (Прозрачность) is 0 % for solid and 100 % for invisible.
- Elements that can move are dragged on the stage, and the ones with handles can
  be resized. They snap to edges and to the centre; hold Alt to turn that off and
  Shift to move in one direction only. Arrow keys move by 1, Shift+arrow by 10.
  **Reset position** (Сбросить позицию) puts the element back.
- Click an empty place or press Esc to select nothing again.

### Add element

With nothing selected, the panel shows **Add element** (Добавить элемент). What
it offers depends on the screen:

| Screen | What you can add |
| --- | --- |
| Title | **Decoration** (Декорация), **Title button** (Кнопка титульного экрана) |
| In-game | **Quick menu button** (Кнопка быстрого меню) |
| Splash | **Splash message** (Сообщение заставки) |
| Help | **Help section** (Раздел справки), **Help row** (Строка справки), **Decoration** |
| Extras | **Credits page** (Страница титров), **Credits block** (Блок титров), **Music track** (Музыкальная дорожка), **Achievement** (Достижение), **Decoration** |
| Settings, Save, Load, Pause menu, Backlog | **Decoration** |

A button that is already on the screen is not offered again; when none are left,
the list says **All added** (Все добавлены). A help row needs a help section
first, a credits block needs a credits page, and a music track needs a sound
file. A decoration added to a menu screen appears on all the menus.

### All settings…

The panel shows only the main settings of an element. **All settings…** (Все
настройки…) opens the complete list with a short explanation for each one.

- The list is about the selected element (**Selected element only**, Только
  выбранный элемент). The search looks through every setting in the game: try
  *margin*, *transparency* or *font*. Each result says which element it belongs
  to. The English words in these guides are found in the Russian editor too.
- A faded setting is one the game does not use in this place. The line under it
  says why.
- **Reset the game's look** (Сбросить вид игры) returns the look of the whole
  game to the original, not only the selected element. The game's texts and its
  screen size stay as they are. It asks first, and **Undo** brings your look
  back.
- Tabs, the close button, the side tab, page arrows, the jukebox buttons and
  the drawer handle can have their own hover and click sounds. Choosing one
  turns on **Sounds on tabs and small buttons** (Звуки на вкладках и малых
  кнопках, with the menu buttons' sounds); older games sound as before.

### Set condition…

An achievement is received when its condition becomes true. With an achievement
selected, press **Set condition…** (Настроить условие…) next to **Received when**
(Когда даётся). The panel switches to **Content** with the condition of that
achievement open.

An achievement you have just added is selected already. The stage shows only the
first tab of **Extras**, so you can click the others there only when
**Achievements** is the first tab. Otherwise find the achievement in **Content**;
its **Unlock condition** is the same condition.

### All settings

With nothing selected, **All settings…** (Все настройки…) opens every setting
of the theme, with a search box. The lists and settings that are not visible on
the stage are edited there:

| Area | What is here |
| --- | --- |
| **Sliders and switches** | The tabs and groups of the Settings screen: which settings are shown, where and in what order. Also the styles for pictures on top of the scene. |
| **Save slots** | Pages, the number of rows and columns, the look of a card, and an estimate of how much room saves take in a browser. You can have up to 10 pages of saves, 1–3 columns and 1–6 rows per page, and at most 16 slots in all with large thumbnails (60 with small thumbnails or none). Without pages, a thin bar beside the slots shows that there are more of them than fit on the screen. Click a slot on the stage to open these settings. **Cards** can be dragged to a place of their own. The rows of a **List** are placed by the game, between the heading and the hint, and look like the menu buttons: **Menu button style →** (Вид кнопок меню →) opens that look. **Empty slot label** (Подпись пустого слота) puts “— empty —” in a list in the centre or on the left, in line with the words of the used slots; a new project starts with **Left**. **Back button** (Кнопка «Назад») puts a button under the slots, of a list, of cards and of pages alike, that leaves the screen like Esc does; it is on in a new project and off in an older one. With pages on, slots are always cards. |
| **Fonts** | The game's fonts (easier to add [in the font menu](authoring-editor.md#a-font-of-your-own)) and up to three fonts the player can choose from. Export warns when the fonts the player can choose add more than 2 MB to the game in total. |
| **Menus and buttons** | Decorations, watermark, side tab, close button, blur behind the menus. |
| **Transitions** | The usual transitions of the whole game, see [transitions](authoring-transitions.md). |
| **Hotspots & captions** | Caption styles and the look of [hotspots](authoring-hotspots.md). |

Press **Design** to return to the short panel.

### Settings the player doesn't see

Two rows of the Settings screen show only when they change something:

- **Font** (Шрифт), when the game has at least one font for the player to choose
  under **Fonts**, besides its own;
- **Voice volume** (Громкость голоса), when the game has a **Typing sound**
  (Звук печати).

A group left without rows goes with its title. Nothing is removed from your
project: the row comes back as soon as you add the font or the sound.

### The line in the menus

The thin line under the heading of a menu and beside the tabs of Extras has its
own **Line colour** (Цвет линии): click the heading. A ready-made style sets it
too.

### The line during a choice

In a new project the dialogue box stays while the player picks an answer: the last
line before the choice, with its name, is still there to read, and the answers
stand in the free part of the screen, above the box or below it. The place of the
answers (**Screens → Choice**, or drag them) is counted within that free part.

- Turn it on or off with **Show the line while choosing** (Показывать реплику во
  время выбора) in the settings of the answers. Projects made before this setting
  have it off, and look as before.
- When the answers don't fit beside the box, the gaps between them shrink first,
  then the room around their words. When that is not enough, the box goes and the
  answers have the whole screen. The words never get smaller for the sake of the
  box, also with a large **Text scale**. At 1280×720 a box at the bottom leaves
  room for six short answers, or five of two rows.
- Of a line longer than the box, its last rows stay, as many as the box holds.
- There is no box when no line comes before the choice in the same scene (the
  choice is the first thing there, or another choice or hotspots stand in
  between), and when that line is a caption.
- The quick menu in the box works during the choice; **Skip** and **Auto** wait.
  A click on the box or the menu never picks an answer.

A game with the setting on needs current player templates; export says so when
they are older.

### Hint at a choice

When a choice is on the screen, none of the answers is picked and the player
presses Enter or Space, a short message shows which keys to use: `↑ ↓ · Enter`. A new
project says it in words. Change it under **All settings…** → **Hint at a
choice** (Подсказка при выборе).

### Colour of the words on a button

A button has one colour for its words, under **Words** (Слова). When a state has
a light fill, its words can have another colour: open **All settings…** and look
for **Text colour** (Цвет текста) next to the colour of **Pointed at**,
**Pressed** or **Not available**. Empty, it says **As normal** (Как обычно) and
shows the button's own colour. A button that is not available draws its words as
see-through as the button itself.

**Value colour** (Цвет значения) of the sliders is the colour of the numbers and
chosen words on the Settings screen, such as "80%".

### Pictures on sliders

A slider can have your own pictures for the line, the filled part and the knob.
Open **All settings…** and search for *knob*.

The filled part and the knob when pointed at or dragged have one more switch:
**Use these pictures in Settings too** (Эти картинки и в «Настройках»). On, they
show on the Settings screen and on the Music tab. Off, only on the Music tab. It
is on in new stories. In a story or a style made in an older VN-Maker, these
pictures worked only on the Music tab, so the editor turns the switch off and
your Settings screen keeps its look.

### Credits

Open **All settings…** and search for *credits*. **Headings**
(Заголовки) and **Names** (Имена) each have their own font, letter size, colour
and **Space between lines** (Между строками).

The player scrolls the credits. To make them move by themselves, turn on **Scroll
automatically** (Прокручивать автоматически) under **Movement** (Движение) and set
**Scrolling speed** (Скорость прокрутки); the speed shows only while the switch is
on. The credits start two seconds after they open and stop at the end. When the
player scrolls with the wheel, the keys or by dragging, the credits wait two
seconds and go on. They stay still for players who turn on **Reduce motion**.

#### Asset authors page

Turn on **Show who made the files** (Показывать, кто сделал
файлы) under **File authors** (Авторы файлов) in the Credits
inspector. A page follows your own credits pages:
who made the pictures, sounds and fonts. It lists the files you marked in the
**Library** as **CC BY**, **CC BY-SA**, **OFL** (fonts) or **Other**, grouped by
licence. Each line is the file's name as the Library shows it, the author, and
the source (for **Other**, the licence terms), for example
"bg roof — Jane Doe — example.org/roof". Empty parts are left out. **CC0**, your
own work and files without a licence are not listed. A font the game uses is
listed by itself: its author and licence come from its licence file, unless you
filled them in in the **Library**.

The page uses the credits look: its title looks like your page titles, the
licence names like headings and the lines like names. It scrolls with the rest,
also when the credits move by themselves. In **All settings** (search for
*authors*) you can change the **Page title** (Заголовок страницы, "Asset
credits") and the **Heading for other licences** (Заголовок других лицензий,
"Other licences"). A click on the credits in the preview opens the Credits inspector
with the switch.

While no file has a credit the page would list, the inspector says **Nothing to
show yet** (Пока пусто) and the game shows no page. A game with this page needs
a player template that supports it; an older template is refused at export with
a plain message. With the switch off, the export is the same as before.

### Title divider line

The title screen has a thin line across it, the **Divider line**
(Разделительная линия). Click it on the Title stage, or search **All settings…**
for *line*.

- **Show** (Показывать). Until you choose, the line shows only while the logo
  has no **Reflection** (Отражение), as in stories made before this setting.
  Once you turn the switch on or off, your choice wins and the reflection no
  longer matters. **Reset** (Сбросить) goes back to the old rule.
- **Colour** (Цвет), **Thickness** (Толщина, 1–40 px) and **From the top** (От
  верха, 0–100 % of the screen height).

A story that changes the line needs a VN-Maker player from this version or
later; export says so plainly if the player files are older.

## Styles

A style is a ready-made look: colours, letters, frames and places. It never
changes your story or the words on the screens. Open **Screens → Styles** (Экраны
→ Стили).

1. Each card shows the screen on your stage in that style. Click one: the stage
   shows your game in it and says **Trying on style “…”** (Примерка стиля «…»).
   Nothing has changed yet.
2. Press **Use this style** (Взять этот стиль), or **Cancel** (Отмена) to keep
   what you had. **Undo** returns the old look later, too.

If the old look had pictures of its own (a dialogue box frame, button frames) that
the new style doesn't use, a note under the style says how many are now unused.
**Show in Library** (Показать в Библиотеке) opens them, selected, under **Game
look** (Оформление игры). The editor never deletes them for you; delete them there
if you don't need them. The note goes away when you undo the style, close it with
**×**, or when none of those pictures is unused any more.

**Save my style…** (Сохранить мой стиль…) keeps your own look in **My styles**
(Мои стили). The editor keeps My styles itself, not in the story, so they are
still there after a restart and in your other stories. A style imported with
**Import style…** goes there too. **Delete** (Удалить) on a card removes it.

To move a style to another computer or give it to someone, press **Export
style…** (Экспортировать стиль…) on its card. This writes a style file, which can
be imported there. The file holds no pictures, sounds or fonts. If a style needs a
file your story doesn't have, the editor names the missing one; import it in the
**Library**.

If a kept style can't be read, or it was made in a newer version of VN-Maker, My
styles shows its file name with the reason. The other styles are still there.

### A new version of a built-in style

A new VN-Maker can improve its built-in styles. Your story keeps the look it had:
nothing changes when you open or save it. If it wears an earlier version, Styles
says so: **Custom, based on “Paper”** (Свой, на основе «Бумага»). If you changed
something in that look, it adds **with your changes** (с вашими правками).

Press **Use the new version of the style** (Взять новую версию стиля) to get the
new colours, borders, transparency and word margins of the quick menu. Everything
you changed yourself stays, and so do the words, pictures, music and screen size of your story. A text and what
lies under it change together: if you gave the dialogue box a colour of your own,
the speaker's name in it keeps its old colour too, so that it stays readable. The
window names what is kept. One **Undo** brings the old look back.

There is no button when nothing would change: the look is the new version already,
or you have changed something everywhere the versions differ. **Custom** (Свой)
alone means that the look isn't close to any built-in style. A look nobody has
changed is called **Default look** (Обычный вид).

If you keep the earlier version in **My styles** (Мои стили), Styles shows its name,
and beside it that a new version is available, with the same button.

### Styles from older and newer versions

**Import style…** (Импортировать стиль…) accepts styles made in older versions of
VN-Maker. They look the same as they did there. Some settings could be filled in
earlier, but the game did not show them, for example the outline and shadow of
captions. The editor clears those, so that nothing new suddenly appears. If you
want them, set them again.

A style made in a newer version than yours can't be imported, and your look stays
as it was. Update VN-Maker to use it.

The same happens with a whole story from an older version: it opens and looks as
before, and the settings the game never showed are empty.

## Editing content in the editor

**Screens → Content** (Экраны → Содержимое) has the forms for everything in
`screens.json`:

- **Splash** (Заставка) — the messages before the title. Edit the text, **Click
  to continue** (Ждать клика) and the duration; 0 waits for a click.
- **Help** (Справка) — tabs, each with rows of keys and what they do.
- **Credits** (Титры) — pages with sections; a section has a heading and a text.
- **Jukebox** (Музыка) — tracks with a title, a sound file you can listen to,
  **Loop** (Повтор) and **Requires achievement** (Требуется достижение): choose
  the achievement that opens the track, or none.
- **Achievements** (Достижения) — title, description, **Hidden** (Скрытое), an
  icon and the **Unlock condition** (Условие открытия), built in the same way as
  conditions in scenes.
- **Extras order** (Порядок разделов «Дополнительно») — the order of the Extras
  tabs. Empty ones are hidden in the game.

Use **↑** and **↓** to change the order in any list. Every item has an ID, which
the editor fills in; you only need to change it if you want to. It must be
different from the others in its list and use lowercase Latin letters, digits and
underscores. Renaming an achievement also updates the tracks that need it.

A problem is shown under the field it belongs to. Clicking it in **Problems**
(Проблемы) takes you to the right place.

## Decorations

A decoration is a picture or a flat colour on a screen, behind or in front of
everything else. Add one with **Add element → Decoration**, then drag it into
place. Its settings choose the picture or colour, the size, how see-through it is
and whether it is at the back or the front.

Title decorations belong to the title screen. Menu decorations appear on all
menus. To change their order, select the **Title screen** (Титульный экран) or
**Menus and buttons** (Меню и кнопки) owner in **All settings…**.

In the file, `anchor` is the point of the decoration that sticks to the screen
(`top_left`, `top_center`, `top_right`, `center_left`, `center`, `center_right`,
`bottom_left`, `bottom_center`, `bottom_right`). `position` is in fractions of the
stage: `x: 0` is the left edge, `x: 1` the right edge, `y: 0` the top, `y: 1` the
bottom. `width` and `height` are in theme units, which grow with the window.

```jsonc
"title": { "decorations": [
  { "anchor": "bottom_right", "position": { "x": 0.96, "y": 0.94 },
    "color": "#ffffff", "width": 160, "height": 90, "opacity": 1.0,
    "layer": "front" }
] }
```
