# Author guide: getting around the editor

This guide shows where things are in the editor window and how to move between
them. Button names are given as the editor shows them in English, with the
Russian name in brackets. Switch the language at the top of the window at any
time; it changes the editor only, never your story.

## The window

| Part | What it is for |
| --- | --- |
| **Top bar** | The story's name with the project menu, the list of scenes (in the order they were made), **Help** (Справка), the language, **Undo** (Отменить), **Redo** (Повторить), **Save** (Сохранить), **Play from here** (Играть отсюда) and **Export** (Экспорт). |
| **Rail** (left edge) | Six places: **Scenes** (Сцены), **Map** (Карта), **Screens** (Экраны), **Library** (Библиотека) and **Project** (Проект), and at the bottom **Problems** (Проблемы) with the number of problems next to it: red if there is an error, yellow if all of them are only worth a look. |
| **Stage** (centre) | The picture of your game, drawn by the same player that runs the exported game. |
| **Strip** (under the stage) | The moments of the scene in **Scenes**, or the list of game screens in **Screens**. |
| **Panel** (right side) | The settings of whatever is selected. |
| **Bottom line** | How many problems were found, and whether your work is saved. |

**Map** and **Library** use the whole width, so the stage and the strip are
hidden there. **Problems** opens in the panel beside the stage, so you can see
the place a problem talks about. Only **Export** opens as a window over the
stage; close it with **✕** to return to where you were.

### Going to another project

Click the story's name in the top bar. With the keyboard, press Enter, Space or
↓ on it, move with the arrows, and press Esc to close the menu.

- **New project…** (Новый проект…) opens the start screen with the form of a
  new project.
- **Open…** (Открыть…) asks for a project folder.
- **Recent** (Недавние) lists the last five projects. The tooltip shows the
  folder; projects with the same name also show the folder's name on the right.
- **Back to start screen** (На стартовый экран) closes the project.

If there are unsaved changes, the editor asks first. **Save** (Сохранить) saves
them and goes on. **Don't save** (Не сохранять) drops them for good: they will
not be offered for recovery. **Cancel** (Отмена) or Esc leaves everything as it
was. If the project can't be saved, it stays open. The same question comes
before **Help** opens the tutorial or the example, and when you close the
editor's window. Closing the editor also closes the **Play from here** window.

When every task of the tutorial is done, its panel shows **Make your own
project** (Создать свой проект), which leads to the same form.

### Saving, undoing and trying the game

- A dot after the story's name means there are unsaved changes. The editor does
  not overwrite your project by itself: press **Save**. If the editor stops
  unexpectedly before you save, it offers to restore your unsaved changes next
  time: see [Unsaved changes from last time](#unsaved-changes-from-last-time).
  After **Save** the bottom line says **Saved** («Сохранено»); nothing covers
  the stage. Short notes at the top close by themselves after a few seconds
  and let your clicks through to the stage; error messages stay until you
  close them.
- **Undo** is Ctrl/Cmd+Z. **Redo** is Ctrl/Cmd+Shift+Z or Ctrl+Y. Both work
  across the whole story: scenes, map, screens and styles.
- **Play from here** starts the game from the selected moment of the open scene;
  its tooltip names them, for example "Play from here: Rooftop, moment 2"
  («Играть отсюда: Rooftop, момент 2»). From the other places it starts the
  scene from its beginning. It plays what you see now, including changes you
  have not saved yet, and it never saves them for you. The game starts on the
  same stage the moment's picture shows: what the earlier moments put there and,
  in a scene that opens on the previous scene's stage ("Shown: background as at
  the end of "Rooftop"", «Показано: фон — как в конце «Rooftop»»), that stage
  too. A scene reached by a jump, an answer or a zone opens on the stage of that
  moment, and the note names it. When several ways lead to a scene, the editor
  shows one of them and does not check conditions; to see the exact picture for
  a given path, play the game through.
- **Problems** (on the rail) lists what needs fixing. Click a line to go to the
  setting it talks about. The export will not run while there are errors.
  Warnings don't stop the export. Two of them also show on **Export** above the
  checks: a scene with no moments that ends the story (**This scene is empty.**,
  «Сцена пустая.»), and files the game uses that have no licence (**Some files
  in the game have no licence.**, «У некоторых файлов в игре не указана
  лицензия.»). A scene
  without moments that goes on (answers, a jump, a condition) is not empty, and
  a project with no moments yet gets no such warning.

### Unsaved changes from last time

While you work, the editor keeps a copy of your unsaved changes in its own
folder, not in the project. If they were never saved, it asks when you open the
project again:

- **Restore** (Восстановить) opens the project with these changes. Press
  **Save** to keep them; only then is the copy removed.
- **Open the saved version** (Открыть сохранённую версию) opens the project as
  you last saved it. The copy stays, whatever you change and save meanwhile, and
  the editor offers it again next time.
- **Discard unsaved changes** (Удалить несохранённые изменения) removes the copy
  for good.

There can be several copies you set aside. The editor offers the newest one,
with its date and time, and says if there are earlier ones. If the project was
saved after the copy was made, a warning says so: restoring the copy and saving
would replace the newer version. A copy that belongs to another open window of
the editor can't be discarded here.

### If a part of the editor can't be shown

An error in the editor itself does not take your work with it. In place of the
part that failed you see **This part of the editor couldn't be shown** (Не
удалось показать этот раздел). The top bar and the other sections keep working.
If the whole window is affected, it says **The editor couldn't be shown** (Не
удалось показать редактор).

- The screen says whether your unsaved changes are safe in a copy. If they are
  not, press **Save** first.
- **Try again** (Попробовать снова) shows the same place again. If it fails
  again, the button leads to the scenes or to the start screen instead.
- **Details** (Подробности) holds the technical text of the error, with
  **Copy** (Копировать) for a report. The editor sends nothing anywhere.
- If the project breaks again each time you restore the changes, choose **Open
  the saved version** when the editor asks.

If the editor can't write the copy and can't even ask about saving, a red line
says that closing will lose the changes. Press **×** again within 10 seconds to
close without saving.

## Scenes: moments and the strip

Choose a scene in the panel or in the list at the top. **+ Scene** (+ Сцена)
adds one; **Show on map** (Показать на карте) finds it on the map.

A scene is a list of steps: a background, some music, a character who enters, a
line, another line. The player sees them in groups. Everything up to the next
place where the game waits for the player is one **moment**. The game waits at a
line, a choice or a set of hotspots. So "new background, music, Anna enters,
Anna speaks" is one moment.

The strip shows one card per moment:

- the number and a small picture of the moment, drawn by the game itself;
- what is said, and who says it. A moment without a line says what it holds, for
  example **Choice: 2 answers** (Выбор: 2 ответа), **Background: bg hallway**
  (Фон: bg hallway) or **Hotspots: 3** (Активные зоны: 3). Files are named as the
  Library names them; a step with no file yet says **not chosen** (не выбран),
  a line with no words **Empty line** (Пустая реплика). Long lines are cut at
  about 40 letters with "…";
- small marks for what changes in that moment: a new background, a character who
  enters (**+** and the name), leaves (**−** and the name) or moves (arrows and
  the name), music, a sound, a choice and so on. In a low window the cards show
  only the picture;
- a line under the cards shows how long each piece of music plays;
- the last row says how the scene really ends:
  - **End of the story** (Конец истории): the story ends here;
  - **Then the story goes to:** (Дальше история идёт сюда:) and the next scene:
    the scene's own **Go to scene**, or a last **Jump to scene** step;
  - **The answers decide:** (Решают ответы:): the scene ends with a choice, or
    its last step is a choice whose answers go to other scenes. Each button names
    its answers, like **“Climb” → Climb the lighthouse**; answers that go on here
    lead where the scene itself ends, like **“Go home” → End of the story**;
  - **Depends on conditions:** (Зависит от условий:): the scene ends with
    **Branch on flags** or with a jump that has a condition. Each row says its
    condition and scene, **if** *condition* **→ Talking with Anna** (если … → …),
    and the last one **otherwise → Hallway** (иначе → …).

  A scene that no longer exists is named **(scene deleted)** (сцена удалена) in
  the warning colour. Answers or jumps earlier in the scene that lead to another
  scene follow, quieter, under **Earlier exits:** (Раньше можно уйти:): at most
  three, then **and N more** (и ещё N). In a narrow window a button shows only
  the scene, and the answers are in its tooltip. Click a button to open that
  scene.

Click a card to see that moment on the stage. A moment without a line, choice or
hotspots shows a dashed box exactly where the dialogue box will be, **Click to
add a line** (Нажмите, чтобы добавить реплику): click it, or press Enter on it, to
add a line there and type it. One Undo takes the line away again. The box is only
in the editor, never in the game or its preview.

A scene starts with what the scene before it left on the stage, as in the
game: its background and characters stay until the scene changes them. The
cards and the stage show this too. If several scenes lead into this one, they
use the first one in the **Scenes** list. While the stage still shows something
from it, the line above the stage says what, for example **Shown: background as
at the end of “Rooftop”** (Показано: фон — как в конце «Rooftop»), or
**characters**, or **background and characters**. Anything else the stage assumed follows in the same line,
after «;». The start scene, and a scene nothing leads into, start
empty. An older player template shows these first moments on an empty stage.

### Arranging the picture on the stage

Point at something on the stage to see its name, and click to select it. Click
the same place again to select what lies underneath; **Esc** lets go. From the
keyboard, **Tab** goes from one thing to the next.

After an edit that changes the look of the whole game, such as moving the
dialogue box, the stage takes no click until it has drawn it, usually for less
than a blink. If it takes longer, the frame is dimmed, and after a second the
stage says **Updating preview…** (Превью обновляется…). The settings in the panel
keep working.

#### Without a mouse

| Key | What it does |
| --- | --- |
| **Tab** / **Shift+Tab** on the stage | Selects the next or the previous thing. After the last one, **Tab** goes to its settings in the panel. |
| **Enter** on a selected thing | Types in a line or an answer. For a character or a picture it goes to its settings in the panel. With the dialogue box selected, it puts the cursor at the end of the line in it. For any other thing that is the same in every scene it does nothing, so that a stray key changes nothing: press **Tab** or **F6** to go to its settings. |
| **Shift+Tab** at the top of the panel | Goes back to the selected thing on the stage. |
| **Esc** in the panel | Goes back to the selected thing on the stage. It stays selected. |
| **Esc** on the stage | Lets go of the selected thing. While you type, the first **Esc** stops typing and the second lets go. |
| **Esc** in the strip of moments | Lets go of the selected thing, as on the stage. |
| **F6** / **Shift+F6** | Moves to the next or previous part of the window: the stage, the strip of moments, the panel and the top bar (in that order). |
| **Page Up** / **Page Down** | The previous or the next moment. |
| **Ctrl+S** (**Cmd+S** on a Mac) | Saves the project from anywhere, also while you type. What you have just typed is saved too, and the cursor stays where it was. |

- A **blue** outline means the change belongs to this moment and lasts until
  something changes it again. Earlier moments keep their look.
- A **violet** outline means the thing is the same in every scene, like the
  dialogue box. Its settings open in the panel, and the editor offers **Undo**
  (Отменить) after a change.

| To do this | Do this |
| --- | --- |
| Move a character | Drag them. They stick to the usual places; hold **Alt** to switch that off. Press **Esc** while dragging to put them back. |
| Make a character bigger or smaller | Drag a corner. The feet stay where they are. |
| Move a picture on top | Drag it where you want it on the picture. |
| Move by a tiny step | Select a character or a picture on top and press the arrow keys: 1 pixel. With **Shift**: 10 pixels. |
| Go back | **Usual place** (Обычное место) in the panel resets the character to the middle and its usual size. |
| Set exact numbers | Use the place and the size in the panel. Nothing needs dragging. |
| Change what is said | Click the words, or beside them in the same row: right of a short row the cursor goes to its end. Or select the line and press **Enter**. See below. |
| Change the dialogue box in every scene | Click the box where there is no line: under it, at the box's edges, or beside the name. Letters typed then change nothing: a hint says that the box is selected, not the line. The frame under the pointer shows what the click takes. Its violet outline means the change applies to every scene; a note offers **Undo** (Отменить). |
| Change who says the line | Click the name: the panel points out **Speaker** (Кто говорит). Click the name again for its plate, which is the same in every scene. |
| Remove a line or an answer | With the line or answer selected (press **Esc** if you are typing), press **Delete**. The editor offers **Undo** (Отменить). |

When nothing is selected, the panel shows **Put on the stage** (Добавить на
сцену): your pictures, characters and sounds. The shelf has three tabs,
**Pictures** (Картинки), **Characters** (Персонажи) and **Sound** (Звук), and a
search box to filter them. Drag one onto the stage, or click it to add it to
this moment. A character added with a click stands in the centre; if someone is
already there, on the right, then on the left. When all three places are taken,
it goes where there are the fewest characters, in front of them. A click on
another expression of a character who is on the stage changes only the picture:
the place, the size and the layer stay (see
[Who stands in front](authoring-characters.md#who-stands-in-front)). While a moment has no background yet, the stage says **Drag a
picture here from the shelf** (Перетащите сюда картинку с полки). In a moment with
answers these words go above or below the answers, or are left out when there is no
room; you can drop a picture anywhere on the stage all the same. **Import**
(Импорт) at the top of the shelf opens the file dialog right there: the files go
onto the shelf (and into the Library), and a note says how many, for example
"Added 3 files" («Добавлено 3 файла»). The shelf never shows the game's own
look (button frames, box and panel pictures, icons); those are in the
Library under **Game look** (Оформление игры). A screen's background (the
title or a menu background) stays on the shelf, and so does any picture you
used in a moment, even after you swap it out. After a style replaces the old
look, its frames stay under Game look until you reopen the project; then
they show as ordinary unused pictures.

A picture goes on the stage as what it looks like. A picture with see-through
edges, or one much narrower than the stage, comes in as a character where you
let it go. If no character wears that picture yet, a new one is made and named
after the file. The panel opens on the character, so you can type a better name.

Name pictures `name_expression` (`mira_neutral`, `mira_smile`): the first one you
use makes Mira with the expression `neutral`, and the editor offers the others as
her expressions. `-` or a space works like `_`. A two-word name stays whole if it
has no other pictures: `old_man` alone becomes "Old man" with the expression
`neutral`. If the project already has a Mira, a new character from `mira_sad` is
called "Mira sad", so you can tell the two apart.

An opaque picture shaped like the stage becomes the background from this moment
on. Hold **Shift** while dragging to use the picture the other way (or while
clicking it). The label on the stage always says what will happen.

To make a character without leaving the stage, open **Characters** (Персонажи)
and press **+ Character** (+ Персонаж) above the list. Pick a picture
or import one. The character comes into this moment and the panel opens on it.
One **Undo** takes back both the character and its entrance. You can also drop a
picture from a folder onto that tab. The new character takes a free place, as
with a click.

If the project has more pictures with the same name (`mira_smile`, `mira_sad`), the
panel offers them right away: **More pictures for Mira** (Ещё картинки для Mira).
Untick the ones you don't want and press **Add 2 expressions** (Добавить 2 эмоции),
or **Not now** (Не сейчас). The offer goes when you select another character or
another moment. Pictures that another character already uses are not offered.

To add an expression later, select the character on the stage and press
**+ Expression** (+ Эмоция) under its faces. Pick or import a picture, change the
name if you like, and press **Add** (Добавить). You can also do this in the Library.

You can also drop files from a folder onto the stage. They are copied into the
project first. One picture or sound goes on this moment, like one from the
panel, and **Shift** works the same. A character stands where you let go, and
snaps like one from the panel. When you drop two or more files, they all go to
the shelf (in the panel) and the Library, and the characters among them also
come onto the stage: the first where you let go, the others at free places. Of
several pictures of one character one comes, and the panel offers the rest. One
**Undo** takes them all off the stage. Backgrounds and sounds from such a group
stay on the shelf. Files dropped anywhere else in **Scenes** (beside the stage)
only go to the shelf. After a sound is added, a note says which moment it is in,
and the moment's card shows ♪ (♪2 when there are two sounds).

When an action has something to report — a picture or sound dropped, a character
made, a line or answer removed — a short note appears at the bottom of the
stage, usually with **Undo** (Отменить). The note about a change in every scene is
in the row under the stage, or at the top of the stage when that row has no room,
so it does not cover the dialogue box. A note stays at
least 8 seconds and while the pointer or keyboard focus is on it; after that,
doing something else closes it, and it goes by itself after about 20 seconds.
Undoing the change closes its note too.

If the stage says the player is older, build or install newer player templates.
Until then the picture does not move under the pointer, but the panel still
works.

### Typing on the stage

Click the words of a line to put the cursor there and type, right where the
player will read them, in the game's own font. The panel's text box still works
as well.

| Key | What it does |
| --- | --- |
| **Enter** | Makes the next line, said by the same person. The words after the cursor go there. |
| **Shift+Enter** | Starts a new row inside the same line. |
| **Esc** | Stops typing; the line stays selected. Press **Esc** again to let go of it. |
| **Ctrl+Z** | Undoes typing, also inside the line. The stage and the panel share one history. |

Select words to make them **bold**, *italic*, underlined, crossed out, coloured,
bigger or smaller, or written in another of the game's fonts. A small bar over
the selected words does this. It never covers the line: it sits above the
dialogue box, or under
it when there is no room above. **More** (Ещё) makes letters shake or wave
(**Weak**, **Medium**, **Strong** / Слабо, Средне, Сильно), sets the typing
speed (**Slow**, **Normal**, **Fast**, **Very fast** / Медленно, Обычно, Быстро,
Очень быстро; Very fast is four times the usual speed, the player's fastest), and
adds a pause in seconds before the next word. Until you select words, only the
pause works; it goes at the cursor. You never see tags such as `{b}`: only the
formatting. The same settings are in the panel under **Selected words**
(Выделенные слова). When you are not typing on the stage, the panel changes the
whole line (**The whole line** / Вся реплика).

A colour can also be typed as a code, for example `#FBE8D0`: click the code beside
the swatch. **Usual** (Обычный) there means the letters have the colour of the
game's look.

Click the name plate to choose who says the line, or **Narrator**
(Рассказчик) for no one. A line of narration has no name plate, so
change its speaker with **Speaker** (Кто говорит) in the panel.

Some lines are typed in a box in the panel instead, right under **Speaker**, and
the stage says why:

- the line is longer than one page of the dialogue box;
- the game's font could not be loaded here;
- the line has tags the stage cannot show as formatting;
- the line is a caption and the player template is from before captions could be typed on the stage.

A line above the box says why too. The box shares the stage's **Undo**, and
**Selected words** is greyed out there, since formatting works on the stage.
**Edit as text** (Править как текст) opens the same box for any line.

### Answers of a choice

When a moment shows a choice, click an answer to type it on its button. This
includes the choice that ends a scene: it is on the stage in the scene's last
moment.
The words appear in the button's own font, size and colour from the theme,
centred as players will see them. With a player template from before this
feature, or a font the editor cannot load, the answer is typed in a dark box
over the button instead.

| To do this | Do this |
| --- | --- |
| Add the next answer | **Enter** while typing an answer, on the stage or in the panel. |
| Move an answer up or down | **Alt+↑** or **Alt+↓** while typing it, or drag its **⠿** handle in the panel, or **↑** and **↓** there. |
| Remove an answer | Delete all its words and press **Backspace** once more (or **Esc**), or focus it with **Tab** and press **Delete**. An answer left without words goes when you stop typing; **Undo** (Отменить) brings it back. A choice keeps at least one answer; with only one, the player just clicks it to go on. |
| Choose where it leads | Click the tag beside the answer, then a scene, or **Continue here** (Продолжить здесь). A dashed **Where? Choose** (Куда? Выбрать) tag means the answer leads nowhere yet. |
| Make a new scene for it | Click the tag, then **New scene** (Новая сцена). The scene gets the answer's words as its title (with **(2)** if that title is taken) and appears on the Map next to this one; **Open it** (Открыть) goes there. |
| Show it only sometimes | **Condition** (Условие) in the panel opens the answer's condition. |

When the game keeps the line on screen during a choice (**Show the line while
choosing**, Показывать реплику во время выбора), the stage shows it too. Its words
are typed on their own moment: point at the box to read **Line from moment 3. Click
to go to it.** (Реплика из момента 3. Нажмите, чтобы перейти к ней.), and click.

The tags beside the answers belong to the editor: players never see them. A
small **if** (если) on a tag means the answer has a condition. When the answers
stand side by side, each tag is under its own answer; a scene name that does not
fit is cut with **…**, and pointing at the tag shows all of it. When a column of
answers leaves no room beside it, the tags are on the buttons, right of the
words; with little room only **→** is left, and with none there is no tag. The
scene is then chosen in the list under the answer in the panel.

While you edit, the stage shows every answer in its own place, also one that its
condition hides from the player at this moment. Such an answer is dimmed, has a
dashed border, and its tag says **hidden · if …** (скрыт · если …), or only
**hidden** (скрыт) when there is little room; point at the tag to read the whole
condition. Click it and type as in any other answer.
In the game, in **Play** (Играть) and in **Play from here** (Играть отсюда) a
hidden answer is not drawn, and the others close up.

The stage always shows the choice you selected, even when the scene has an
earlier choice whose first answer would lead elsewhere. The scene's ending has
a card of its own when the scene ends with a choice: select it to edit the
ending's answers on the stage and in the panel. To get there the stage
stays in the scene: it picks an answer that goes on here and skips jumps before
the selected moment. The line above the stage says so, for example **Shown:
jumps before the selected moment are skipped; at moment 2, answer 1 is picked**
(Показано: переходы до выбранного момента пропущены; в моменте 2 выбран ответ
1). A new answer
added with **Enter** keeps everything you type. If its button doesn't come up
on the stage, the note **This answer isn't on the stage yet. Finish typing it
in the panel** (Этого ответа пока нет на сцене. Допечатайте его в панели)
appears, and the answer's field in the panel takes over with the cursor at its
end.

A button grows by itself when an answer takes more lines than it has room for.
When all the answers together are taller than the screen, the game first closes
the gaps between them, then the room around the words, and only then makes the
text smaller. In that last case the panel says **The answers don't fit on the
screen, so the text was made smaller. Shorten them or remove some.** (Ответы не
помещаются на экране: текст уменьшен. Сократите ответы или уберите часть.)
Answers also grow with the **Text scale** a player sets in the game.

An answer wider than its button gets an amber **⚠** at the start of its tag and
the line **Doesn't fit on the button** (Не помещается на кнопке) under it in the
panel. With an older player template, where buttons don't grow, an answer with
too many lines is flagged the same way. Shorten the answer, or follow **Answer
buttons in All settings** (Кнопки ответов во Всех настройках) to make the
buttons wider or taller. The editor checks what the player actually draws, so
with a still older template (one that types answers in a dark box) it says
nothing.

### Adding to a scene

Point at a card and press the round **+** on its right side, or press
**New moment** (Новый момент) at the end of the strip. A menu opens with three
groups:

| Group | What you can add |
| --- | --- |
| **The player clicks through** (Игрок читает и нажимает) | **Line** (Реплика), **Choice** (Выбор), **Hotspots** (Активные зоны), **Caption** (Субтитр) |
| **On the picture** (На картинке) | **Background** (Фон), **Character enters** (Персонаж входит), **Character leaves** (Персонаж уходит), **Picture on top** (Картинка поверх), **Hide picture on top** (Скрыть картинку поверх) |
| **Feeling and logic** (Чувства и логика) | **Music** (Музыка), **Sound effect** (Звуковой эффект), **Camera** (Камера), **Blur, dim, tint** (Размытие, затемнение, оттенок), **Shake** (Тряска), **Remember something** (Запомнить значение), **Jump to scene** (Переход к сцене) |

The new step goes right after the moment you chose and is selected at once, so
you can fill it in in the panel. A new **Line** is typed right on the stage: the
cursor waits in the empty dialogue box with **Type the line here** (Напишите
реплику здесь). A **Caption** opens its text field over the caption itself, and
the selection frame follows the caption wherever its style places it.

### Effects on the stage

To see how a character comes in:

1. Click the card of the moment where the character enters.
2. Click its **Entrance** (Появление) mark: the mark turns blue.
3. Drag along the bar under the stage, or press ▶.
4. Pick another **Effect** or **Time** in the panel and look again.

The marks on the selected card are buttons too. Click **Entrance** (Появление),
**Exit** (Исчезновение), **Move** (Перемещение), **Expression change** (Смена
эмоции), **Background change** (Смена фона), **Insert appears** / **Insert
goes** (Вставка появляется / исчезает) or **Camera** (Камера) to open that effect
on the stage. The mark turns blue and the panel shows its settings:

- **Effect** (Эффект): pictures of the kinds this place allows; arrows move
  between them;
- **Time** (Время) in seconds, from 0 to 5 s in steps of 0.05 s. A longer time
  from an older project is kept and shown as it is;
- **Pace** (Темп): how the effect speeds up and slows down;
- **A click can skip it** (Можно пропустить щелчком).

Under the stage a bar shows the effect part-way, drawn by the game itself. Drag
along it to see any moment of the effect, or press ▶ to play it. When the
computer asks for reduced motion, the effect does not play by itself when you
open it; dragging and ▶ still work. **Shake** (Тряска) and **Scene effect**
(Эффект сцены, blur, dim or tint) have ▶ only and a grey bar that says why.

To see a scene change:

1. Open the scene and click its first card (or its last card for the way out).
2. Click **Scene starts** (Начало сцены) or **Scene ends** (Конец сцены).
3. Drag along the bar: the stage blends one scene into the other.

**Scene starts** and **Scene ends** scrub the scene
change: the stage blends the last moment of the scene the story leaves into the
first moment of the scene it enters. "Scene ends" shows the way into the first
scene this one leads to (through the first answer, if it ends with a choice).
"Scene starts" shows the way in from the first scene that leads here; the start
scene comes in from the transition colour. The bar plays the transition the game
would really use, so another scene's ending or an answer's own transition can
win over this one (see [transitions](authoring-transitions.md#scene-changes-and-priority)).
Under the settings a grey line says which scenes are shown, e.g. **Shown: coming
from “Rooftop” (first of 3 scenes)** (Показано: переход из «Rooftop» (первая из 3
сцен)). When a setting that comes first plays instead of this one, a second line
names it, and **Open** (Открыть) takes you there. If the change has no effect, the
grey bar says it is instant.

An older player template shows a still picture and a grey bar; the settings in
the panel still work. A template from before scene-change scrubbing keeps ▶ only
for **Scene starts** and **Scene ends**.

**Use for every entrance** (Для всех появлений), and the same button for the
other kinds, makes this effect the game's usual one and lets this step follow it.
A violet note says what changed, with **Undo** (Отменить); it all undoes in one
step. If the step already uses the usual effect, the button is faded. Characters
and inserts share one entrance and one exit setting, so the panel says so on an
insert.

### The camera on the stage

To move the camera:

1. Add **Camera** (Камера) from **New moment**: its frame is selected on the
   stage at once. A card that already has a camera move shows the frame from
   its **Camera** mark.
2. Drag a corner of the blue frame inward to zoom in.
3. Drag the frame to aim at what matters.
4. Press ▶ to watch the move; **Aim the camera** (Навести камеру) brings the
   frame back.

The stage shows the whole picture with a blue frame: what the player sees when
the camera stops. **Player will see** (Игрок увидит) in the panel shows that
picture, drawn by the game. The camera stays where it is **from this moment
until the next camera move** (С этого момента до следующего движения камеры).

- Drag the frame to aim; drag a corner to zoom. One drag is one undo step.
- With the frame focused, the arrows aim it by 1% (10% with Shift), and **+** and
  **−** zoom.
- The panel has **Zoom** (Приближение, 1× to 8×), **Aim** (Прицел) **Across** and
  **Down** (По ширине, По высоте) in per cent, **Move takes** (Движение длится),
  **Pace**, **Wait until it stops** (Ждать, пока не остановится), **Shake**
  (Тряска, adds a shake after this step) and **Full view** (Весь кадр).
- The camera never shows past the edge of the picture: the numbers are kept
  inside what the zoom allows.
- ▶ plays the move as the player sees it; **Aim the camera** (Навести камеру)
  brings the frame back.

### Hotspots on the stage

A **Hotspots** (Активные зоны) moment waits until the player clicks a place on
the picture. Each place is a **zone** (зона).

To make an investigation with two zones:

1. Press **New moment** and choose **Hotspots**. The toolbar under the picture,
   **Draw zones** (Рисование зон), appears.
2. Press **Rectangle** (Прямоугольник) and drag over the picture. The new zone
   is selected and opens in the panel.
3. Press **Free shape** (Свободная форма) and draw round an object by holding
   the mouse button down. Or press **Around …** (Вокруг: …) to make a zone that
   follows a character or a picture on top.
4. In the panel, type a **Tooltip** (Подсказка). The player sees it, and the
   editor names the zone with it: **Zone 2 · Old key** (Зона 2 · Старый ключ).
5. Choose what the click does in **On activation** (При активации).
6. Press **Show as player sees** (Как видит игрок) and click the zones the way
   the player will. The zone tools go away so the whole game frame shows, and
   the pressed button moves to the **Step preview** (Превью шага) row. A click
   marks the zone visited, and a note in the top-left corner of the preview says
   what the game would do (**In the game: …** / В игре: …). Press the button
   again to go back to drawing.

On the stage:

- With no zone selected, a tool draws a new zone. With a zone selected, it
  redraws that zone.
- Drag a zone to move it, and drag its handles to change its size or to move a
  point. Double-click a free shape to add a point; Alt-click a point to remove
  it. A free shape keeps up to 64 points.
- Each zone is a button: Tab reaches it, the arrows move it and **Delete**
  removes it.

The panel lists the zones of the moment. A later zone lies on top of an earlier
one; **Up** and **Down** (Выше, Ниже) change the order, and **✕** deletes a zone
(the violet note offers **Undo**). **+ Hotspot** (+ Активная зона) adds one.
For the selected zone:

| Setting | What it does |
| --- | --- |
| **Tooltip** (Подсказка) | What the player reads when pointing at the zone. |
| **Cursor** (Курсор) | The pointer over the zone. |
| **On activation** (При активации) | **Continue** (Продолжить) goes on with the scene, **Go to scene** (Перейти к сцене) opens another scene, **Inline examine** (Встроенное исследование) plays a few **Examine substeps** (Шаги исследования) and comes back to the zones. |
| **Condition** (Условие) | **Only clickable if** (Можно щёлкнуть, только если) a value is set, for example a key was found. |
| **Required** (Обязательная), **Once** (Один раз) | The player must click it before the moment can end; it disappears after one click. |
| **Hover image / outline** (Картинка при наведении / обводка) | A picture drawn over the zone while the pointer is on it. |
| **Position and size** (Место и размер) or **Points** (Точки) | The zone in per cent of the picture. The arrows change a number by 1 %, with Shift by 10 %. |
| **Transitions** (Переходы) | How the zones appear and how the hover image comes in; closed, it says **same as the whole game** (как во всей игре) or names what this moment changes. |

Until the first zone is drawn, the moment has a problem and the stage shows a
red note; drawing a zone clears it. **Completion** (Завершение) says when the
moment ends: **Manual (continue/exit when clicked)** (Вручную (переход по
действию)) ends it when a zone's click goes on, **All required hotspots** (Все
обязательные зоны) when every **Required** zone has been clicked. **Problems**
warns when a zone may fall outside the picture at 4:3 or 21:9; the **Aspect**
buttons under the stage show those shapes.

**Multiple views…** (Несколько ракурсов…) turns the moment into a room the
player can look round, with its own zones in each view and arrows between them.
The [hotspots guide](authoring-hotspots.md) explains views, required zones and
the hint.

Open **Transitions** to set **Zones appear** (Появление зон), **Hover image**
(Картинка при наведении) and, with views, **View change** (Смена ракурса). Each
has the same settings and **Use for every …** button as the effects above.

### Seeing every step

**Show every step** (Показать все шаги) turns the strip into one card per step.
Each card names the kind of step, as in the **New moment** menu (**Line**,
**Choice**, **Character enters**…), and what it holds (**2 answers**, the start
of the line, the picture's name).
**Show moments** (Показать моменты) turns it back. This changes only the view;
your scene stays the same.

All the steps of the scene are on the strip below the stage, in **Show every
step**. Drag a card to move its step, or press **Alt+↑** / **Alt+↓** on it. A
right click opens **Duplicate step** (Дублировать шаг) and **Delete step**
(Удалить шаг); **Delete** on a card deletes it too. The panel shows the settings
of the selected step. To choose how the scene ends, click **Then the story goes
to** (Дальше история идёт сюда), **End of the story** (Конец истории) or the
other words at the end of the strip: the panel shows **How it ends** (Как заканчивается сцена).

### The step preview

The row above the cards belongs to the stage. **Aspect** (Соотношение) shows the
moment in another window shape: **Project ratio** (Формат проекта), **16:9**,
**4:3** or **21:9**; in a narrow window these are one list. If the step has a transition or an animation, a ▶ button
plays it.

When the stage had to guess how the story got to this moment, a line above it
says so in plain words, with the moment's number as on its card, for example
"Shown: at moment 2, the first answer the player can pick was chosen"
(«Показано: в моменте 2 выбран первый доступный ответ»).


## Map: how scenes connect

The map shows every scene as a card and every way from one scene to another as
an arrow. It reads from left to right. Amber dashed arrows lead back to an
earlier scene. An arrow is named after the answer or zone it belongs to; the
others say **Jump** (Переход) or **Otherwise** (Иначе), for when no condition
fits. A name stands on its arrow. A long one is cut; hold the pointer over it
or over the arrow to read it whole and to see which arrow it is. Click a name to
select the scene the arrow leads to.

| To do this | Do this |
| --- | --- |
| See what is in a scene | Click its card. A card opens on the right with the list of **Moments** (Моменты). |
| Open a scene | Double-click its card, but not the name, or press **Open on the stage** (Открыть на сцене). |
| Rename a scene | Double-click the name on the card, or select the card and press F2. Enter or a click elsewhere saves, Esc keeps the old name. |
| Open, rename, delete a scene or start the story with it | Right-click the card, or press Shift+F10 on it: **Open** (Открыть), **Rename** (Переименовать), **Make it the start** (Сделать стартовой), **Delete** (Удалить). |
| Start the game there | Press **Play** (Играть) on the opened card. |
| Add a scene | **New scene** (Новая сцена). It appears in a free place with its name ready to type; Esc leaves "New scene", "New scene 2" and so on. |
| Tidy up | **Arrange** (Упорядочить) places all the cards again. |
| Find a scene | Type in **Find a scene** (Найти сцену). Other scenes fade; Enter selects the first one found. |
| See everything | **Show all** (Показать всё). **+** and **−** zoom in and out. |
| Move a card | Drag it to an empty place. |

### Connecting two scenes

Drag the card of the first scene onto the card of the scene that should follow
it, and let go. While you drag, a label shows which scenes will be connected. The
card always returns to its own place; only the connection is new. What happens
next depends on how the first scene ends now:

- **It was an ending.** The story now goes on to the second scene.
- **It ends with a choice.** The choice gets one more answer, named after the
  second scene. Open the scene to change the words.
- **It already goes to some other scene.** The editor asks what you want: **Go
  here instead…** (Перейти сюда вместо…) changes where the story goes, and **Let
  the player choose** (Дать игроку выбор) turns the ending into a choice between
  the two scenes.
  Esc, a click elsewhere or moving the map closes the question and changes
  nothing.

Two connections are refused, and nothing in your story changes:

- **Already connected** (Уже соединено): the first scene already leads there.
- **“…” branches by conditions — change its exit in the scene editor.** The way
  out of that scene depends on what the player did earlier, so the editor can't
  guess the condition for a new way. Open the scene and change it in **How it
  ends** (Как заканчивается сцена) at the end of its strip.

**Undo** takes back a connection or a move in one step.

## Library: characters, pictures and sounds

The library has five tabs: **Characters** (Персонажи), **Backgrounds** (Фоны),
**Pictures** (Картинки), **Music & sounds** (Музыка и звуки) and **Fonts**
(Шрифты). A picture that is used as a scene background is listed under
**Backgrounds**, other pictures under **Pictures**.

**Search** (Поиск) looks in the open tab. If nothing is found there but another
tab has a match, a button takes you to that tab.

### Adding files

Press **Import** (Импорт) and choose:

- **Import files…** (Импортировать файлы…) for pictures, sounds and fonts, all
  together if you like. The window lists the files with the type of each:
  **Image**, **Audio**, **Font** or **Licence** (Картинка, Звук, Шрифт,
  Лицензия). The editor guesses it; change it in the list if it is wrong. A file
  that can't go in is grey, says why and stays out. A font also needs its licence
  file: one lying next to it is found by itself, one among the chosen files is
  taken for it (**Licence for …**, Лицензия к …), and if there is none, choose it
  below the list.
  **Import (N)** (Импортировать (N)) says how many files will go in.
- **New character** (Новый персонаж).
- **Import animation…** (Импортировать анимацию…), see
  [animated images](authoring-animated-assets.md).

You can also drop files anywhere in the window. Pictures can be PNG, JPEG,
WebP or GIF; sounds OGG, MP3 or WAV; fonts TTF or OTF.

### A font of your own

A font can be added right where you choose one. Click a text on **Screens**
(Экраны) and open the **Font** (Шрифт) menu. The three choices on top say whose
font this text takes: that of the lines, the names or the menus. Under them, the
grey line says what the list below changes: **For all text in the game** (Для
всего текста игры), **For all names** (Для всех имён) or **For all menus** (Для
всех меню). The font of the lines is the font of everything: the title, menus and
buttons take it too. Once names or menus have a font of their own, they keep it,
and the line says **For lines and text without a font of its own** (Для реплик и
текста без своего шрифта).

**Add your own font…** (Добавить свой шрифт…) at the end of the list asks for two
files:

- **Font file** (Файл шрифта): `.ttf` or `.otf`, up to 64 MB;
- **Licence** (Лицензия): the `.txt` or `.md` file that came with the font. If it
  lies next to the font, the editor finds it itself and says so. The font goes
  into your game, so its licence has to go with it: without one **Add**
  (Добавить) stays off. A font file is not taken for a licence.

The game shows the new font at once. **Undo** takes the font and its licence out
of the look in one step; the files stay in the **Library**. The font is then in
the menu for lines, names and menus, and its licence is not asked again.
**Same as lines** (Как у реплик) or **Built-in font** (Встроенный шрифт) goes
back. Letters the font lacks are listed under its sample, see
[Letters a font lacks](authoring-text-and-effects.md#letters-a-font-lacks).

### A character

Click a character to change the **Display name** (Отображаемое имя), the **Name
colour** (Цвет имени), the **Expressions** (Эмоции) and the **Talk animation**
(Анимация речи). **Clear colour** (Убрать цвет) goes back to the colour of the
theme. **Where it appears** (Где появляется) lists the scenes with this
character.

The violet line **This character is the same in every scene** (Этот персонаж
одинаков во всех сценах) is a reminder that a change here shows everywhere.

An expression that the story uses can't be removed. The editor shows the places;
change them first.

### A file

Click a file to see where it is used, to listen to a sound with **Play**
(Прослушать), and to rename or delete it.

- **Rename** (Переименовать) changes the file and every place that uses it:
  scenes, characters, styles and screens. Nothing breaks. The file gets its new
  name at once, so **Undo** can't take it back, but you can rename it again.
  Your other unsaved changes stay unsaved.
- **Delete** (Удалить) first shows the places that still use the file. **Cancel**
  (Отмена) leaves it alone. **Delete anyway** (Всё равно удалить) leaves those
  places without a file, and they will show up in **Problems**.

### Author and licence

Each file in the library has an **Author and licence** (Автор и лицензия)
block. Pick the **Licence** (Лицензия) first: **CC0**, **CC BY 4.0**,
**CC BY-SA 4.0**, **SIL OFL 1.1** (fonts only), **My own work** (Моя работа) or
**Other** (Другая). Then fill in the **Author** (Автор) and where the file came
from, **Source** (Откуда). For **Other**, describe the terms in **Licence text**
(Текст лицензии). One line under the licence says what it asks of you.

- A card shows its licence in short. An amber dot means no licence yet. The
  **No licence (N)** (Без лицензии (N)) button above the cards lists all such
  files, from every tab.
- **All the rest is my work…** (Это всё моя работа…) marks every file without a
  licence as your own work. Files that already have a licence don't change.
  **Undo** takes it back in one step.
- Files the game uses with no licence show up as one warning in **Problems**
  and on **Export**. Its button opens **No licence (N)** with the first such
  file selected. A project that keeps its credits only in **Project → Credits
  and licences** (`CREDITS.md` or `ASSETS.md`), with no licence filled in on any
  file, gets no such warning.
- A **CC BY** or **CC BY-SA** file needs an author. Without one it shows up in
  **Problems**, and the jump puts you in the **Author** field.
- A font shows **Has licence** (Есть лицензия) when its licence file was added with
  it; there is nothing to fill in.
- A font whose licence file is set in the theme already shows **OFL**. Change it
  with **Open in theme** (Открыть в теме).
- Renaming a file keeps its licence. Deleting it removes the licence too;
  **Undo** brings the licence back without the file, and **Problems** offers
  **Remove entry** (Убрать запись).

When you export, the game gets `licenses/CREDITS.md` with every file grouped by
licence. Your own work is not listed. The fonts your game uses are listed too:
if you filled in nothing for a font in the **Library**, its author and licence are
taken from its licence file. If the file names no author, none is written. The text from
**Project → Credits and licences** (Авторы и лицензии) follows as "Other notes".
A project with no fonts of its own and no licences filled in exports exactly as
before.

To show the authors inside the game too, turn on **Show who made the files** in the
Credits inspector: see [Asset authors page](authoring-screens.md#asset-authors-page).

## Screens: how the game looks

**Screens** is where you change the title screen, menus, dialogue box and
everything else the player sees around the story. It has its own guide:
[Screens, Extras, Jukebox and achievements](authoring-screens.md#changing-how-screens-look).

## Project

**Project** (Проект) holds the story's title, the scene it starts with, the save
ID and the variables: the things your story remembers. **+ New variable**
(+ Новая переменная) adds it at the end of the list and puts the cursor in its
name; the note right under it offers **Undo** (Отменить).

You can also add one where you need it: **+ New** (+ Новая) next to a variable
in a condition or in **Remember something** (Запомнить значение). Type a name in
any language, choose what it holds and press **Add** (Добавить). The editor
makes the ID from the name; you can change both later in **Project**.

A **Remember something** step with no variable chosen yet doesn't stop the
preview, which goes past it. **Problems** (Проблемы) lists it, and the game
can't be exported until you choose one. A new **Jump to scene** (Переход к
сцене) is the same: it goes nowhere until you choose its scene.

A new project starts with the game's own words (menus, headings, hints, the
first scene «Начало») in the editor's language, so a project made in Russian
gives a game in Russian. They are ordinary settings of the game: change them
under **Screens** → **All settings** (Все настройки). The line under the title
on the title screen starts empty.

Don't change **Save ID** (ID сохранения) after you have given the game to
players. The game would no longer find their saves.
