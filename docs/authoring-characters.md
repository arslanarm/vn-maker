# Author guide: characters on the stage

How to bring a character into a scene, give them expressions, choose where they
stand and how big they are, and make them move. Everything is done on the stage
and in the panel beside it.

## Prepare the pictures

Use one picture per expression, with a see-through background (PNG or WebP).
Name the files `name_expression`:

- `mira_neutral.png`
- `mira_smile.png`
- `mira_sad.png`

The editor reads the name and the expression from the file. The first picture you
use makes **Mira** with the expression `neutral`, and the editor offers the others
as her expressions. `-` or a space works like `_`. A name in two words stays whole
if it has no other pictures: `old_man` alone becomes "Old man" with the
expression `neutral`. If the project already has a Mira, a new character from
`mira_sad` is called "Mira sad", so you can tell the two apart.

Draw all expressions of one character on a canvas of the same size. Then the
character does not jump when the expression changes.

## Bring a character in

Click the card of the moment where the character should appear. Then use the way
you like:

- **Drag from the shelf.** Drag a picture from **Pictures** (Картинки), or someone
  from **Characters** (Персонажи), onto the stage. The character stands where
  you let go.
- **Make a new character from a picture.** Open **Characters** (Персонажи) and
  press **+ Character** (+ Персонаж). Pick a picture or import one.
- **Use the + menu on the strip.** Under **On the picture** (На картинке), choose
  **Character enters** (Персонаж входит).

The character stays on the stage in the moments that follow, until you add
**Character leaves** (Персонаж уходит) or the scene ends.

The panel now shows the character. Type their **Display name** (Отображаемое имя)
at the top: players see it above the lines.

## Expressions

The faces under **Expression** (Эмоция) in the panel are the character's pictures.
Click one, and the character looks like that from this moment on.

To add more:

- **Several at once.** If the project has more pictures with the same name, the
  panel offers them: **More pictures for Mira** (Ещё картинки для Mira). Untick the
  ones you don't want and press **Add 2 expressions** (Добавить 2 эмоции), or
  **Not now** (Не сейчас).
- **One at a time.** Press **+ Expression** (+ Эмоция) under the faces. Pick or
  import a picture, change the name if you like, and press **Add** (Добавить).

You can also do this in the Library: click the character there and press **Add
expression** (Добавить эмоцию).

## Place and size

Select the character on the stage, then drag them to move them, or drag a corner
to make them bigger or smaller. The feet stay where they are, and the picture
never stretches.

The same settings are in the panel under **Place and size** (Место и размер):

| Setting | What it does |
| --- | --- |
| **Left** (Слева), **Centre** (Центр), **Right** (Справа) | The usual places. The character stands at the bottom of the stage. |
| **Free** (Своё) | Any other place. The panel shows it by itself when you drag the character away from the usual places. |
| **Place** (Место) | Exact numbers, measured at the feet, in percent of the stage. Across: 0 is the left edge, 100 the right edge; it goes from −50 to 150. Down: 0 is the top, 100 the bottom; it goes to 300. |
| **Size** (Размер) | From 10 to 300%. 100% is the usual height: four fifths of the stage. |
| **Usual place** (Обычное место) | Puts the character back in the middle at the usual size. |

While you drag, the character sticks to the usual places. Hold **Alt** to switch
that off, or press **Esc** to put them back. The arrow keys move them by 1 pixel,
with **Shift** by 10.

### Three looks to try

**Peeking in from the side.** Drag the character over the left or right edge until
only a part is seen. In numbers: across −15, down 92.

**Close-up.** Set **Size** to 250% and drag the character down until the face is
where you want it. The feet go below the stage, and that is fine. In numbers:
across 50, down about 120.

**Someone far away.** Set **Size** to 50% and drag the character up a little. In
numbers: down about 85.

## Move a character during the scene

1. Click the card of a later moment, where the character is already on the stage.
2. Drag the character to the new place, or change their size.

The character stands there from this moment on; earlier moments stay as they were.
The card gets a **Move** (Перемещение) mark. Click it to choose how the character
gets there:

- **Effect** (Эффект): whether they slide to the new place or are there at once;
- **Time** (Время) and **Pace** (Темп);
- **A click can skip it** (Можно пропустить щелчком).

Place and size change together, in one movement. Press ▶ under the stage to see it.
**Use for every move** (Для всех перемещений) makes this the usual move of the
whole game.

The marks **Entrance** (Появление), **Exit** (Исчезновение) and **Expression
change** (Смена эмоции) work the same way. See
[the editor guide](authoring-editor.md#effects-on-the-stage) for the effects and
[the transitions guide](authoring-transitions.md) for the details.

A character who is not on the stage yet does not slide in from their last place:
they come in with their **Entrance** (Появление).

## If the export says the templates are outdated

Games are built from player templates that come with the editor. An old set of
templates can't place characters freely or change their size, so the export stops
and says "Templates are outdated". Install the current editor, or ask whoever
builds your templates to rebuild them with `scripts/build-player.sh`, and export
again.
