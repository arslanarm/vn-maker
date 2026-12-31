# Author guide: characters on the stage

How to bring a character into a scene, give them expressions, choose where they
stand and how big they are, and make them move. Everything is done on the stage
and in the panel beside it.

## Create a character

Use one picture per expression, with a see-through background (PNG or WebP). Draw
all expressions of one character on a canvas of the same size, so the character
does not jump when the expression changes.

Name the pictures `name_expression`: `mira_neutral.png`, `mira_smile.png`,
`mira_sad.png`. The editor reads the name and the expression from the file. The
first picture you use makes **Mira** with the expression `neutral`, and the editor
offers the others as her expressions. `-` or a space works like `_`. A name in two
words stays whole if it has no other pictures: `old_man` alone becomes "Old man"
with the expression `neutral`. If the project already has a Mira, a new character
from `mira_sad` is called "Mira sad", so you can tell the two apart.

Then, in the moment where the character should appear:

1. Open **Characters** (Персонажи) in the panel beside the stage.
2. Press **+ Character** (+ Персонаж) and pick a picture, or import one.
3. Type the **Display name** (Отображаемое имя): players see it above the lines.

You can also drag a character picture from **Pictures** (Картинки) onto the stage.

## Expressions

The faces under **Expression** (Эмоция) in the panel are the character's pictures.
To add more:

- **Several at once.** If the project has more pictures with the same name, the
  panel offers them: **More pictures for Mira** (Ещё картинки для Mira). Untick the
  ones you don't want and press **Add 2 expressions** (Добавить 2 эмоции), or
  **Not now** (Не сейчас).
- **One at a time.** Press **+ Expression** (+ Эмоция) under the faces. Pick or
  import a picture, change the name if you like, and press **Add** (Добавить).

You can also do this in the Library: click the character there and press **Add
expression** (Добавить эмоцию).

## Put a character on the stage

Click the card of the moment where the character should appear. Then either:

- drag them from **Characters** (Персонажи) onto the stage: they stand where you
  let go; or
- open the **+** menu on the strip and, under **On the picture** (На картинке),
  choose **Character enters** (Персонаж входит).

The character stays on the stage in the moments that follow, until you add
**Character leaves** (Персонаж уходит). They stay when the story goes on to
another scene, too. There they are listed under **On the stage now** (Сейчас на
сцене) with the mark **from the previous scene** (из прошлой сцены): click the
name and choose **Remove from the stage** (Убрать со сцены) to add **Character
leaves** at the start of that scene.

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
| **In front of the others** (Поверх остальных) | Whether the character comes to the front at this moment. See [Who stands in front](#who-stands-in-front). |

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

## Change the expression in a moment

1. Click the card of the moment.
2. Click the character on the stage.
3. Click a face under **Expression** (Эмоция).

The character looks like that from this moment on. The card gets an **Expression
change** (Смена эмоции) mark: click it to choose how one picture turns into the
other.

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

## Who stands in front

Characters stand in layers, and one can cover another. A character who comes onto
the stage is in front of those already there.

When you change the expression, the place or the size of a character in a later
moment, they stay in their layer: someone at the back does not jump forward because
they smiled. To bring them forward:

1. Click the card of the moment, then the character on the stage.
2. Under **Place and size** (Место и размер), tick **In front of the others**
   (Поверх остальных).

From this moment on they cover the others. You can tick it without changing
anything else about the character. Untick it, and they keep their layer.

The setting is there only when the character may already be on the stage at this
moment, by at least one path through the story. Someone who comes in is always in
front.

Changes made before the editor had this setting work as they did: there the
character comes to the front, and the setting is ticked. Untick it if you don't
want that.

## Talk animation

A character can move their lips while their line is showing. Each expression has
its own animation:

1. In the Library, click the character, then the expression.
2. Under **Talk animation** (Анимация речи), choose an animation, or press **New
   talk animation…** (Новая анимация речи…) to make one from pictures.

**No talk animation** (Без анимации речи) switches it off. See
[animated images](authoring-animated-assets.md) for how to prepare the pictures.

## If the export says the templates are outdated

The editor builds games from player templates that come with it. An old set can't
place characters freely or change their size, so the export stops and says
"Templates are outdated". Install the current editor and export again.

Templates from before **In front of the others** (Поверх остальных) can't keep a
character in their layer. If your game needs that, the export stops and says so, and
a note above the preview says that characters come to the front there. Your project
does not change: with newer templates the layers are right again.
