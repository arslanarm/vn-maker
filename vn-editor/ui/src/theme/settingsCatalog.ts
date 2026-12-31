// Plain names, hints, limits and search words for every theme.json and
// screens.json setting, in en and ru. The rules are in the wiki page
// design/editor-v2, §13.3 (names and hints) and §13.4 (one control per kind).
//
// Paths are patterns: `[]` stands for any list index and `*` for any style id
// (`captions.styles.*`). Use `settingFor` to look up a concrete path.
// settingsCatalog.test.ts compares this file with vn-core: every field, limit
// and option must match.

export interface Text {
  en: string;
  ru: string;
}

export type SettingControl =
  | "slider" // amount with limits
  | "number" // exact amount without useful limits
  | "stepper" // small count
  | "color"
  | "border" // colour and thickness in one row
  | "segments" // two to four options
  | "list" // five or more options
  | "switch"
  | "anchor" // nine places
  | "place" // small stage with a point
  | "inset" // four numbers around a box
  | "font"
  | "asset"
  | "time"
  | "pace"
  | "words"
  | "condition"
  | "order"; // a list the artist sorts or picks from

/** Where a setting lives when nothing on the stage owns it. */
export type SettingArea = "window" | "fonts" | "transitions" | "words" | "content";

/**
 * How a stored value is shown: 0..1 as percent, ms as seconds. `see_through` inverts
 * the stored opacity (stored 0.7 is shown as 30 %), so a form must never show it as it
 * is. Convert with `shownValue` and `storedValue`.
 */
export type SettingShow = "percent" | "see_through" | "seconds";

export interface Setting {
  file: "theme" | "screens";
  path: string;
  /** `visual_elements` id; `*` stands for a style id, index or group id. */
  owner: string | null;
  area?: SettingArea;
  /** Section of the owner, such as "Pointed at" or "Name". */
  part?: Text;
  label: Text;
  hint: Text;
  control: SettingControl;
  /** Settings with the same `join` are edited by one control. */
  join?: string;
  show?: SettingShow;
  unit?: Text;
  /** Limits in stored units, equal to the vn-core range. Absent: the core sets none. */
  min?: number;
  max?: number;
  maxLength?: number;
  options?: Record<string, Text>;
  /** What an empty value means. */
  whenEmpty?: Text;
  /** A colour the player really draws when the value is empty (the swatch shows it filled). */
  emptyColor?: string;
  /** The setting whose colour stands in for an empty one. */
  emptyFrom?: string;
  search: { en: string[]; ru: string[] };
  /** Position among the owner's main settings in the inspector, from 0. */
  top?: number;
  /** Path of a switch in the same file; this setting shows only while it is on. */
  onlyWhen?: string;
  /** One of the sounds of tabs and small controls: plays only while
   * `menus.control_sounds` is on, and setting it turns that on. */
  controlSound?: boolean;
  /** The player accepts the value but does not use it here, and why. */
  inactive?: Text;
  /** A switch whose absence means "the opposite of the switch at `notOf`"
   * (`title.divider.enabled`): the form shows that, a click stores an explicit
   * value, and Reset removes it again. */
  whenAbsent?: { notOf: string };
}

const tx = (en: string, ru: string): Text => ({ en, ru });

// ---------------------------------------------------------------------------
// Kinds
// ---------------------------------------------------------------------------

type Kind = Pick<Setting, "control"> & Partial<Setting> & { search: Setting["search"] };
type Extra = Partial<Omit<Setting, "search">> & { find?: [string, string] };

const words = (en: string, ru: string) => ({ en: en.split(" "), ru: ru.split(" ") });
const PX = tx("px", "px");
const PERCENT = tx("%", "%");
const SECONDS = tx("s", "с");

const W = {
  color: words("colour color fill tint", "цвет заливка краска"),
  seeThrough: words("see-through opacity transparency alpha", "прозрачность непрозрачность видимость"),
  space: words("space gap margin padding distance", "отступ промежуток поля расстояние"),
  size: words("size width height big small", "размер ширина высота крупнее мельче"),
  letters: words("letter text font size big", "буквы текст шрифт кегль размер"),
  lines: words("line spacing leading gap", "строки интервал межстрочный"),
  font: words("font typeface letters", "шрифт гарнитура буквы"),
  picture: words("picture image art png", "картинка изображение рисунок арт"),
  sound: words("sound audio noise", "звук аудио шум"),
  border: words("border frame outline line", "рамка обводка линия контур"),
  place: words("place position move", "место положение позиция сдвинуть"),
  align: words("align side left right centre", "выравнивание сторона слева справа центр"),
  edges: words("edge corner slice 9-slice stretch", "край углы разрез растяжение"),
  count: words("count number grid", "количество число сетка"),
  toggle: words("show hide turn on off", "показать скрыть включить выключить"),
  effect: words("effect transition animation", "эффект переход анимация"),
  time: words("time duration speed seconds", "время длительность скорость секунды"),
  pace: words("pace easing smooth", "плавность темп ускорение"),
  words: words("word text label caption", "слово текст подпись название"),
  id: words("id name key", "имя ключ идентификатор"),
  mode: words("mode look layout", "режим вид раскладка"),
};

const color: Kind = { control: "color", search: W.color };
const seeThrough: Kind = { control: "slider", show: "see_through", unit: PERCENT, min: 0, max: 1, search: W.seeThrough };
const percent = (min = 0, max = 1, search = W.size): Kind => ({ control: "slider", show: "percent", unit: PERCENT, min, max, search });
const px = (min: number, max: number, search = W.size): Kind => ({ control: "slider", unit: PX, min, max, search });
const free = (unit: Text | undefined, search = W.size): Kind => ({ control: "number", unit, search });
const count = (min?: number, max?: number): Kind => ({ control: "stepper", min, max, search: W.count });
const seconds = (max: number): Kind => ({ control: "time", show: "seconds", unit: SECONDS, min: 0, max, search: W.time });
const toggle: Kind = { control: "switch", search: W.toggle };
const picture: Kind = { control: "asset", search: W.picture };
const sound: Kind = { control: "asset", search: W.sound };
const typed = (maxLength?: number): Kind => ({ control: "words", maxLength, search: W.words });
const pick = (options: Record<string, Text>, search = W.mode): Kind => ({
  control: Object.keys(options).length > 4 ? "list" : "segments",
  options,
  search,
});

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

const ALIGN = { left: tx("Left", "Слева"), center: tx("Centre", "По центру"), right: tx("Right", "Справа") };
const SIDE = { left: tx("Left", "Слева"), right: tx("Right", "Справа") };
const ARRANGED_AS = tx("Arranged as", "Раскладка");
/** Found by its old Russian name too, the one the section above it keeps. */
const ARRANGED_FIND: Extra = { find: ["arranged", "расположение"] };
const FLOW = { vertical: tx("Column", "Столбиком"), horizontal: tx("Row", "В ряд") };
const PLACES = {
  top_left: tx("Top left", "Вверху слева"),
  top_center: tx("Top", "Вверху"),
  top_right: tx("Top right", "Вверху справа"),
  center_left: tx("Left", "Слева"),
  center: tx("Centre", "В центре"),
  center_right: tx("Right", "Справа"),
  bottom_left: tx("Bottom left", "Внизу слева"),
  bottom_center: tx("Bottom", "Внизу"),
  bottom_right: tx("Bottom right", "Внизу справа"),
};
const FONT_ROLES = {
  dialogue: tx("Dialogue font", "Шрифт реплик"),
  name: tx("Name font", "Шрифт имён"),
  ui: tx("Menu font", "Шрифт меню"),
};
const BUTTON_LOOK = { box: tx("Box", "Прямоугольник"), text: tx("Words only", "Только слова"), image: tx("Picture", "Картинка") };
const FIT = { cover: tx("Fill and crop", "Заполнить с обрезкой"), contain: tx("Show whole", "Показать целиком") };
const LAYER = { back: tx("Behind", "Позади"), front: tx("In front", "Впереди") };
export const PACE = {
  linear: tx("Even", "Ровно"),
  ease_in: tx("Slow start", "Мягкий старт"),
  ease_out: tx("Slow end", "Мягкий финиш"),
  ease_in_out: tx("Slow start and end", "Мягко с обеих сторон"),
};
export const EFFECTS = {
  none: tx("Cut", "Сразу"),
  fade: tx("Fade", "Затухание"),
  dissolve: tx("Dissolve", "Растворение"),
  slide: tx("Slide", "Сдвиг"),
  push: tx("Push", "Выталкивание"),
  wipe: tx("Wipe", "Шторка"),
  zoom: tx("Zoom", "Приближение"),
  fade_zoom: tx("Fade and zoom", "Затухание с приближением"),
};
const DIRECTIONS = {
  left: tx("From the left", "Слева"),
  right: tx("From the right", "Справа"),
  up: tx("From the top", "Сверху"),
  down: tx("From the bottom", "Снизу"),
  in: tx("Growing", "Увеличиваясь"),
  out: tx("Shrinking", "Уменьшаясь"),
};
const only = <T extends Record<string, Text>>(all: T, ...keys: (keyof T)[]) =>
  Object.fromEntries(keys.map((key) => [key, all[key]])) as Record<string, Text>;

const FULL_EFFECTS = only(EFFECTS, "none", "fade", "dissolve", "slide", "push", "wipe", "zoom");
const ELEMENT_EFFECTS = only(EFFECTS, "none", "fade", "dissolve", "slide", "zoom", "fade_zoom");

const NOT_YET = tx("The game does not use this setting yet.", "Игра пока не использует эту настройку.");
const NONE = tx("None", "Нет");
const NO_FILL = tx("No fill", "Без заливки");
const NO_SOUND = tx("Silent", "Без звука");
const USUAL_PLACE = tx("Stays at its usual place", "Остаётся на обычном месте");

// ---------------------------------------------------------------------------
// Collecting
// ---------------------------------------------------------------------------

const ALL: Setting[] = [];

interface Scope {
  file: Setting["file"];
  root: string;
  owner: string | null;
  area?: SettingArea;
  part?: Text;
}

type Add = (key: string, label: Text, hint: Text, kind: Kind, extra?: Extra) => void;

const joinPath = (root: string, key: string) => (root && key ? `${root}.${key}` : root || key);

function scope(root: string, owner: string | null, part?: Text, more: Partial<Scope> = {}): Add & { at: Scope } {
  const at: Scope = { file: "theme", root, owner, part, ...more };
  const add: Add = (key, label, hint, kind, extra = {}) => {
    const { find, ...rest } = extra;
    const base = { ...kind, ...rest };
    const search = find
      ? { en: [...kind.search.en, ...find[0].split(" ")], ru: [...kind.search.ru, ...find[1].split(" ")] }
      : kind.search;
    ALL.push({
      file: at.file,
      path: joinPath(root, key),
      owner: at.owner,
      ...(at.area ? { area: at.area } : {}),
      ...(at.part ? { part: at.part } : {}),
      label,
      hint,
      ...base,
      search,
    });
  };
  return Object.assign(add, { at });
}

type Of = Text; // "the answers" / "ответов" (genitive)

const within = (s: { at: Scope }, key: string, part = s.at.part) =>
  scope(joinPath(s.at.root, key), s.at.owner, part, { area: s.at.area, file: s.at.file });

// ---------------------------------------------------------------------------
// Shared blocks: each repeats in several places of the theme
// ---------------------------------------------------------------------------

/** TextStyle. Only dialogue text and the splash use the line spacing. */
function letters(s: { at: Scope }, key: string, of: Of, o: { lines?: boolean; font?: boolean; part?: Text } = {}) {
  const add = within(s, key, o.part ?? s.at.part);
  add("font", tx("Font", "Шрифт"), tx(`The font for ${of.en}`, `Шрифт для ${of.ru}`),
    { control: "font", options: FONT_ROLES, search: W.font },
    { whenEmpty: tx("Same as the place usually has", "Обычный для этого места"), ...(o.font === false ? { inactive: NOT_YET } : {}) });
  add("color", tx("Text colour", "Цвет текста"), tx(`The colour of the letters in ${of.en}`, `Цвет букв для ${of.ru}`), color);
  add("size", tx("Letter size", "Размер букв"), tx(`How big the letters are in ${of.en}`, `Насколько крупные буквы у ${of.ru}`), px(8, 200, W.letters));
  add("line_spacing", tx("Space between lines", "Между строками"),
    tx(`Extra gap between the lines of ${of.en}`, `Дополнительный промежуток между строками у ${of.ru}`),
    px(0, 100, W.lines), o.lines ? {} : { inactive: NOT_YET });
}

function border(s: { at: Scope }, key: string, of: Of, o: { when?: Text; optional?: boolean } = {}) {
  const add = within(s, key);
  const when = o.when ?? tx("", "");
  const join = add.at.root;
  add("color", tx("Border colour", "Цвет рамки"), tx(`The line around ${of.en}${when.en}`, `Линия вокруг ${of.ru}${when.ru}`),
    { ...color, control: "border", search: W.border }, { join, whenEmpty: tx("No border", "Без рамки") });
  add("width", tx("Border thickness", "Толщина рамки"),
    tx(`How thick the line around ${of.en} is${when.en}. 0 removes it`, `Толщина линии вокруг ${of.ru}${when.ru}. 0 убирает рамку`),
    { ...px(0, 40, W.border), control: "border" }, { join });
}

function pictureEdges(s: { at: Scope }, key: string, inactive?: Text) {
  const add = within(s, key);
  const extra = { join: add.at.root, ...(inactive ? { inactive } : {}) };
  const edge = (side: string, name: Text, of: Text) =>
    add(side, name, tx(`How much of the ${of.en} of the picture never stretches, so its corners keep their shape`,
      `Какая часть картинки ${of.ru} не растягивается, чтобы углы сохранили форму`),
    { control: "inset", unit: PX, search: W.edges }, extra);
  edge("left", tx("Left edge kept", "Край слева"), tx("left side", "слева"));
  edge("right", tx("Right edge kept", "Край справа"), tx("right side", "справа"));
  edge("top", tx("Top edge kept", "Край сверху"), tx("top", "сверху"));
  edge("bottom", tx("Bottom edge kept", "Край снизу"), tx("bottom", "снизу"));
  add("scale", tx("Picture detail", "Детальность картинки"),
    tx("Use 2 or 4 when the picture is drawn two or four times larger than it appears", "Поставьте 2 или 4, если картинка нарисована в два или четыре раза крупнее, чем видна в игре"),
    { ...count(), search: W.edges }, inactive ? { inactive } : {});
}

function inside(s: { at: Scope }, key: string, of: Of, max: number) {
  const add = within(s, key);
  const side = (name: string, label: Text, hint: Text) =>
    add(name, label, hint, { control: "inset", unit: PX, min: 0, max, search: W.space }, { join: add.at.root });
  side("left", tx("Space inside, left", "Поля внутри, слева"), tx(`Gap between the left edge and ${of.en}`, `Расстояние от левого края до ${of.ru}`));
  side("top", tx("Space inside, top", "Поля внутри, сверху"), tx(`Gap between the top edge and ${of.en}`, `Расстояние от верхнего края до ${of.ru}`));
  side("right", tx("Space inside, right", "Поля внутри, справа"), tx(`Gap between the right edge and ${of.en}`, `Расстояние от правого края до ${of.ru}`));
  side("bottom", tx("Space inside, bottom", "Поля внутри, снизу"), tx(`Gap between the bottom edge and ${of.en}`, `Расстояние от нижнего края до ${of.ru}`));
}

/** Place as fractions of the screen. */
function place(s: { at: Scope }, key: string, of: Of, extra: Extra = {}) {
  const add = within(s, key);
  const kind: Kind = { ...percent(0, 1, W.place), control: "place" };
  add("x", tx("Place across", "Место по ширине"), tx(`Where ${of.en} stands between the left and the right edge`, `Где между левым и правым краем находится ${of.ru}`), kind, { join: add.at.root, ...extra });
  add("y", tx("Place down", "Место по высоте"), tx(`Where ${of.en} stands between the top and the bottom edge`, `Где между верхним и нижним краем находится ${of.ru}`), kind, { join: add.at.root, ...extra });
}

/** Positioning: one of nine places plus a shift in px. */
function sticks(s: { at: Scope }, key: string, of: Of) {
  const add = within(s, key);
  add("anchor", tx("Sticks to", "Где стоит"), tx(`The corner, edge or centre that holds ${of.en} on any screen size`, `Угол, край или центр, у которого ${of.ru} остаётся на любом экране`),
    { control: "anchor", options: PLACES, search: W.place }, { whenEmpty: USUAL_PLACE });
  const shift: Kind = { control: "place", unit: PX, min: -10000, max: 10000, search: W.place };
  add("offset.x", tx("Shift sideways", "Сдвиг вбок"), tx("Counted from the place chosen in “Sticks to”. More than 0 moves it right, less than 0 left", "Считается от места, выбранного в «Где стоит». Больше 0: вправо, меньше 0: влево"), shift, { join: `${add.at.root}.offset`, whenEmpty: USUAL_PLACE });
  add("offset.y", tx("Shift up or down", "Сдвиг по высоте"), tx("Counted from the place chosen in “Sticks to”. More than 0 moves it down, less than 0 up", "Считается от места, выбранного в «Где стоит». Больше 0: вниз, меньше 0: вверх"), shift, { join: `${add.at.root}.offset`, whenEmpty: USUAL_PLACE });
}

const STATES: [string, Text, Text][] = [
  ["normal", tx("Usual look", "Обычный вид"), tx("", "")],
  ["hover", tx("Pointed at", "При наведении"), tx(" when pointed at", " при наведении")],
  ["pressed", tx("Pressed", "При нажатии"), tx(" while pressed", " в момент нажатия")],
  ["disabled", tx("Not available", "Когда недоступно"), tx(" when not available", ", когда нажать нельзя")],
];

/** The switch that lets tabs and small controls play their own sounds. */
export const CONTROL_SOUNDS = "menus.control_sounds";
const CONTROL_SOUNDS_NAME = tx("Sounds on tabs and small buttons", "Звуки на вкладках и малых кнопках");
const CONTROL_SOUND_NOTE = tx(
  ` Plays only with “${CONTROL_SOUNDS_NAME.en}” on`,
  ` Звучит, только когда включены «${CONTROL_SOUNDS_NAME.ru}»`,
);
const MENU_CLICK = tx("The menu buttons' sound", "Звук кнопок меню");

/**
 * ButtonStyle. `prefix` keeps two button blocks of one owner apart.
 * `sounds`: which of its own sounds the player plays. `control`: its sounds are
 * those of a tab or small control (see `CONTROL_SOUNDS`); `clickFallback`: an
 * empty click sound plays the menu buttons' click, as it always did.
 */
function button(root: string, owner: string | null, of: Of, o: { prefix?: Text; sounds?: "both" | "hover"; control?: "both" | "click"; clickFallback?: boolean; states?: string[]; inactive?: Text } = {}) {
  const name = (text: Text) => (o.prefix ? tx(`${o.prefix.en}: ${text.en}`, `${o.prefix.ru}: ${text.ru}`) : text);
  const from = ALL.length;
  for (const [state, title, whenState] of STATES) {
    const start = ALL.length;
    const add = scope(`${root}.${state}`, owner, name(title));
    const when = root.endsWith(".disabled") ? tx("", "") : whenState;
    add("color", tx("Colour", "Цвет"), tx(`The fill of ${of.en}${when.en}`, `Заливка ${of.ru}${when.ru}`), color);
    // The usual look has no colour of its own for the words: "Words" has it.
    if (state !== "normal") {
      scope(`${root}.text_colors`, owner, name(title))(state, tx("Text colour", "Цвет текста"), tx(`The colour of the words of ${of.en}${when.en}`, `Цвет слов ${of.ru}${when.ru}`), color, { whenEmpty: tx("As normal", "Как обычно"), emptyFrom: `${root}.text.color` });
    }
    add("opacity", tx("See-through", "Прозрачность"), tx(`How much of the picture behind shows through ${of.en}${when.en}`, `Насколько сквозь заливку ${of.ru} видно то, что позади${when.ru}`), seeThrough);
    add("image", tx("Picture", "Картинка"), tx(`Your own drawing instead of a plain box for ${of.en}${when.en}`, `Ваш рисунок вместо простого прямоугольника для ${of.ru}${when.ru}`), picture, { whenEmpty: tx("Plain box", "Простой прямоугольник") });
    pictureEdges(add, "slice");
    border(add, "border", of, { when });
    if (o.states && !o.states.includes(state)) {
      for (const entry of ALL.slice(start)) entry.inactive = NOT_YET;
    }
  }
  const own = scope(root, owner, name(tx("Words", "Слова")));
  letters(own, "text", of);
  const look = scope(root, owner, name(tx("Shape", "Форма")));
  look("variant", tx("Drawn as", "Вид"), tx(`The shape of ${of.en}: a box, plain words or your picture`, `Вид ${of.ru}: прямоугольник, только слова или ваша картинка`), pick(BUTTON_LOOK));
  const line = scope(`${root}.underline`, owner, name(tx("Line under the words", "Линия под словами")));
  line("color", tx("Line colour", "Цвет линии"), tx("The line under the words when pointed at. Only for “Words only”", "Линия под словами при наведении. Только для вида «Только слова»"), { ...color, control: "border", search: W.border }, { join: `${root}.underline` });
  line("width", tx("Line thickness", "Толщина линии"), tx("How thick the line under the words is. Only for “Words only”", "Толщина линии под словами. Только для вида «Только слова»"), { ...px(0, 12, W.border), control: "border" }, { join: `${root}.underline` });
  const noise = scope(`${root}.sounds`, owner, name(tx("Sounds", "Звуки")));
  const note = (yes: boolean, hint: Text): Text => (yes ? tx(hint.en + "." + CONTROL_SOUND_NOTE.en, hint.ru + "." + CONTROL_SOUND_NOTE.ru) : hint);
  const hoverControl = o.control === "both";
  const clickControl = o.control !== undefined;
  noise("hover", tx("Sound when pointed at", "Звук при наведении"), note(hoverControl, tx(`Plays when the pointer moves onto ${of.en}`, `Звук для ${of.ru} в момент наведения`)), sound,
    { whenEmpty: NO_SOUND, ...(hoverControl ? { controlSound: true } : o.sounds ? {} : { inactive: NOT_YET }) });
  noise("click", tx("Sound when pressed", "Звук при нажатии"), note(clickControl, tx(`Plays when the player presses ${of.en}`, `Звук для ${of.ru} в момент нажатия`)), sound,
    { whenEmpty: o.clickFallback ? MENU_CLICK : NO_SOUND, ...(clickControl ? { controlSound: true } : o.sounds === "both" ? {} : { inactive: NOT_YET }) });
  if (o.inactive) for (const entry of ALL.slice(from)) entry.inactive = o.inactive;
}

function slider(root: string, owner: string, part: Text | undefined, o: { hoverArt: boolean; settingsArt?: boolean }) {
  const add = scope(root, owner, part);
  const unused = o.hoverArt ? {} : { inactive: NOT_YET };
  const plain = tx("Plain colour", "Простой цвет");
  add("track_color", tx("Line colour", "Цвет линии"), tx("The empty part of the slider", "Пустая часть ползунка"), color);
  add("track_height", tx("Line thickness", "Толщина линии"), tx("How thick the slider line is. It cannot be thicker than the knob", "Толщина линии ползунка. Она не может быть толще бегунка"), px(2, 60));
  add("fill_color", tx("Filled part", "Заполненная часть"), tx("The part of the line before the knob", "Часть линии до бегунка"), color);
  add("knob_color", tx("Knob colour", "Цвет бегунка"), tx("The round knob the player drags", "Круглый бегунок, который тянет игрок"), color);
  if (o.settingsArt) {
    add("value_color", tx("Value colour", "Цвет значения"), tx("The numbers and chosen words on the right of a setting, such as “80%”", "Числа и выбранные слова справа от настройки, например «80%»"), color, { whenEmpty: tx("Pale blue", "Бледно-голубой"), emptyColor: "#b4cdfa" });
  }
  add("knob_size", tx("Knob size", "Размер бегунка"), tx("A bigger knob is easier to grab", "Крупный бегунок легче схватить"), px(6, 60));
  add("knob_image", tx("Knob picture", "Картинка бегунка"), tx("Your own drawing instead of the round knob", "Ваш рисунок вместо круглого бегунка"), picture, { whenEmpty: plain });
  add("knob_hover_image", tx("Knob picture, pointed at", "Картинка бегунка при наведении"), tx("The knob while the slider is chosen or the pointer is on it", "Бегунок, пока ползунок выбран или на него наведён указатель"), picture, { whenEmpty: tx("Same as usual", "Как обычно"), ...unused });
  add("knob_active_image", tx("Knob picture, dragged", "Картинка бегунка при движении"), tx("The knob while the player drags it", "Бегунок, пока игрок его тянет"), picture, { whenEmpty: tx("Same as pointed at", "Как при наведении"), ...unused });
  add("track_image", tx("Line picture", "Картинка линии"), tx("Your own drawing for the empty part", "Ваш рисунок для пустой части"), picture, { whenEmpty: plain });
  pictureEdges(add, "track_slice");
  add("fill_image", tx("Filled part picture", "Картинка заполнения"), tx("Your own drawing for the part before the knob", "Ваш рисунок для части до бегунка"), picture, { whenEmpty: plain, ...unused });
  if (o.settingsArt) {
    add("settings_art", tx("Use these pictures in Settings too", "Эти картинки и в «Настройках»"), tx("The filled part, and the knob when pointed at or dragged. When off, these pictures show only on the Music tab.", "Заполнение и бегунок при наведении и движении. Если выключить, эти картинки видны только на вкладке «Музыка»"), toggle);
  }
  add("padding", tx("Space around", "Отступ вокруг"), tx("Shortens the line at both ends and enlarges the knob", "Укорачивает линию с обоих концов и увеличивает бегунок"), px(0, 200, W.space));
}

function card(root: string, owner: string, of: Of, thumb: { owner: string; min: number; what: Text; frame: boolean }) {
  const add = scope(root, owner, tx("Card", "Карточка"));
  add("background", tx("Colour", "Цвет"), tx(`The fill of ${of.en}`, `Заливка ${of.ru}`), color, { find: ["background", "фон"] });
  add("opacity", tx("See-through", "Прозрачность"), tx(`How much of the screen behind shows through ${of.en}`, `Насколько сквозь заливку ${of.ru} видно экран`), seeThrough);
  add("image", tx("Picture frame", "Рамка-картинка"), tx("Your own drawing instead of a plain box", "Ваш рисунок вместо простого прямоугольника"), picture, { whenEmpty: tx("Plain box", "Простой прямоугольник") });
  pictureEdges(add, "slice");
  border(add, "border", of);
  add("padding", tx("Space inside", "Поля внутри"), tx("Gap between the edge of a card and what is on it", "Расстояние от края карточки до содержимого"), px(0, 200, W.space));
  letters(add, "title_style", tx("card titles", "заголовков карточек"), { part: tx("Title", "Заголовок") });
  letters(add, "preview_style", tx("the small text on a card", "мелкого текста на карточке"), { part: tx("Small text", "Мелкий текст") });
  letters(add, "time_style", tx("the date and time", "даты и времени"), { part: tx("Date", "Дата") });
  const art = scope(`${root}.thumb`, thumb.owner, tx("Picture on the card", "Картинка на карточке"));
  art("width", tx("Picture width", "Ширина картинки"), tx(`How wide ${thumb.what.en} is on the card`, `Ширина ${thumb.what.ru} на карточке`), px(thumb.min, 1000));
  art("height", tx("Picture height", "Высота картинки"), tx(`How tall ${thumb.what.en} is on the card`, `Высота ${thumb.what.ru} на карточке`), px(20, 1000));
  art("fit", tx("Picture fit", "Как вписать"), tx("Fill the space and crop the edges, or show the whole picture", "Заполнить место и обрезать края или показать картинку целиком"), pick(FIT, W.picture));
  const unused = thumb.frame ? {} : { inactive: NOT_YET };
  art("frame_image", tx("Frame over the picture", "Рамка поверх картинки"), tx("Your own frame drawn on top of the picture", "Ваша рамка, нарисованная поверх картинки"), picture, { whenEmpty: NONE, ...unused });
  pictureEdges(art, "frame_slice", thumb.frame ? undefined : NOT_YET);
}

function grid(root: string, owner: string, of: Of, limits: boolean) {
  const add = scope(root, owner, tx("Grid", "Сетка"));
  const gap: Kind = limits ? px(0, 200, W.space) : free(PX, W.space);
  add("columns", tx("Columns", "Столбцы"), tx(`How many ${of.en} stand side by side`, `Сколько ${of.ru} стоит рядом`), limits ? count(1, 8) : count());
  add("rows", tx("Rows", "Строки"), tx(`How many rows of ${of.en} are seen at once`, `Сколько рядов ${of.ru} видно сразу`), limits ? count(1, 8) : count());
  add("gap_x", tx("Space between columns", "Между столбцами"), tx(`Gap between ${of.en} side by side`, `Расстояние между столбцами ${of.ru}`), gap);
  add("gap_y", tx("Space between rows", "Между строками"), tx(`Gap between ${of.en} above each other`, `Расстояние между рядами ${of.ru}`), gap);
}

function tabs(root: string, owner: string, o: { items: boolean }) {
  const add = scope(root, owner, tx("Tabs", "Вкладки"));
  add("orientation", ARRANGED_AS, tx("Tabs in a row along the top, or in a column at the side", "Вкладки в ряд сверху или столбиком сбоку"), pick(FLOW), ARRANGED_FIND);
  add("gap", tx("Space between tabs", "Между вкладками"), tx("Gap between neighbouring tabs", "Расстояние между соседними вкладками"), px(0, 80, W.space));
  place(add, "position", tx("the row of tabs", "полоса вкладок"), { whenEmpty: USUAL_PLACE });
  if (o.items) {
    const item = scope(`${root}.items[]`, owner, tx("One tab", "Одна вкладка"));
    item("id", tx("Inner name", "Внутреннее имя"), tx("Connects the tab with its groups. Players never see it", "Связывает вкладку с её группами. Игроки его не видят"), { control: "words", search: W.id });
    item("label_key", tx("Word on the tab", "Слово на вкладке"), tx("What the player reads on this tab", "Что игрок читает на этой вкладке"), typed(80));
  }
  button(`${root}.style`, owner, tx("the tabs", "вкладок"), { control: "both" });
}

interface TransitionOptions {
  effects: Record<string, Text>;
  /** Covers the whole screen (scene, background, view). */
  full?: boolean;
  direction?: boolean;
  wait?: Text;
}

function transition(root: string, owner: string | null, area: SettingArea | undefined, part: Text, of: Of, o: TransitionOptions) {
  const add = scope(root, owner, part, { area });
  const zooms = "zoom" in o.effects;
  const noZoom = zooms ? {} : { inactive: tx("This change has no zoom effect.", "Здесь нет эффекта приближения.") };
  const wholeOnly = o.full ? {} : { inactive: tx("Only for effects that cover the whole screen.", "Только для эффектов на весь экран.") };
  add("kind", tx("Effect", "Эффект"), tx(`How ${of.en}. “Cut” changes it at once`, `Как ${of.ru}. «Сразу» меняет без эффекта`), pick(o.effects, W.effect));
  add("duration_ms", tx("Time", "Время"), tx("How long the effect lasts. 0 changes the picture at once", "Сколько длится эффект. 0 меняет картинку сразу"), seconds(5000));
  add("easing", tx("Pace", "Темп"), tx("Whether the movement starts or ends gently", "Плавно ли движение начинается и заканчивается"), { control: "pace", options: PACE, search: W.pace });
  add("direction", tx("Direction", "Направление"), tx("The side the effect comes from. For zoom: growing or shrinking", "С какой стороны идёт эффект. Для приближения: рост или уменьшение"), pick(DIRECTIONS, W.effect),
    { whenEmpty: tx("Chosen by the effect", "Выбирает сам эффект"), ...(o.direction === false ? { inactive: tx("The direction follows the movement itself.", "Направление задаёт само движение.") } : {}) });
  add("color", tx("Colour in between", "Цвет между кадрами"), tx("The colour the picture fades through. Only for “Fade”", "Цвет, через который проходит затухание. Только для «Затухания»"), color, { whenEmpty: tx("The colour set for all fades", "Общий цвет затуханий"), ...wholeOnly });
  add("phase", tx("Fade order", "Порядок затухания"), tx("Fade the old picture out first, or only fade the new one in", "Сначала убрать старую картинку или только проявить новую"),
    pick({ out_in: tx("Out, then in", "Убрать и проявить"), in: tx("Only in", "Только проявить") }, W.effect), { whenEmpty: tx("Out, then in", "Убрать и проявить"), ...wholeOnly });
  add("scale_from", tx("Size at the start", "Размер в начале"), tx("100% is the usual size. Only for zoom effects", "100% это обычный размер. Только для приближения"), percent(0.1, 4), { whenEmpty: tx("Chosen by the effect", "Выбирает сам эффект"), ...noZoom });
  add("scale_to", tx("Size at the end", "Размер в конце"), tx("100% is the usual size. Only for zoom effects", "100% это обычный размер. Только для приближения"), percent(0.1, 4), { whenEmpty: tx("Chosen by the effect", "Выбирает сам эффект"), ...noZoom });
  add("skippable", tx("A click can skip it", "Можно пропустить щелчком"), tx("A click finishes the effect at once. When off, the player waits for the end", "Щелчок сразу завершает эффект. Если выключить, игрок ждёт конца"), toggle, { find: ["skip", "пропуск"] });
  add("wait", tx("Story waits for it", "История ждёт"), tx("The next line appears only when the effect has ended", "Следующая реплика появится, только когда эффект закончится"), toggle, o.wait ? { inactive: o.wait } : {});
}

const ALWAYS_WAITS = tx("The story always waits for effects that cover the whole screen.", "Эффектов на весь экран история ждёт всегда.");
const NEVER_WAITS = tx("Hotspots never make the story wait.", "Зоны никогда не задерживают историю.");

// ---------------------------------------------------------------------------
// Window and fonts
// ---------------------------------------------------------------------------

const windowArea = scope("screen", null, undefined, { area: "window" });
windowArea("base_width", tx("Game width", "Ширина игры"), tx("The width your screens are designed for. 1280 × 720 suits most games", "Ширина, на которую рассчитаны экраны. Большинству игр подходит 1280 × 720"), { ...free(PX), min: 640, max: 3840 }, { find: ["resolution", "разрешение"] });
windowArea("base_height", tx("Game height", "Высота игры"), tx("The height your screens are designed for", "Высота, на которую рассчитаны экраны"), { ...free(PX), min: 360, max: 2160 }, { find: ["resolution", "разрешение"] });
windowArea("scaling", tx("On other screen sizes", "На других экранах"), tx("What happens when the player's window is not the size of the game", "Что происходит, если окно игрока не совпадает с размером игры"),
  pick({ native: tx("Keep sizes, use the space", "Сохранить размеры"), stretch: tx("Stretch to fill", "Растянуть"), fit: tx("Scale with bars", "Вписать с полосами") }), { find: ["scale resize window", "масштаб окно"] });
windowArea("letterbox_color", tx("Colour of the bars", "Цвет полос"), tx("The bars around the game. Only with “Scale with bars”", "Полосы вокруг игры. Только для «Вписать с полосами»"), color, { find: ["letterbox", "поля"] });
windowArea("window_title", tx("Window title", "Заголовок окна"), tx("The name at the top of the game window and the browser tab", "Название вверху окна игры и на вкладке браузера"), typed(120), { whenEmpty: tx("The title of the project", "Название проекта") });
windowArea("icon", tx("Game icon", "Значок игры"), tx("The small picture of the window and the browser tab", "Маленькая картинка окна и вкладки браузера"), picture, { whenEmpty: tx("No icon of its own", "Без своего значка"), find: ["favicon", "иконка"] });

function fontFiles(root: string, part: Text, of: Of, optional: boolean) {
  const faces: [string, Text, Text][] = [
    ["", tx("", ""), tx("", "")],
    ["bold", tx("Bold: ", "Жирный: "), tx("bold ", "жирных слов ")],
    ["italic", tx("Italic: ", "Курсив: "), tx("italic ", "курсивных слов ")],
    ["bold_italic", tx("Bold italic: ", "Жирный курсив: "), tx("bold italic ", "слов жирным курсивом ")],
  ];
  for (const [key, name, kind] of faces) {
    const add = scope(joinPath(root, key), null, part, { area: "fonts" });
    const drawn = tx("The usual letters, thickened or slanted", "Обычные буквы, утолщённые или наклонённые");
    const empty = key ? { whenEmpty: drawn } : optional ? { whenEmpty: tx("No file chosen", "Файл не выбран") } : { whenEmpty: tx("The built-in font", "Встроенный шрифт") };
    const label = (en: string, ru: string) => (key ? tx(name.en + en, name.ru + ru) : tx(en[0].toUpperCase() + en.slice(1), ru[0].toUpperCase() + ru.slice(1)));
    add("path", label("font file", "файл шрифта"), tx(`The font file for ${kind.en}${of.en}, TTF or OTF`, `Файл шрифта для ${kind.ru}${of.ru}, TTF или OTF`), { control: "font", search: W.font }, empty);
    add("license", label("font licence", "лицензия шрифта"), tx("The licence text that came with the font. It travels with your game", "Текст лицензии, который шёл вместе со шрифтом. Он уйдёт вместе с игрой"), { control: "asset", search: words("licence license rights", "лицензия права") }, empty);
  }
}
fontFiles("fonts.dialogue", FONT_ROLES.dialogue, tx("lines and answers", "реплик и ответов"), false);
fontFiles("fonts.name", FONT_ROLES.name, tx("speaker names", "имён говорящих"), false);
fontFiles("fonts.ui", FONT_ROLES.ui, tx("menus and buttons", "меню и кнопок"), false);
const fontChoice = scope("fonts.player_choices[]", null, tx("Fonts the player can choose", "Шрифты на выбор игрока"), { area: "fonts" });
fontChoice("id", tx("Inner name", "Внутреннее имя"), tx("Used inside the project and in saved settings. Players never see it", "Нужно проекту и сохранённым настройкам. Игроки его не видят"), { control: "words", search: W.id });
fontChoice("label", tx("Name in the settings", "Название в настройках"), tx("What the player reads when choosing a font", "Что игрок читает, когда выбирает шрифт"), typed(80));
fontChoice("roles", tx("Used for", "Для чего"), tx("Which texts change when the player picks this font", "Какие тексты меняются, когда игрок выбирает этот шрифт"), { control: "order", options: FONT_ROLES, search: W.font });
fontFiles("fonts.player_choices[]", tx("Fonts the player can choose", "Шрифты на выбор игрока"), tx("this choice", "этого варианта"), true);

// ---------------------------------------------------------------------------
// Dialogue
// ---------------------------------------------------------------------------

const BOX = "game.dialogue.box";
const dialogue = scope("dialogue", BOX, tx("Look", "Вид"));
dialogue("mode", tx("Dialogue style", "Вид диалога"), tx("Words in a box, or across the whole width over a soft shadow", "Слова в окне или во всю ширину поверх мягкой тени"), pick({ box: tx("Box", "Окно"), adv: tx("Full width", "На всю ширину") }));
const boxLook = scope("dialogue.box", BOX, tx("Look", "Вид"));
boxLook("color", tx("Colour", "Цвет"), tx("The fill behind the words", "Заливка под словами"), color, { find: ["background", "фон"] });
boxLook("opacity", tx("See-through", "Прозрачность"), tx("0 hides the picture behind the box, 100 shows it fully", "0: картинку за окном не видно, 100: видно полностью"), seeThrough);
boxLook("image", tx("Picture frame", "Рамка-картинка"), tx("Your own drawing instead of a plain box", "Ваш рисунок вместо простого окна"), picture, { whenEmpty: tx("Plain box", "Простое окно") });
pictureEdges(boxLook, "slice");
border(boxLook, "border", tx("the box", "окна"));
inside(boxLook, "padding", tx("the words", "слов"), 500);
const boxPlace = scope("dialogue.box.layout", BOX, tx("Place", "Место"));
boxPlace("anchor", tx("Screen part", "Часть экрана"), tx("Which part of the screen holds the box", "В какой части экрана стоит окно"), pick({ bottom: tx("Bottom", "Внизу"), center: tx("Middle", "В центре") }, W.place));
boxPlace("width", tx("Width", "Ширина"), tx("How far the box reaches across the screen. You can also drag its sides on the stage", "Сколько места окно занимает по ширине. Его края можно тянуть и на сцене"), px(64, 3840), { whenEmpty: tx("From edge to edge", "От края до края") });
boxPlace("height", tx("Height", "Высота"), tx("Taller boxes fit more lines", "В высокое окно входит больше строк"), px(60, 2160));
boxPlace("bottom", tx("Space below", "Отступ снизу"), tx("Gap between the box and the bottom of the screen", "Расстояние от окна до нижнего края экрана"), px(0, 1000, W.space));
boxPlace("margin_left", tx("Space on the left", "Отступ слева"), tx("Gap between the box and the left edge of the screen", "Расстояние от окна до левого края экрана"), px(0, 1000, W.space));
boxPlace("margin_right", tx("Space on the right", "Отступ справа"), tx("Gap between the box and the right edge of the screen", "Расстояние от окна до правого края экрана"), px(0, 1000, W.space));
boxPlace("align", tx("Side", "Сторона"), tx("Where a narrow box stands between the left and right gaps", "Где стоит узкое окно между левым и правым отступом"), pick(ALIGN, W.align));
sticks(scope("dialogue.box", BOX, tx("Free place", "Своё место")), "positioning", tx("the dialogue box", "окно диалога"));

letters(scope("dialogue", "game.dialogue.text"), "text", tx("the dialogue", "диалога"), { lines: true });

const NAME = "game.dialogue.name";
const speaker = scope("dialogue.name", NAME, tx("Name", "Имя"));
letters(speaker, "text", tx("the speaker's name", "имени говорящего"), { lines: true });
const nameShift = scope("dialogue.name.offset", NAME, tx("Place", "Место"));
nameShift("x", tx("From the left of the box", "От левого края окна"), tx("How far the name stands from the left edge of the dialogue box", "Насколько имя отступает от левого края окна диалога"), { ...free(PX, W.place), control: "place" }, { join: "dialogue.name.offset" });
nameShift("y", tx("From the top of the box", "От верхнего края окна"), tx("How far the name stands from the top of the box. Less than 0 lifts it above", "Насколько имя отступает от верха окна. Меньше 0 поднимает его над окном"), { ...free(PX, W.place), control: "place" }, { join: "dialogue.name.offset" });
const plate = scope("dialogue.name.plate", NAME, tx("Background of the name", "Фон под именем"));
plate("color", tx("Colour", "Цвет"), tx("The fill behind the name", "Заливка под именем"), color, { whenEmpty: NO_FILL });
plate("opacity", tx("See-through", "Прозрачность"), tx("How much shows through the background of the name", "Насколько просвечивает фон под именем"), seeThrough);
plate("image", tx("Picture frame", "Рамка-картинка"), tx("Your own drawing behind the name", "Ваш рисунок под именем"), picture, { whenEmpty: NONE });
pictureEdges(plate, "slice");
border(plate, "border", tx("the name", "имени"));
plate("padding.x", tx("Space at the sides", "Отступы по бокам"), tx("Gap between the name and the left and right edges of its background", "Расстояние от имени до боковых краёв фона"), { control: "inset", unit: PX, search: W.space }, { join: "dialogue.name.plate.padding" });
plate("padding.y", tx("Space above and below", "Отступы сверху и снизу"), tx("Gap between the name and the top and bottom edges of its background", "Расстояние от имени до верхнего и нижнего края фона"), { control: "inset", unit: PX, search: W.space }, { join: "dialogue.name.plate.padding" });

const nextArrow = scope("dialogue.continue_indicator", "game.dialogue.continue");
nextArrow("image", tx("Picture", "Картинка"), tx("Your own drawing instead of the small arrow after a line", "Ваш рисунок вместо стрелки после реплики"), picture, { whenEmpty: tx("Small arrow", "Маленькая стрелка") });
nextArrow("color", tx("Colour", "Цвет"), tx("The small arrow that says “click to go on”", "Маленькая стрелка «дальше»"), color);
nextArrow("size", tx("Size", "Размер"), tx("How big the arrow or your picture is", "Размер стрелки или вашей картинки"), px(6, 64));
sticks(nextArrow, "positioning", tx("the arrow", "стрелка"));

const typing = scope("dialogue.typewriter_sound", null, tx("Typing sound", "Звук печати"), { area: "words" });
typing("path", tx("Sound", "Звук"), tx("A short sound while the letters appear", "Короткий звук, пока появляются буквы"), sound, { whenEmpty: NO_SOUND, find: ["typewriter typing", "печать машинка"] });
typing("volume", tx("Volume", "Громкость"), tx("How loud the typing is next to other sounds", "Насколько громко звучит печать рядом с другими звуками"), percent(0, 1, W.sound), { whenEmpty: NO_SOUND });
typing("every_chars", tx("Once every … letters", "Раз в сколько букв"), tx("1 plays it for every letter, 3 for every third", "1 звучит на каждой букве, 3 на каждой третьей"), count(1, 50), { whenEmpty: NO_SOUND });
typing("min_interval_ms", tx("Shortest pause", "Самая короткая пауза"), tx("Keeps fast text from turning into a buzz", "Не даёт быстрому тексту превратиться в треск"), seconds(1000), { whenEmpty: NO_SOUND });

const ADV_TEXT = "game.dialogue.adv.text";
const wide = scope("dialogue.adv", ADV_TEXT, tx("Words", "Слова"));
letters(wide, "text_style", tx("lines in full-width dialogue", "реплик во всю ширину"), { lines: true });
letters(wide, "name_style", tx("names in full-width dialogue", "имён в диалоге на всю ширину"), { lines: true, part: tx("Name", "Имя") });
wide("show_name", tx("Show the name", "Показывать имя"), tx("The name of the speaker stands above the line", "Имя говорящего стоит над репликой"), toggle);
wide("text_width", tx("Width of the words", "Ширина текста"), tx("How much of the screen width a line can take", "Какую часть ширины экрана занимает строка"), percent(0.1, 1));
wide("quote_open", tx("Opening quote", "Открывающая кавычка"), tx("Stands before every spoken line. Leave it empty for none", "Стоит перед каждой репликой. Оставьте пустым, если не нужна"), typed(8));
wide("quote_close", tx("Closing quote", "Закрывающая кавычка"), tx("Stands after every spoken line. Leave it empty for none", "Стоит после каждой реплики. Оставьте пустым, если не нужна"), typed(8));
const ADV_SHADE = "game.dialogue.adv.gradient";
place(scope("dialogue.adv", ADV_SHADE, tx("Place", "Место")), "position", tx("the text", "текст"));
const shade = scope("dialogue.adv.gradient", ADV_SHADE, tx("Shadow", "Тень"));
shade("color", tx("Colour", "Цвет"), tx("The soft shadow behind full-width dialogue", "Мягкая тень под диалогом на всю ширину"), color);
shade("height", tx("Height", "Высота"), tx("How far up the shadow reaches. The words must fit inside it", "Насколько высоко поднимается тень. Слова должны в неё помещаться"), px(0, 2160));
shade("top_opacity", tx("See-through at the top", "Прозрачность сверху"), tx("100 lets the shadow melt into the picture", "При 100 тень плавно сливается с картинкой"), seeThrough);
shade("bottom_opacity", tx("See-through at the bottom", "Прозрачность снизу"), tx("Lower values make the words easier to read", "Чем меньше, тем легче читать слова"), seeThrough);
const wideArrow = scope("dialogue.adv.continue_indicator", "game.dialogue.adv.continue");
wideArrow("glyph", tx("Sign", "Знак"), tx("The sign that says “click to go on”", "Знак «дальше» в конце реплики"), typed(8));
wideArrow("image", tx("Picture", "Картинка"), tx("Your own drawing instead of the sign", "Ваш рисунок вместо знака"), picture, { whenEmpty: tx("The sign", "Знак") });
wideArrow("font", tx("Font", "Шрифт"), tx("The font the sign is drawn with", "Шрифт, которым нарисован знак"), { control: "font", options: FONT_ROLES, search: W.font }, { whenEmpty: FONT_ROLES.dialogue });
wideArrow("color", tx("Colour", "Цвет"), tx("The colour of the sign", "Цвет знака"), color);
wideArrow("size", tx("Size", "Размер"), tx("How big the sign or your picture is", "Размер знака или вашей картинки"), px(6, 96));
wideArrow("anchor", tx("Held by", "За что держится"), tx("Which point of the sign stands at the chosen place", "Какая точка знака стоит на выбранном месте"), { control: "anchor", options: PLACES, search: W.place });
place(wideArrow, "position", tx("the sign", "знак"));
wideArrow("pulse", tx("Gentle blinking", "Мягкое мигание"), tx("The sign slowly fades in and out. Off for players who reduce motion", "Знак плавно гаснет и появляется. Не работает, если игрок уменьшил движение"), toggle, { find: ["pulse animation", "пульсация анимация"] });

// ---------------------------------------------------------------------------
// Title screen
// ---------------------------------------------------------------------------

const back = scope("title", "title.background");
back("background", tx("Picture", "Картинка"), tx("The picture behind the title screen. It fills the whole window", "Картинка титульного экрана. Она занимает всё окно"), picture, { whenEmpty: tx("Plain colour", "Простой цвет"), find: ["background", "фон"] });
back("background_color", tx("Colour", "Цвет"), tx("Seen when there is no picture, and while the browser game loads", "Виден, если нет картинки, и пока игра загружается в браузере"), color, { find: ["background", "фон"] });
scope("title", "title.music")("music", tx("Music", "Музыка"), tx("Plays on the title screen", "Играет на титульном экране"), { control: "asset", search: words("music track song", "музыка трек мелодия") }, { whenEmpty: NO_SOUND });
const logo = scope("title", "title.logo");
logo("logo", tx("Logo", "Логотип"), tx("Your picture instead of the written title", "Ваша картинка вместо написанного названия"), picture, { whenEmpty: tx("The title in letters", "Название буквами") });
sticks(logo, "logo_positioning", tx("the logo", "логотип"));
const mirror = scope("title.logo_reflection", "title.logo", tx("Reflection", "Отражение"));
mirror("enabled", tx("Reflection", "Отражение"), tx("Mirrors the logo below itself, as on water", "Отражает логотип под ним, как в воде"), toggle, { find: ["mirror", "зеркало"] });
mirror("gap", tx("Space to the logo", "Отступ от логотипа"), tx("Gap between the logo and its reflection", "Расстояние между логотипом и отражением"), px(0, 100, W.space));
mirror("height", tx("Height", "Высота"), tx("How much of the reflection is seen", "Какая часть отражения видна"), px(0, 1000));
mirror("opacity", tx("See-through", "Прозрачность"), tx("Higher values make the reflection fainter", "Чем больше, тем слабее отражение"), seeThrough);
const heading = scope("title", "title.title");
letters(heading, "title_text", tx("the title of the game", "названия игры"));
sticks(heading, "title_positioning", tx("the title", "название"));
const under = scope("title", "title.subtitle");
letters(under, "subtitle_text", tx("the line under the title", "строки под названием"));
sticks(under, "subtitle_positioning", tx("the line under the title", "строка под названием"));
const titleButtons = scope("title", "title.buttons", tx("Layout", "Расположение"));
titleButtons("button_layout", ARRANGED_AS, tx("Buttons under each other or side by side", "Кнопки друг под другом или рядом"), pick(FLOW), ARRANGED_FIND);
place(titleButtons, "button_position", tx("the group of buttons", "группа кнопок"));
titleButtons("button_width", tx("Button width", "Ширина кнопок"), tx("All buttons have the same width. Small windows make them narrower", "У всех кнопок одна ширина. В маленьком окне они становятся уже"), px(80, 2000));
titleButtons("button_gap", tx("Space between buttons", "Между кнопками"), tx("Gap between neighbouring buttons", "Расстояние между соседними кнопками"), px(0, 100, W.space));
button("title.button", "title.buttons", tx("the title buttons", "кнопок титула"), { sounds: "both" });
const TITLE_ACTIONS = {
  new_game: tx("New game", "Новая игра"),
  continue: tx("Continue", "Продолжить"),
  load: tx("Load", "Загрузить"),
  settings: tx("Settings", "Настройки"),
  extras: tx("Extras", "Дополнительно"),
  help: tx("Help", "Справка"),
  credits: tx("Credits", "Титры"),
  quit: tx("Quit", "Выход"),
};
const oneTitle = scope("title.buttons[]", "title.buttons", tx("One button", "Одна кнопка"));
oneTitle("action", tx("What it does", "Что делает"), tx("What happens when the player presses it", "Что происходит при нажатии"), pick(TITLE_ACTIONS));
oneTitle("label", tx("Word on the button", "Слово на кнопке"), tx("Your own word for this button", "Своё слово для этой кнопки"), typed(200), { whenEmpty: tx("The usual word", "Обычное слово") });
oneTitle("show", tx("Show this button", "Показывать кнопку"), tx("Hides the button without losing its word", "Прячет кнопку, но её слово сохраняется"), toggle);
const version = scope("title.version_label", "title.version_label");
version("show", tx("Show the version", "Показывать версию"), tx("A small version number in a corner of the title screen", "Маленький номер версии в углу титульного экрана"), toggle);
place(version, "position", tx("the version number", "номер версии"));
version("align", tx("Side", "Сторона"), tx("Which side of the number stands at the chosen place", "Какой стороной номер стоит у выбранного места"), pick(ALIGN, W.align));
letters(version, "style", tx("the version number", "номера версии"));
const titleDivider = scope("title.divider", "title.divider", tx("Divider line", "Разделительная линия"));
const LINE_WORDS: [string, string] = ["line divider rule title", "линия разделитель полоса титул"];
titleDivider("enabled", tx("Show", "Показывать"), tx("A thin line across the title screen. Until you choose, it shows only while the logo has no reflection", "Тонкая линия поперёк титульного экрана. Пока вы не выбрали, она видна, только если у логотипа нет отражения"), toggle, { whenAbsent: { notOf: "title.logo_reflection.enabled" }, whenEmpty: tx("As before: shown while the logo has no reflection", "Как раньше: видна, пока у логотипа нет отражения"), find: LINE_WORDS });
titleDivider("color", tx("Colour", "Цвет"), tx("The colour of the line", "Цвет линии"), color, { find: LINE_WORDS });
titleDivider("thickness_px", tx("Thickness", "Толщина"), tx("How thick the line is", "Толщина линии"), px(1, 40, W.border), { find: LINE_WORDS });
titleDivider("y_pct", tx("From the top", "От верха"), tx("How far down the screen the line runs, in per cent of its height", "Насколько ниже верха экрана проходит линия, в процентах высоты"), { control: "slider", unit: PERCENT, min: 0, max: 100, search: W.place }, { find: LINE_WORDS });

function decoration(root: string, owner: string) {
  const add = scope(`${root}[]`, owner);
  add("image", tx("Picture", "Картинка"), tx("A drawing placed on the screen as decoration", "Рисунок, который украшает экран"), picture, { whenEmpty: tx("A plain coloured box", "Простой цветной прямоугольник") });
  add("color", tx("Colour", "Цвет"), tx("The fill of the decoration when it has no picture", "Заливка украшения, если картинки нет"), color, { whenEmpty: NO_FILL });
  add("anchor", tx("Sticks to", "Где стоит"), tx("The corner, edge or centre of the screen that holds it", "Угол, край или центр экрана, у которого оно стоит"), { control: "anchor", options: PLACES, search: W.place });
  place(add, "position", tx("the decoration", "украшение"));
  add("width", tx("Width", "Ширина"), tx("How wide the decoration is", "Ширина украшения"), px(0, 4000));
  add("height", tx("Height", "Высота"), tx("How tall the decoration is", "Высота украшения"), px(0, 4000));
  add("opacity", tx("See-through", "Прозрачность"), tx("Higher values make the decoration fainter", "Чем больше, тем слабее видно украшение"), seeThrough);
  add("layer", tx("Behind or in front", "Позади или впереди"), tx("Whether buttons and words cover it or it covers them", "Кнопки и слова поверх украшения или оно поверх них"), pick(LAYER), { find: ["layer order", "слой порядок"] });
  const at = ALL.length;
  pictureEdges(add, "slice");
  for (const entry of ALL.slice(at)) entry.whenEmpty = tx("The whole picture stretches", "Картинка тянется целиком");
}
decoration("title.decorations", "title.decoration.*");

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------

const menuBack = scope("menus", "menus.background");
menuBack("background_color", tx("Colour", "Цвет"), tx("The shade behind Pause, Save, Load, Settings and History", "Заливка под паузой, сохранением, загрузкой, настройками и историей"), color, { find: ["background", "фон"] });
menuBack("background_opacity", tx("See-through", "Прозрачность"), tx("How much of the game is seen behind a menu", "Насколько за меню видно игру"), seeThrough);
const menuPictures = scope("menus.background_images", "menus.background", tx("Pictures", "Картинки"));
for (const [key, en, ru, hintEn, hintRu] of [
  ["pause", "Pause", "Пауза", "the pause menu", "меню паузы"],
  ["save", "Save", "Сохранение", "the Save screen", "экрана сохранения"],
  ["load", "Load", "Загрузка", "the Load screen", "экрана загрузки"],
  ["settings", "Settings", "Настройки", "the Settings screen", "экрана настроек"],
  ["backlog", "History", "История", "the list of past lines", "списка прошлых реплик"],
]) {
  menuPictures(key, tx(en, ru), tx(`The picture behind ${hintEn}`, `Картинка на фоне ${hintRu}`), picture, { whenEmpty: tx("Only the colour", "Только цвет"), find: ["background", "фон"] });
}
letters(scope("menus", "menus.heading"), "heading", tx("the headings of menus", "заголовков меню"));
scope("menus", "menus.heading", tx("Line", "Линия"))("line_color", tx("Line colour", "Цвет линии"), tx("The thin line under the heading of a menu and beside the tabs of Extras", "Тонкая линия под заголовком меню и рядом с вкладками «Дополнительно»"), color);
letters(scope("menus", "menus.hint"), "hint", tx("the help line at the bottom of menus", "строки-подсказки внизу меню"));
button("menus.button", "menus.buttons", tx("the menu buttons", "кнопок меню"), { sounds: "both" });
scope("menus", "menus.buttons", tx("Sounds", "Звуки"))("control_sounds", CONTROL_SOUNDS_NAME,
  tx("Tabs, close button, side tab, page arrows, jukebox buttons and drawer handle play their own sounds. Choosing one turns this on",
    "Вкладки, кнопка закрытия, боковая вкладка, стрелки страниц, кнопки проигрывателя и ручка панели звучат по-своему. Включится сам, если выбрать их звук"),
  toggle, { find: ["sound sounds click hover tabs small buttons controls", "звук звуки щелчок наведение вкладки малые кнопки"] });
slider("menus.slider", "menus.slider", undefined, { hoverArt: true, settingsArt: true });
const check = scope("menus.checkbox", "menus.checkbox");
check("on_color", tx("Colour when on", "Цвет, когда включено"), tx("A switch that is turned on", "Включённый переключатель"), color);
check("off_color", tx("Colour when off", "Цвет, когда выключено"), tx("A switch that is turned off", "Выключенный переключатель"), color);
check("knob_color", tx("Knob colour", "Цвет бегунка"), tx("The round part that moves", "Круглая часть, которая двигается"), color);
check("width", tx("Width", "Ширина"), tx("How wide a switch is", "Ширина переключателя"), px(20, 200));
check("height", tx("Height", "Высота"), tx("How tall a switch is", "Высота переключателя"), px(12, 100));
const drawn = { whenEmpty: tx("Drawn with the colours", "Рисуется цветами") };
check("on_image", tx("Picture when on", "Картинка, когда включено"), tx("Your own drawing of a switch that is on", "Ваш рисунок включённого переключателя"), picture, drawn);
check("off_image", tx("Picture when off", "Картинка, когда выключено"), tx("Your own drawing of a switch that is off", "Ваш рисунок выключенного переключателя"), picture, drawn);
check("knob_on_image", tx("Knob picture when on", "Картинка бегунка, когда включено"), tx("Your own drawing of the moving knob when the switch is on", "Ваш рисунок бегунка включённого переключателя"), picture, drawn);
check("knob_off_image", tx("Knob picture when off", "Картинка бегунка, когда выключено"), tx("Your own drawing of the moving knob when the switch is off", "Ваш рисунок бегунка выключенного переключателя"), picture, drawn);
check("knob_hover_image", tx("Knob picture, pointed at", "Картинка бегунка при наведении"), tx("The knob while the pointer is on the switch", "Бегунок, пока указатель на переключателе"), picture, drawn);

decoration("menus.chrome.decorations", "menus.chrome.decoration.*");
const frozen = scope("menus.chrome.backdrop", "menus.chrome.backdrop");
frozen("game_frame_blur", tx("Blur the game", "Размыть игру"), tx("Blurs the scene behind a menu opened during play. 24 is already the strongest", "Размывает сцену за меню, открытым во время игры. Сильнее 24 уже не станет"), px(0, 32, words("blur soft backdrop", "размытие фон")));
frozen("game_frame_dim", tx("Darken the game", "Затемнить игру"), tx("Darkens the scene behind a menu opened during play", "Затемняет сцену за меню, открытым во время игры"), percent(0, 1, words("dim dark backdrop", "затемнение темнее фон")));
const mark = scope("menus.chrome.watermark", "menus.chrome.watermark");
const noMark = { whenEmpty: tx("No watermark", "Без водяного знака") };
mark("image", tx("Picture", "Картинка"), tx("A faint picture on every menu, such as your studio's logo", "Бледная картинка на всех меню, например логотип студии"), picture, noMark);
place(mark, "position", tx("the watermark", "водяной знак"), noMark);
mark("width", tx("Width", "Ширина"), tx("How wide the watermark is. Its height follows", "Ширина водяного знака. Высота подстроится сама"), px(0, 4000), noMark);
mark("opacity", tx("See-through", "Прозрачность"), tx("Higher values make the watermark fainter", "Чем больше, тем бледнее водяной знак"), seeThrough, noMark);
const side = scope("menus.chrome.side_tab", "menus.chrome.side_tab", tx("Place", "Место"));
side("label_key", tx("Word on the tab", "Слово на язычке"), tx("Written downwards. The first 5 letters are shown", "Пишется сверху вниз. Видны первые 5 букв"), typed(80));
side("side", tx("Side", "Сторона"), tx("The edge of the screen that holds the tab", "У какого края экрана стоит язычок"), pick(SIDE, W.align));
side("width", tx("Width", "Ширина"), tx("How far the tab reaches into the screen", "Насколько язычок выступает на экран"), px(8, 200));
button("menus.chrome.side_tab.style", "menus.chrome.side_tab", tx("the side tab", "бокового язычка"), { states: ["normal"], control: "both" });
const close = scope("menus.chrome.close_button", "menus.chrome.close_button", tx("Place", "Место"));
close("icon", tx("Picture", "Картинка"), tx("Your own drawing instead of the word, such as a cross", "Ваш рисунок вместо слова, например крестик"), picture, { whenEmpty: tx("The word", "Слово"), find: ["icon cross", "значок крестик"] });
close("label_key", tx("Word on the button", "Слово на кнопке"), tx("What the close button says when it has no picture", "Что написано на кнопке закрытия, если нет картинки"), typed(80));
place(close, "position", tx("the close button", "кнопка закрытия"));
button("menus.chrome.close_button.style", "menus.chrome.close_button", tx("the close button", "кнопки закрытия"), { control: "both", clickFallback: true });

// ---------------------------------------------------------------------------
// Settings screen (options)
// ---------------------------------------------------------------------------

tabs("options.tabs", "options.tabs", { items: true });
const group = scope("options.groups[]", "options.group.*");
group("id", tx("Inner name", "Внутреннее имя"), tx("Used inside the project. Players never see it", "Нужно только проекту. Игроки его не видят"), { control: "words", search: W.id });
group("tab", tx("On the tab", "На вкладке"), tx("Which tab shows this group", "На какой вкладке видна эта группа"), { control: "list", search: W.mode });
group("title_key", tx("Title of the group", "Заголовок группы"), tx("What the player reads above these settings", "Что игрок читает над этими настройками"), typed(80));
group("column", tx("Column", "Столбец"), tx("0 is the left column, 1 is the right one", "0 это левый столбец, 1 это правый"), count());
group("items", tx("Settings in the group", "Настройки в группе"), tx("What the player finds here, in this order. Font shows only with fonts to choose from, Voice volume only with a typing sound", "Что игрок найдёт здесь и в каком порядке. Шрифт виден, только если есть из чего выбирать, громкость голоса — если есть звук печати"), {
  control: "order",
  options: {
    "display.fullscreen": tx("Fullscreen", "Полный экран"),
    "skip.unread": tx("Skip unread lines", "Пропускать непрочитанное"),
    "skip.after_choices": tx("Keep skipping after a choice", "Пропускать и после выбора"),
    "accessibility.reduce_motion": tx("Reduce motion", "Уменьшить движение"),
    "accessibility.text_scale": tx("Text size", "Размер текста"),
    "text.typeface": tx("Font", "Шрифт"),
    "text.speed": tx("Text speed", "Скорость текста"),
    "text.auto_advance": tx("Go on by itself", "Листать автоматически"),
    "text.auto_delay": tx("Pause before going on", "Пауза перед следующей репликой"),
    "volume.master": tx("Volume of everything", "Общая громкость"),
    "volume.music": tx("Music volume", "Громкость музыки"),
    "volume.sound": tx("Sound volume", "Громкость звуков"),
    "volume.voice": tx("Voice volume", "Громкость голоса"),
    "volume.mute_all": tx("Turn all sound off", "Выключить весь звук"),
  },
  search: W.mode,
});

// ---------------------------------------------------------------------------
// Quick bar
// ---------------------------------------------------------------------------

const QUICK = "game.quick.inline";
const quick = scope("quick_bar", QUICK, tx("Place", "Место"));
quick("enabled", tx("Show the quick bar", "Показывать панель"), tx("The small buttons under the dialogue: History, Skip, Save", "Маленькие кнопки под диалогом: история, пропуск, сохранение"), toggle);
quick("mode", tx("Shown as", "Вид"), tx("A row of buttons, a menu that slides in from the side, or nothing at all", "Ряд кнопок, меню, которое выезжает сбоку, или совсем ничего"), pick({ inline: tx("Row", "Ряд кнопок"), drawer: tx("Side menu", "Боковое меню"), hidden: tx("Not shown", "Не показывать") }));
quick("position", tx("Stands at", "Где стоит"), tx("Inside the dialogue box, or at the bottom of the screen", "Внутри окна диалога или внизу экрана"), pick({ box_bottom: tx("In the dialogue box", "В окне диалога"), screen_bottom: tx("Bottom of the screen", "Внизу экрана") }, W.place));
quick("align", tx("Side", "Сторона"), tx("Where the row of buttons stands", "С какой стороны стоит ряд кнопок"), pick(ALIGN, W.align));
quick("margin", tx("Space to the edge", "Отступ от края"), tx("Gap between the buttons and the edge they stand at", "Расстояние от кнопок до края, у которого они стоят"), px(0, 100, W.space));
quick("gap", tx("Space between buttons", "Между кнопками"), tx("Gap between neighbouring buttons", "Расстояние между соседними кнопками"), px(0, 40, W.space));
quick("word_margin", tx("Word margins", "Поля у слов"), tx("Closer to the edge than this, a long word gets a wider button. At 0, only a word that doesn't fit does", "Если слово ближе к краю кнопки, она станет шире. При 0 — только если слово не помещается"), px(0, 40, W.space));
sticks(scope("quick_bar", QUICK, tx("Free place", "Своё место")), "positioning", tx("the quick bar", "быстрая панель"));
button("quick_bar.button", QUICK, tx("the quick buttons", "кнопок быстрой панели"), { sounds: "both" });
const oneQuick = scope("quick_bar.buttons[]", QUICK, tx("One button", "Одна кнопка"));
oneQuick("action", tx("What it does", "Что делает"), tx("What happens when the player presses it", "Что происходит при нажатии"), pick({
  back: tx("One line back", "На реплику назад"),
  backlog: tx("History", "История"),
  skip: tx("Skip", "Пропуск"),
  auto: tx("Auto", "Авто"),
  save: tx("Save", "Сохранить"),
  load: tx("Load", "Загрузить"),
  quicksave: tx("Quick save", "Быстро сохранить"),
  quickload: tx("Quick load", "Быстро загрузить"),
  settings: tx("Settings", "Настройки"),
  show_hotspots: tx("Show hotspots", "Показать зоны"),
  hint: tx("Hint", "Подсказка"),
}));
oneQuick("label", tx("Word on the button", "Слово на кнопке"), tx("Your own short word for this button", "Своё короткое слово для этой кнопки"), typed(24), { whenEmpty: tx("The usual word", "Обычное слово") });
oneQuick("show", tx("Show this button", "Показывать кнопку"), tx("Hides the button without losing its word", "Прячет кнопку, но её слово сохраняется"), toggle);

const DRAWER = "game.quick.drawer";
const drawer = scope("quick_bar.drawer", DRAWER, tx("Place", "Место"));
drawer("side", tx("Side", "Сторона"), tx("The edge the menu slides in from", "С какого края выезжает меню"), pick(SIDE, W.align));
drawer("width", tx("Width", "Ширина"), tx("How wide the open menu is", "Ширина открытого меню"), px(80, 1200));
drawer("max_height", tx("Height", "Высота"), tx("How much of the screen height the menu takes", "Какую часть высоты экрана занимает меню"), percent(0.1, 1));
drawer("margin", tx("Space to the edge", "Отступ от края"), tx("Gap between the open menu and the edge of the screen", "Расстояние от открытого меню до края экрана"), px(0, 200, W.space));
drawer("open_ms", tx("Opening time", "Время открытия"), tx("How long the menu takes to slide in. 0 opens it at once", "Сколько времени меню выезжает. 0 открывает сразу"), seconds(2000));
drawer("item.variant", tx("Buttons drawn as", "Вид кнопок"), tx("Whether the buttons in the menu look like boxes, words or pictures", "Кнопки в меню: прямоугольники, только слова или картинки"), pick(BUTTON_LOOK));
drawer("item.gap", tx("Space between buttons", "Между кнопками"), tx("Gap between the buttons in the menu", "Расстояние между кнопками в меню"), px(0, 80, W.space));
drawer("item.align", tx("Words stand", "Слова стоят"), tx("Which side of the button the words stand at", "У какой стороны кнопки стоят слова"), pick(ALIGN, W.align));
const drawerFrame = scope("quick_bar.drawer.frame", DRAWER, tx("Look", "Вид"));
drawerFrame("background", tx("Colour", "Цвет"), tx("The fill of the side menu", "Заливка бокового меню"), color, { find: ["background", "фон"] });
drawerFrame("opacity", tx("See-through", "Прозрачность"), tx("How much of the scene shows through the menu", "Насколько сквозь меню видно сцену"), seeThrough);
drawerFrame("image", tx("Picture frame", "Рамка-картинка"), tx("Your own drawing instead of a plain box", "Ваш рисунок вместо простого прямоугольника"), picture, { whenEmpty: tx("Plain box", "Простой прямоугольник") });
pictureEdges(drawerFrame, "slice");
border(drawerFrame, "border", tx("the side menu", "бокового меню"));
drawerFrame("padding", tx("Space inside", "Поля внутри"), tx("Gap between the edge of the menu and its buttons", "Расстояние от края меню до кнопок"), px(0, 200, W.space));
const HANDLE = "game.quick.drawer.handle";
const handle = scope("quick_bar.drawer.handle", HANDLE, tx("Place", "Место"));
handle("label_key", tx("Word on the handle", "Слово на язычке"), tx("What is written on the tab that opens the side menu", "Что написано на язычке, который открывает боковое меню"), typed(80));
handle("width", tx("Width", "Ширина"), tx("A wider handle is easier to press", "На широкий язычок легче попасть"), px(8, 200));
handle("height", tx("Height", "Высота"), tx("How tall the handle is", "Высота язычка"), px(8, 600));
handle("offset_y", tx("Place down the edge", "Место вдоль края"), tx("0 is the top of the screen, 100 is the bottom", "0 это верх экрана, 100 это низ"), percent(0, 1, W.place));
button("quick_bar.drawer.handle.style", HANDLE, tx("the handle", "язычка"), { sounds: "hover", control: "click" });

// ---------------------------------------------------------------------------
// Choices and messages
// ---------------------------------------------------------------------------

const choices = scope("choices", "game.choices", tx("Layout", "Расположение"));
choices("layout", ARRANGED_AS, tx("Answers under each other or side by side", "Ответы друг под другом или рядом"), pick(FLOW), ARRANGED_FIND);
place(choices, "position", tx("the group of answers", "группа ответов"));
choices("width", tx("Width", "Ширина"), tx("How much of the screen width an answer takes", "Какую часть ширины экрана занимает ответ"), percent(0.1, 1));
choices("max_width", tx("Widest size", "Предел ширины"), tx("On wide screens an answer stops growing here", "На широком экране ответ не станет шире"), px(120, 1400));
choices("height", tx("Height", "Высота"), tx("How tall one answer is", "Высота одного ответа"), px(24, 200));
choices("gap", tx("Space between answers", "Между ответами"), tx("Gap between neighbouring answers", "Расстояние между соседними ответами"), px(0, 60, W.space));
choices("keep_last_line", tx("Show the line while choosing", "Показывать реплику во время выбора"), tx("The dialogue box with the last line stays, and the answers stand beside it. When they don't fit there, the box goes", "Окно с последней репликой остаётся, а ответы стоят рядом с ним. Если они там не помещаются, окно скрывается"), toggle, { find: ["question dialogue box", "вопрос окно диалога"] });
button("choices.button", "game.choices", tx("the answers", "ответов"), { sounds: "both" });

const toast = scope("toasts", "game.toast", tx("Look", "Вид"));
toast("background", tx("Colour", "Цвет"), tx("The fill of short messages such as “Quick saved”", "Заливка коротких сообщений, например «Быстро сохранено»"), color, { find: ["background", "фон"] });
toast("border_color", tx("Border colour", "Цвет рамки"), tx("The line around a message", "Линия вокруг сообщения"), { ...color, control: "border", search: W.border }, { join: "toasts.border" });
toast("border_width", tx("Border thickness", "Толщина рамки"), tx("How thick the line around a message is. 0 removes it", "Толщина линии вокруг сообщения. 0 убирает рамку"), { ...px(0, 100, W.border), control: "border" }, { join: "toasts.border" });
toast("radius", tx("Round corners", "Скругление углов"), tx("0 keeps the corners sharp", "При 0 углы острые"), px(0, 200, words("radius corner round", "радиус углы скругление")));
toast("padding", tx("Space at the sides", "Отступы по бокам"), tx("Gap between the words and the left and right edges", "Расстояние от слов до боковых краёв"), px(0, 200, W.space));
toast("gap", tx("Space after the picture", "Отступ после картинки"), tx("Gap between the achievement picture and the words", "Расстояние между картинкой достижения и словами"), px(0, 200, W.space));
toast("icon_size", tx("Picture size", "Размер картинки"), tx("The small picture of an achievement", "Маленькая картинка достижения"), px(0, 200), { find: ["icon", "значок"] });
toast("color", tx("Text colour", "Цвет текста"), tx("The colour of the words in a message", "Цвет слов в сообщении"), color);
toast("font", tx("Font", "Шрифт"), tx("The font of messages", "Шрифт сообщений"), { control: "font", options: FONT_ROLES, search: W.font });
toast("size", tx("Letter size", "Размер букв"), tx("How big the words in a message are", "Насколько крупные слова в сообщении"), px(8, 200, W.letters));
sticks(scope("toasts", "game.toast", tx("Place", "Место")), "positioning", tx("the message", "сообщение"));

// ---------------------------------------------------------------------------
// Saves
// ---------------------------------------------------------------------------

const SLOTS = "save.slots";
const saves = scope("save_slots", SLOTS, tx("Layout", "Расположение"));
saves("thumbnail", tx("Pictures of the scene", "Картинки сцены"), tx("Each save shows where the player stopped. Large pictures take more space in the browser", "Каждое сохранение показывает, где остановился игрок. Крупные картинки занимают больше места в браузере"), pick({ off: tx("None", "Нет"), small: tx("Small", "Маленькие"), large: tx("Large", "Крупные") }), { find: ["thumbnail screenshot preview", "миниатюра скриншот"] });
saves("layout", ARRANGED_AS, tx("One save per line, or cards in a grid", "Сохранения строками или карточками в сетке"), pick({ list: tx("List", "Список"), grid: tx("Cards", "Карточки") }), ARRANGED_FIND);
saves("empty_align", tx("Empty slot label", "Подпись пустого слота"), tx("Where “— empty —” sits in the slot list. Filled slots are always left-aligned.", "Где стоит «— пусто —» в списке слотов. Занятые слоты всегда выровнены слева."), pick({ center: tx("Centered", "По центру"), left: tx("Left", "Слева") }, W.align), { find: ["empty label", "пусто пустой подпись"] });
saves("back_button", tx("Back button", "Кнопка «Назад»"), tx("A button under the slots that leaves the Save or Load screen", "Кнопка под слотами, которая закрывает экран сохранения или загрузки"), toggle, { find: ["close return", "закрыть вернуться"] });
saves("columns", tx("Saves per page, across", "На странице по ширине"), tx("With the number of rows it sets how many saves one page holds. Only when there are pages", "Вместе с числом рядов задаёт, сколько сохранений на странице. Только если есть страницы"), count(1, 3));
saves("rows", tx("Saves per page, down", "На странице по высоте"), tx("With the number across it sets how many saves one page holds. Only when there are pages", "Вместе с числом по ширине задаёт, сколько сохранений на странице. Только если есть страницы"), count(1, 6));
grid("save_slots.grid", SLOTS, tx("saves", "сохранений"), false);
sticks(scope("save_slots", SLOTS, tx("Free place", "Своё место")), "grid_positioning", tx("the grid of saves", "сетка сохранений"));
card("save_slots.card", SLOTS, tx("a save", "сохранения"), { owner: "save.thumbnail", min: 40, what: tx("the picture of the scene", "картинки сцены"), frame: true });
const pages = scope("save_slots.pages", "save.pages", tx("Pages", "Страницы"));
pages("enabled", tx("Split into pages", "Разбить на страницы"), tx("Saves are turned like pages instead of one long list", "Сохранения листаются страницами, а не одним длинным списком"), toggle);
pages("manual_pages", tx("Number of pages", "Сколько страниц"), tx("At most 60 saves in all, or 16 with large pictures", "Всего не больше 60 сохранений, а с крупными картинками 16"), count(1, 10));
pages("include", tx("Kinds of saves", "Виды сохранений"), tx("Which saves get pages, and in what order", "Каким сохранениям нужны страницы и в каком порядке"), { control: "order", options: { auto: tx("Automatic", "Автоматические"), quick: tx("Quick", "Быстрые"), manual: tx("By the player", "Сделанные игроком") }, search: W.mode });
pages("show_page_labels", tx("Show page numbers", "Показывать номера страниц"), tx("Page numbers stand between the two arrows", "Номера страниц стоят между стрелками"), toggle);
button("save_slots.pages.page_arrows", "save.pages", tx("the page arrows", "стрелок страниц"), { control: "both" });

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

scope("transitions", null, tx("All fades", "Все затухания"), { area: "transitions" })("color", tx("Colour of fades", "Цвет затуханий"), tx("The colour scenes fade through, unless an effect has its own", "Через какой цвет сменяются сцены, если у эффекта нет своего"), color, { find: ["fade", "затухание"] });
const change = (key: string, part: Text, of: Of, o: TransitionOptions) => transition(`transitions.${key}`, null, "transitions", part, of, o);
change("scene", tx("Change of scene", "Смена сцены"), tx("one scene turns into the next", "одна сцена сменяет другую"), { effects: FULL_EFFECTS, full: true, wait: ALWAYS_WAITS });
change("background", tx("Change of background", "Смена фона"), tx("the background changes within a scene", "меняется фон внутри сцены"), { effects: FULL_EFFECTS, full: true, wait: ALWAYS_WAITS });
change("show", tx("Character enters", "Появление персонажа"), tx("characters and pictures appear", "появляются персонажи и картинки"), { effects: ELEMENT_EFFECTS });
change("hide", tx("Character leaves", "Уход персонажа"), tx("characters and pictures leave", "исчезают персонажи и картинки"), { effects: ELEMENT_EFFECTS });
change("move", tx("Character moves", "Движение персонажа"), tx("a character goes to a new place", "персонаж переходит на новое место"), { effects: only(EFFECTS, "none", "slide"), direction: false });
change("expression", tx("Change of expression", "Смена эмоции"), tx("a character's expression changes", "меняется эмоция персонажа"), { effects: only(EFFECTS, "none", "dissolve"), direction: false });

// ---------------------------------------------------------------------------
// Extras, help, splash
// ---------------------------------------------------------------------------

tabs("extras.tabs", "extras.tabs", { items: false });
const divider = scope("extras.divider", "extras.divider");
divider("image", tx("Picture", "Картинка"), tx("Your own drawing between the tabs and the content", "Ваш рисунок между вкладками и содержимым"), picture, { whenEmpty: tx("Thin line", "Тонкая линия") });
divider("width", tx("Width", "Ширина"), tx("How wide your picture is. The game draws it no wider than 120 px", "Ширина вашей картинки. Игра рисует её не шире 120 px"), px(0, 2000));
divider("opacity", tx("See-through", "Прозрачность"), tx("Higher values make the divider fainter", "Чем больше, тем бледнее разделитель"), seeThrough);
const JUKEBOX = "extras.jukebox";
button("extras.jukebox.transport_style", JUKEBOX, tx("the player buttons", "кнопок проигрывателя"), { prefix: tx("Buttons", "Кнопки"), control: "both", clickFallback: true });
slider("extras.jukebox.progress", JUKEBOX, tx("Track progress", "Ход трека"), { hoverArt: true });
letters(scope("extras.jukebox", JUKEBOX, tx("Track name", "Название трека")), "now_playing_style", tx("the name of the playing track", "названия трека"));
const AWARDS = "extras.achievements";
grid("extras.achievements.grid", AWARDS, tx("achievements", "достижений"), true);
scope("extras.achievements", AWARDS, tx("Secret ones", "Секретные"))("locked_text", tx("Words instead of a secret", "Слова вместо секрета"), tx("Shown for hidden achievements and locked tracks", "Видны вместо скрытых достижений и закрытых треков"), typed(40), { find: ["locked hidden", "закрыто скрыто"] });
card("extras.achievements.card", AWARDS, tx("an achievement", "достижения"), { owner: AWARDS, min: 20, what: tx("the picture", "картинки"), frame: true });
const credits = scope("extras.credits", "extras.credits", tx("Headings", "Заголовки"));
letters(credits, "heading_style", tx("the headings in the credits", "заголовков в титрах"), { lines: true });
letters(credits, "body_style", tx("the names in the credits", "имён в титрах"), { lines: true, part: tx("Names", "Имена") });
const moving = scope("extras.credits", "extras.credits", tx("Movement", "Движение"));
moving("auto_scroll", tx("Scroll automatically", "Прокручивать автоматически"), tx("The credits move by themselves to the end. The player can still scroll them. Off for players who reduce motion", "Титры движутся сами до конца. Игрок может листать их и сам. Не работает, если игрок уменьшил движение"), toggle, { find: ["scroll autoscroll move credits speed", "прокрутка автопрокрутка движение титры скорость"] });
moving("scroll_speed", tx("Scrolling speed", "Скорость прокрутки"), tx("How fast the credits move", "Насколько быстро движутся титры"), { ...px(1, 500, W.time), unit: tx("px/s", "px/с") }, { onlyWhen: "extras.credits.auto_scroll" });
const authors = scope("extras.credits", "extras.credits", tx("File authors", "Авторы файлов"));
authors("asset_credits", tx("Show who made the pictures and sounds", "Показывать, кто сделал картинки и звуки"), tx("Adds a page at the end of the credits: who made the pictures, sounds and fonts", "В конце титров появится страница: кто сделал картинки, звуки и шрифты"), toggle, { find: ["show asset file authors licences credits CC BY", "показывать авторов файлов авторы лицензии титры CC BY"] });
const authorWords = scope("strings.headings", "extras.credits", tx("File authors", "Авторы файлов"));
authorWords("asset_credits", tx("Page title", "Заголовок страницы"), tx("The title of the page with the authors of the files", "Заголовок страницы с авторами файлов"), typed(200), { onlyWhen: "extras.credits.asset_credits", find: ["authors credits", "авторы титры"] });
authorWords("other_licences", tx("Heading for other licences", "Заголовок других лицензий"), tx("Stands above the files whose licence is “Other”", "Стоит над файлами с лицензией «Другая»"), typed(200), { onlyWhen: "extras.credits.asset_credits", find: ["authors licences", "авторы лицензии"] });

tabs("help.tabs", "help.tabs", { items: false });
const helpRow = scope("help.row", "help.rows", tx("Rows", "Строки"));
letters(helpRow, "key_style", tx("the names of keys", "названий клавиш"), { part: tx("Keys", "Клавиши") });
letters(helpRow, "action_style", tx("the explanations of keys", "описаний клавиш"), { part: tx("What they do", "Что они делают") });
helpRow("gap", tx("Space between rows", "Между строками"), tx("Gap between the rows, and between a key and its explanation", "Расстояние между строками и между клавишей и её описанием"), px(0, 120, W.space));
helpRow("rule.color", tx("Line colour", "Цвет линии"), tx("The thin line between rows", "Тонкая линия между строками"), { ...color, control: "border", search: W.border }, { join: "help.row.rule" });
helpRow("rule.width", tx("Line thickness", "Толщина линии"), tx("How thick the line between rows is. 0 removes it", "Толщина линии между строками. 0 убирает её"), { ...px(0, 20, W.border), control: "border" }, { join: "help.row.rule" });

scope("splash.background", "splash.background")("color", tx("Colour", "Цвет"), tx("The whole screen behind the opening words", "Весь экран под словами заставки"), color, { find: ["background", "фон"] });
const splash = scope("splash", "splash.text");
splash("text.font", tx("Font", "Шрифт"), tx("The font of the words before the title screen", "Шрифт слов перед титульным экраном"), { control: "font", options: FONT_ROLES, search: W.font }, { whenEmpty: FONT_ROLES.ui });
splash("text.size", tx("Letter size", "Размер букв"), tx("How big the opening words are", "Насколько крупные слова заставки"), px(12, 240, W.letters));
splash("text.color", tx("Text colour", "Цвет текста"), tx("The colour of the opening words", "Цвет слов заставки"), color);
splash("text.align", tx("Lines stand", "Строки стоят"), tx("Which side the lines are lined up on", "По какой стороне выровнены строки"), pick(ALIGN, W.align));
splash("text.line_spacing", tx("Space between lines", "Между строками"), tx("Extra gap between the lines of the opening words", "Дополнительный промежуток между строками заставки"), px(0, 100, W.lines));
place(splash, "position", tx("the text", "текст"));

// ---------------------------------------------------------------------------
// Hotspots
// ---------------------------------------------------------------------------

const ZONES = "game.hotspots.overlay";
function zoneLook(root: string, part: Text, of: Of, when: Text, inactive?: Text) {
  const add = scope(root, ZONES, part);
  const own = inactive ? { inactive } : {};
  const unused = { inactive: inactive ?? NOT_YET };
  add("fill", tx("Colour", "Цвет"), tx(`The fill of ${of.en}${when.en}`, `Заливка ${of.ru}${when.ru}`), color, { whenEmpty: NO_FILL, ...own });
  add("outline", tx("Outline colour", "Цвет контура"), tx(`The line around ${of.en}${when.en}`, `Линия вокруг ${of.ru}${when.ru}`), { ...color, search: W.border }, { whenEmpty: tx("The usual outline", "Обычный контур"), ...own });
  add("glow", tx("Glow", "Свечение"), tx(`A soft light around ${of.en}${when.en}`, `Мягкий свет вокруг ${of.ru}${when.ru}`), color, { whenEmpty: NONE, ...unused });
  add("image", tx("Picture", "Картинка"), tx(`Your own drawing over ${of.en}${when.en}`, `Ваш рисунок поверх ${of.ru}${when.ru}`), picture, { whenEmpty: NONE, ...unused });
  add("opacity", tx("See-through", "Прозрачность"), tx(`How much of the scene shows through ${of.en}${when.en}`, `Насколько сцена просвечивает сквозь заливку ${of.ru}${when.ru}`), seeThrough, own);
}
zoneLook("hotspots.highlight", tx("All hotspots shown", "Когда показаны все зоны"), tx("a hotspot", "зоны"), tx(" when the player asks to see them all", ", когда игрок просит показать все"));
zoneLook("hotspots.focus", tx("Chosen hotspot", "Выбранная зона"), tx("a hotspot", "зоны"), tx(" when it is pointed at or chosen with the keyboard", " при наведении или выборе с клавиатуры"));
const zone = scope("hotspots", ZONES, tx("All hotspots", "Все зоны"));
zone("hover_image", tx("Picture when pointed at", "Картинка при наведении"), tx("Drawn over any rectangular hotspot without a picture of its own", "Рисуется поверх прямоугольной зоны, у которой нет своей картинки"), picture, { whenEmpty: NONE });
zone("dialogue", tx("Last line", "Последняя реплика"), tx("Whether the last line stays while the player looks for hotspots", "Остаётся ли последняя реплика, пока игрок ищет зоны"), pick({ hidden: tx("Hide it", "Скрыть"), keep: tx("Keep it", "Оставить") }));
zone("examine_camera_return_transition", tx("Camera after a closer look", "Камера после осмотра"), tx("How the camera goes back when the player has looked at something", "Как камера возвращается, когда игрок что-то осмотрел"), pick({ none: tx("At once", "Сразу"), slide: tx("Smoothly", "Плавно") }, W.effect));
const seen = scope("hotspots.visited", ZONES, tx("Already visited", "Уже осмотренные"));
seen("dim", tx("Make fainter", "Сделать бледнее"), tx("How much fainter a visited hotspot becomes", "Насколько бледнее становится осмотренная зона"), percent(0, 1, words("dim fade visited", "бледнее затемнить осмотренная")));
seen("tint", tx("Colour", "Цвет"), tx("The fill of a visited hotspot", "Заливка осмотренной зоны"), color, { whenEmpty: tx("Same as the others", "Как у остальных") });
seen("mark", tx("Mark", "Отметка"), tx("A small picture on visited hotspots, such as a tick", "Маленькая картинка на осмотренных зонах, например галочка"), picture, { whenEmpty: NONE });
const contour = scope("hotspots.outline", ZONES, tx("Outline", "Контур"));
contour("color", tx("Outline colour", "Цвет контура"), tx("The line around hotspots that have no colour of their own", "Линия вокруг зон, у которых нет своего цвета"), { ...color, control: "border", search: W.border }, { join: "hotspots.outline" });
contour("width", tx("Outline thickness", "Толщина контура"), tx("How thick the line around a hotspot is. 0 removes it", "Толщина линии вокруг зоны. 0 убирает её"), { ...px(0, 8, W.border), control: "border" }, { join: "hotspots.outline" });
contour("opacity", tx("See-through", "Прозрачность"), tx("How faint the line around a hotspot is", "Насколько бледна линия вокруг зоны"), seeThrough);
contour("fill", tx("Colour inside", "Цвет внутри"), tx("The fill of hotspots that have no colour of their own", "Заливка зон, у которых нет своего цвета"), color, { whenEmpty: NO_FILL });
const tip = scope("hotspots.tooltip", ZONES, tx("Name by the pointer", "Название у курсора"));
letters(tip, "style", tx("the name of a hotspot", "названия зоны"), { lines: true });
tip("background", tx("Colour", "Цвет"), tx("The fill behind the name of a hotspot", "Заливка под названием зоны"), color, { whenEmpty: NO_FILL });
tip("opacity", tx("See-through", "Прозрачность"), tx("How much shows through behind the name", "Насколько просвечивает фон под названием"), seeThrough);
tip("max_width", tx("Widest size", "Предел ширины"), tx("Long names continue on a new line from here", "Дальше длинное название переходит на новую строку"), px(40, 2000));
transition("hotspots.appear_transition", ZONES, undefined, tx("Hotspots appear", "Появление зон"), tx("hotspots appear when the search begins", "зоны появляются в начале поиска"), { effects: ELEMENT_EFFECTS, wait: NEVER_WAITS });
transition("hotspots.hover_transition", ZONES, undefined, tx("Pointing at a hotspot", "Наведение на зону"), tx("a hotspot lights up", "зона подсвечивается"), { effects: ELEMENT_EFFECTS, wait: NEVER_WAITS });
transition("hotspots.view_transition", ZONES, undefined, tx("Turning to another side", "Поворот в другую сторону"), tx("the view turns to another side of the room", "вид переходит к другой стороне комнаты"), { effects: FULL_EFFECTS, full: true, wait: ALWAYS_WAITS });
for (const [key, en, ru] of [["left", "left", "влево"], ["right", "right", "вправо"], ["up", "up", "вверх"], ["down", "down", "вниз"]]) {
  const part = tx(`Arrow ${en}`, `Стрелка ${ru}`);
  const add = scope(`hotspots.nav_arrows.${key}`, ZONES, part);
  const usual = tx("The built-in arrow", "Встроенная стрелка");
  add("image", tx("Picture", "Картинка"), tx(`Your own arrow that turns the view ${en}`, `Ваша стрелка, которая поворачивает вид ${ru}`), picture, { whenEmpty: usual });
  add("hover_image", tx("Picture when pointed at", "Картинка при наведении"), tx("Your own arrow while the pointer is on it", "Ваша стрелка, пока на неё наведён указатель"), picture, { whenEmpty: tx("Same as usual", "Как обычно") });
  place(add, "position", tx("the arrow", "стрелка"));
  add("size", tx("Size", "Размер"), tx("A bigger arrow is easier to press", "На крупную стрелку легче попасть"), px(16, 400));
  add("opacity", tx("See-through", "Прозрачность"), tx("Higher values make the arrow fainter", "Чем больше, тем бледнее стрелка"), seeThrough);
  add("visible", tx("When it is shown", "Когда видна"), tx("The arrow is there only when the view can turn that way", "Стрелка есть, только если в эту сторону можно повернуть"), pick({ auto: tx("When there is a way", "Когда есть путь") }));
}
const hint = scope("hotspots.hint_button", ZONES, tx("Hint button", "Кнопка подсказки"));
hint("image", tx("Picture", "Картинка"), tx("Your own drawing for the hint button", "Ваш рисунок для кнопки подсказки"), picture, { whenEmpty: tx("A box with a sign", "Прямоугольник со знаком") });
hint("hover_image", tx("Picture when pointed at", "Картинка при наведении"), tx("The hint button while the pointer is on it", "Кнопка подсказки, пока на неё наведён указатель"), picture, { whenEmpty: tx("Same as usual", "Как обычно") });
place(hint, "position", tx("the hint button", "кнопка подсказки"));
hint("size", tx("Size", "Размер"), tx("A bigger button is easier to press", "На крупную кнопку легче попасть"), px(16, 400));
hint("opacity", tx("See-through", "Прозрачность"), tx("Higher values make the button fainter", "Чем больше, тем бледнее кнопка"), seeThrough);
hint("fallback", tx("Sign on the button", "Знак на кнопке"), tx("Shown when there is no picture", "Виден, если нет картинки"), typed(8));
const hintTime = scope("hotspots", ZONES, tx("Hint button", "Кнопка подсказки"));
hintTime("hint_seconds", tx("Hint stays for", "Сколько видна подсказка"), tx("How long the hint lights up a hotspot", "Сколько времени подсказка подсвечивает зону"), { control: "time", unit: SECONDS, min: 1, max: 10, search: W.time });
hintTime("hint_cooldown_seconds", tx("Wait before the next hint", "Пауза до следующей"), tx("How long the button rests after a hint", "Сколько кнопка отдыхает после подсказки"), { control: "time", unit: SECONDS, min: 0, max: 30, search: W.time });
button("hotspots.hint_button.style", ZONES, tx("the hint button", "кнопки подсказки"), { prefix: tx("Hint button", "Кнопка подсказки") });
for (const entry of ALL.filter((item) => item.path.startsWith("hotspots.hint_button.style."))) {
  // The player draws the button as a plain box in the usual colour.
  if (entry.path !== "hotspots.hint_button.style.normal.color") entry.inactive = NOT_YET;
}
button("hotspots.hint_button.hover", ZONES, tx("the hint button", "кнопки подсказки"), { prefix: tx("Hint button pointed at", "Подсказка при наведении"), inactive: NOT_YET });
button("hotspots.hint_button.disabled", ZONES, tx("the hint button when not available", "недоступной кнопки подсказки"), { prefix: tx("Hint button, not available", "Кнопка подсказки, когда недоступно"), inactive: NOT_YET });
const found = scope("hotspots.progress", ZONES, tx("How many are found", "Сколько найдено"));
found("show", tx("Show the count", "Показывать счёт"), tx("Only in a search that ends when everything is found", "Только в поиске, который кончается, когда найдено всё"), toggle);
found("format", tx("Words of the count", "Текст счёта"), tx("{done} is how many are found, {total} is how many there are", "{done} это сколько найдено, {total} это сколько всего"), typed(80));
letters(found, "style", tx("the count", "счёта"));
place(found, "position", tx("the count", "счёт"));
found("background", tx("Colour", "Цвет"), tx("The fill behind the count", "Заливка под счётом"), color, { whenEmpty: NO_FILL });
found("opacity", tx("See-through", "Прозрачность"), tx("How much shows through behind the count", "Насколько просвечивает фон под счётом"), seeThrough);

// ---------------------------------------------------------------------------
// Captions and pictures on top of the scene
// ---------------------------------------------------------------------------

function shadow(s: { at: Scope }, o: { what: Text; inactive?: Text }) {
  const add = within(s, "shadow", tx("Shadow", "Тень"));
  const more = { whenEmpty: tx("No shadow", "Без тени"), ...(o.inactive ? { inactive: o.inactive } : {}) };
  add("color", tx("Shadow colour", "Цвет тени"), tx(`The soft shadow behind ${o.what.en}`, `Мягкая тень за ${o.what.ru}`), color, more);
  add("offset_x", tx("Shadow sideways", "Тень вбок"), tx("How far the shadow falls to the right. Less than 0 is left", "Насколько тень падает вправо. Меньше 0: влево"), { ...free(PX, W.place), control: "place" }, { join: `${add.at.root}.offset`, ...more });
  add("offset_y", tx("Shadow down", "Тень вниз"), tx("How far the shadow falls down. Less than 0 is up", "Насколько тень падает вниз. Меньше 0: вверх"), { ...free(PX, W.place), control: "place" }, { join: `${add.at.root}.offset`, ...more });
  add("blur", tx("Softness", "Мягкость"), tx("0 makes a sharp shadow", "При 0 тень резкая"), px(0, 40, words("blur soft shadow", "размытие мягкость тень")), more);
}

const CAPTION = "game.caption.*";
const caption = scope("captions.styles.*", CAPTION, tx("Letters", "Буквы"));
caption("font", tx("Font", "Шрифт"), tx("The font of words written straight on the scene", "Шрифт субтитра прямо поверх сцены"), { control: "font", options: FONT_ROLES, search: W.font }, { whenEmpty: FONT_ROLES.dialogue });
caption("size", tx("Letter size", "Размер букв"), tx("How big a caption is", "Насколько крупный субтитр"), px(12, 240, W.letters));
caption("color", tx("Text colour", "Цвет текста"), tx("The colour of a caption", "Цвет субтитра"), color);
caption("letter_spacing", tx("Space between letters", "Между буквами"), tx("Less than 0 brings the letters closer", "Меньше 0 сближает буквы"), px(-20, 80, words("letter spacing tracking", "разрядка интервал буквы")));
caption("line_spacing", tx("Space between lines", "Между строками"), tx("Extra gap between the lines of a caption", "Дополнительный промежуток между строками субтитра"), px(0, 200, W.lines));
caption("align", tx("Lines stand", "Строки стоят"), tx("Which side the lines are lined up on", "По какой стороне выровнены строки"), pick(ALIGN, W.align));
const captionEdge = within(caption, "outline", tx("Outline", "Обводка"));
const noOutline = { join: "captions.styles.*.outline", whenEmpty: tx("No outline", "Без обводки") };
captionEdge("color", tx("Outline colour", "Цвет обводки"), tx("The line around the letters", "Линия вокруг букв"), { ...color, control: "border", search: W.border }, noOutline);
captionEdge("width", tx("Outline thickness", "Толщина обводки"), tx("How thick the line around the letters is", "Толщина линии вокруг букв"), { ...px(0, 20, W.border), control: "border" }, noOutline);
shadow(caption, { what: tx("the letters", "буквами") });
const captionPlace = scope("captions.styles.*", CAPTION, tx("Place", "Место"));
place(captionPlace, "position", tx("the caption", "субтитр"));
captionPlace("max_width", tx("Width", "Ширина"), tx("How much of the screen width a caption can take before a new line", "Какую часть ширины экрана занимает субтитр, прежде чем перейти на новую строку"), percent(0.05, 1));
captionPlace("max_height", tx("Height", "Высота"), tx("A longer caption continues after a click", "Длинный субтитр продолжится после щелчка"), percent(0.05, 1));
const captionFrame = scope("captions.styles.*.frame", CAPTION, tx("Frame", "Рамка"));
const at = ALL.length;
captionFrame("image", tx("Picture frame", "Рамка-картинка"), tx("Your own drawing behind the caption", "Ваш рисунок под субтитром"), picture);
captionFrame("mode", tx("How the picture fits", "Как вписать картинку"), tx("Keep the corners, show the whole picture, or stretch all of it", "Сохранить углы, показать картинку целиком или растянуть всю"), pick({ nine_slice: tx("Keep the corners", "Сохранить углы"), fit: tx("Show whole", "Показать целиком"), stretch: tx("Stretch", "Растянуть") }, W.edges));
pictureEdges(captionFrame, "slice");
inside(captionFrame, "padding", tx("the words", "слов"), 500);
captionFrame("color", tx("Colour", "Цвет"), tx("The fill behind a caption without a picture", "Заливка под субтитром, если нет картинки"), color, { whenEmpty: tx("Black", "Чёрный"), emptyColor: "#000000" });
captionFrame("opacity", tx("See-through", "Прозрачность"), tx("How much of the scene shows through behind the words", "Насколько сквозь фон субтитра видно сцену"), seeThrough);
for (const entry of ALL.slice(at)) entry.whenEmpty ??= tx("No frame", "Без рамки");

const INSERT = "game.insert.*";
const insert = scope("inserts.styles.*", INSERT, tx("Frame", "Рамка"));
insert("frame", tx("Picture frame", "Рамка-картинка"), tx("Your own frame around a picture shown over the scene", "Ваша рамка вокруг картинки поверх сцены"), picture, { whenEmpty: NONE });
pictureEdges(insert, "slice");
border(insert, "border", tx("the picture", "картинки"));
insert("background", tx("Colour", "Цвет"), tx("The fill behind the picture", "Заливка под картинкой"), color, { whenEmpty: NO_FILL, find: ["background", "фон"] });
inside(insert, "padding", tx("the picture", "картинки"), 500);
insert("opacity", tx("See-through", "Прозрачность"), tx("How much of the scene shows through the picture and its frame", "Насколько сквозь картинку и рамку видно сцену"), seeThrough);
shadow(insert, { what: tx("the picture", "картинкой") });

// ---------------------------------------------------------------------------
// Words of the interface (theme strings)
// ---------------------------------------------------------------------------

type Word = [key: string, en: string, ru: string, hintEn: string, hintRu: string];

function strings(key: string, owner: string | null, part: Text, list: Word[]) {
  const add = scope(`strings.${key}`, owner, part, owner ? {} : { area: "words" });
  for (const [word, en, ru, hintEn, hintRu] of list) add(word, tx(en, ru), tx(hintEn, hintRu), typed(200));
}

strings("menu", null, tx("Words in menus", "Слова в меню"), [
  ["new_game", "New game", "Новая игра", "Starts the story from the beginning", "Начинает историю с начала"],
  ["continue", "Continue", "Продолжить", "Goes on from the newest save", "Продолжает с последнего сохранения"],
  ["load", "Load", "Загрузить", "Opens the list of saves", "Открывает список сохранений"],
  ["settings", "Settings", "Настройки", "Opens the settings", "Открывает настройки"],
  ["quit", "Quit", "Выход", "Closes the game", "Закрывает игру"],
  ["resume", "Back to the game", "Вернуться в игру", "Closes the pause menu", "Закрывает меню паузы"],
  ["save", "Save", "Сохранить", "Opens the Save screen", "Открывает экран сохранения"],
  ["backlog", "History", "История", "Opens the list of past lines", "Открывает список прошлых реплик"],
  ["title", "To the title screen", "На титульный экран", "Leaves the story and opens the title screen", "Выходит из истории на титульный экран"],
  ["extras", "Extras", "Дополнительно", "Opens music, achievements and credits", "Открывает музыку, достижения и титры"],
  ["credits", "Credits", "Титры", "The button and the tab with the credits", "Кнопка и вкладка с титрами"],
  ["achievements", "Achievements", "Достижения", "The tab with achievements", "Вкладка с достижениями"],
  ["jukebox", "Music", "Музыка", "The tab where players listen to the music", "Вкладка, где игрок слушает музыку"],
  ["jukebox_now_playing", "Now playing", "Сейчас играет", "Stands before the name of the track", "Стоит перед названием трека"],
  ["jukebox_play", "Play", "Играть", "Starts the chosen track", "Включает выбранный трек"],
  ["jukebox_stop", "Stop", "Стоп", "Stops the track", "Останавливает трек"],
  ["jukebox_prev", "Previous track", "Предыдущий трек", "Goes to the track before", "Переходит к треку перед этим"],
  ["jukebox_next", "Next track", "Следующий трек", "Goes to the track after", "Переходит к следующему треку"],
  ["jukebox_loop", "Repeat", "Повтор", "Plays the same track again and again", "Играет один трек по кругу"],
]);
strings("menu", "save.pages", tx("Words", "Слова"), [["empty_slot", "Empty slot", "Пустое место", "Stands where there is no save yet", "Стоит там, где ещё нет сохранения"]]);
strings("menu", "help.heading", tx("Words", "Слова"), [["help", "Help", "Справка", "The heading of the help screen and its button", "Заголовок экрана справки и её кнопка"]]);
// The Back button's word is its main field (Help «Назад», #fqrtuzj5).
strings("menu", "help.back", tx("Words", "Слова"), [["back", "Back", "Назад", "Returns to the previous screen", "Возвращает на предыдущий экран"]]);
const QUICK_WORDS: Word[] = [
  ["back", "One line back", "На реплику назад", "Returns to the line before", "Возвращает к прошлой реплике"],
  ["backlog", "History", "История", "Opens the list of past lines", "Открывает список прошлых реплик"],
  ["skip", "Skip", "Пропуск", "Runs quickly through lines already read", "Быстро пролистывает прочитанное"],
  ["auto", "Auto", "Авто", "Lines go on by themselves", "Реплики идут сами"],
  ["save", "Save", "Сохранить", "Opens the Save screen", "Открывает экран сохранения"],
  ["load", "Load", "Загрузить", "Opens the Load screen", "Открывает экран загрузки"],
  ["quicksave", "Quick save", "Быстро сохранить", "Saves with one press. Keep the word short", "Сохраняет одним нажатием. Слово должно быть коротким"],
  ["quickload", "Quick load", "Быстро загрузить", "Loads the quick save. Keep the word short", "Загружает быстрое сохранение. Слово должно быть коротким"],
  ["settings", "Settings", "Настройки", "Opens the settings", "Открывает настройки"],
  ["show_hotspots", "Show hotspots", "Показать зоны", "Lights up everything that can be pressed", "Подсвечивает всё, на что можно нажать"],
  ["hint", "Hint", "Подсказка", "Lights up something not found yet", "Подсвечивает то, что ещё не найдено"],
  ["menu", "Word on the side menu", "Слово на боковом меню", "Stands on the handle that opens the side menu", "Стоит на язычке, который открывает боковое меню"],
];
strings("quick", null, tx("Words on the quick bar", "Слова на быстрой панели"), QUICK_WORDS);
// Quick-menu tooltips (#42n8iv8k): each is named after its button's word above.
const quickTips = scope("strings.quick", null, tx("Quick menu tooltips", "Подсказки быстрого меню"), { area: "words" });
for (const [word, en, ru] of QUICK_WORDS) {
  if (word === "menu") continue;
  quickTips(
    `${word}_tooltip`,
    tx(`Tooltip: ${en}`, `Подсказка: ${ru}`),
    tx(
      "Shown when the player hovers the button. Keep the key in brackets if it still works",
      "Появляется, когда игрок наводит указатель на кнопку. Клавишу в скобках оставьте, если она работает",
    ),
    typed(200),
    { find: ["tooltip hover quick menu", "подсказка всплывающая tooltip наведение быстрое меню"] },
  );
}
strings("headings", "menus.heading", tx("Words", "Слова"), [
  ["pause", "Pause", "Пауза", "The heading of the pause menu", "Заголовок меню паузы"],
  ["save_game", "Save", "Сохранение", "The heading of the Save screen", "Заголовок экрана сохранения"],
  ["load_game", "Load", "Загрузка", "The heading of the Load screen", "Заголовок экрана загрузки"],
  ["settings", "Settings", "Настройки", "The heading of the settings", "Заголовок настроек"],
  ["backlog", "History", "История", "The heading of the list of past lines", "Заголовок списка прошлых реплик"],
  ["the_end", "The end", "Конец", "Shown in large letters when the story is over", "Показывается крупно, когда история закончилась"],
]);
strings("settings", "options.tabs", tx("Words on the screen", "Слова на экране"), [
  ["text_speed", "Text speed", "Скорость текста", "How fast letters appear", "Как быстро появляются буквы"],
  ["instant", "At once", "Сразу", "The fastest end of text speed", "Самая большая скорость текста"],
  ["text_speed_unit", "Unit of text speed", "Единица скорости текста", "Stands after the number, such as “letters/s”", "Стоит после числа, например «симв./с»"],
  ["auto_advance", "Go on by itself", "Листать автоматически", "Turns automatic reading on", "Включает автоматическое чтение"],
  ["auto_delay", "Pause before going on", "Пауза перед следующей", "How long a finished line stays", "Сколько держится готовая реплика"],
  ["auto_delay_unit", "Unit of the pause", "Единица паузы", "Stands after the number, such as “s”", "Стоит после числа, например «с»"],
  ["decimal_separator", "Decimal sign", "Десятичный знак", "A point or a comma, as in 2.5 or 2,5", "Точка или запятая, как в 2.5 или 2,5"],
  ["skip_unread", "Skip unread lines", "Пропускать непрочитанное", "Skipping also runs through new lines", "Пропуск идёт и по новым репликам"],
  ["skip_after_choices", "Keep skipping after a choice", "Пропускать и после выбора", "Skipping does not stop at an answer", "Пропуск не останавливается после ответа"],
  ["reduce_motion", "Reduce motion", "Уменьшить движение", "Turns off shaking and moving effects", "Убирает тряску и движущиеся эффекты"],
  ["text_scale", "Text size", "Размер текста", "Makes the dialogue bigger", "Увеличивает текст диалога"],
  ["typeface", "Font", "Шрифт", "Lets the player choose a font", "Позволяет игроку выбрать шрифт"],
  ["fullscreen", "Fullscreen", "Полный экран", "The game fills the whole screen", "Игра занимает весь экран"],
  ["fullscreen_web_hint", "Fullscreen note in the browser", "Пояснение про полный экран", "Browsers have their own key for it, usually F11", "В браузере для этого своя клавиша, обычно F11"],
  ["master_volume", "Volume of everything", "Общая громкость", "Music, sounds and voice together", "Музыка, звуки и голос вместе"],
  ["music_volume", "Music volume", "Громкость музыки", "Only the music", "Только музыка"],
  ["sound_volume", "Sound volume", "Громкость звуков", "Only the sounds", "Только звуки"],
  ["voice_volume", "Voice volume", "Громкость голоса", "Only the voices", "Только голоса"],
  ["mute_all", "Turn all sound off", "Выключить весь звук", "Silences the whole game", "Заглушает всю игру"],
  ["options_toggle", "First tab", "Первая вкладка", "The tab with switches", "Вкладка с переключателями"],
  ["options_text", "Text tab", "Вкладка текста", "The tab with text settings", "Вкладка с настройками текста"],
  ["options_volume", "Sound tab", "Вкладка звука", "The tab with volume settings", "Вкладка с громкостью"],
  ["group_display", "Screen group", "Группа экрана", "Stands above the screen settings", "Стоит над настройками экрана"],
  ["group_text", "Text group", "Группа текста", "Stands above the text settings", "Стоит над настройками текста"],
  ["group_accessibility", "Comfort group", "Группа удобства", "Stands above text size and less motion", "Стоит над размером текста и движением"],
  ["group_volume", "Volume group", "Группа громкости", "Stands above the main volume settings", "Стоит над основной громкостью"],
  ["group_effects_voice", "Sounds and voice group", "Группа звуков и голоса", "Stands above sounds and voices", "Стоит над звуками и голосом"],
]);
strings("toasts", "game.toast", tx("Words", "Слова"), [
  ["quick_saved", "Quick save done", "Быстро сохранено", "Appears after a quick save", "Появляется после быстрого сохранения"],
  ["nothing_to_load", "Nothing to load", "Нечего загружать", "Appears when there is no quick save", "Появляется, если быстрого сохранения нет"],
  ["loaded_quick_save", "Quick save loaded", "Быстрое сохранение загружено", "Appears after loading a quick save", "Появляется после загрузки быстрого сохранения"],
  ["no_saved_game", "No saves yet", "Сохранений ещё нет", "Appears when the player has never saved", "Появляется, если игрок ещё не сохранялся"],
  ["saved_slot", "Save done", "Сохранено", "{slot} becomes the number of the save", "Вместо {slot} появится номер сохранения"],
  ["empty_slot", "Slot is empty", "Место пустое", "{slot} becomes the number of the save", "Вместо {slot} появится номер сохранения"],
  ["achievement", "Achievement received", "Достижение получено", "{title} becomes the name of the achievement. Keep it in the text", "Вместо {title} появится название достижения. Не удаляйте его"],
  ["screenshot_saved", "Screenshot saved", "Снимок экрана сохранён", "Appears after the S key on a computer", "Появляется после клавиши S на компьютере"],
  ["screenshot_downloaded", "Screenshot downloaded", "Снимок экрана скачан", "Appears after the S key in the browser", "Появляется после клавиши S в браузере"],
  ["screenshot_failed", "Screenshot failed", "Снимок не получился", "{error} becomes the reason. Keep it in the text", "Вместо {error} появится причина. Не удаляйте его"],
  ["fullscreen", "Fullscreen on", "Полный экран включён", "Appears when the game fills the screen", "Появляется, когда игра занимает весь экран"],
  ["windowed", "Fullscreen off", "Полный экран выключен", "Appears when the game goes back to a window", "Появляется, когда игра возвращается в окно"],
]);
strings("title", "title.subtitle", tx("Words", "Слова"), [["subtitle", "Line under the title", "Строка под названием", "A short line (subtitle) such as your name or a motto", "Короткая подпись под названием, например ваше имя или девиз"]]);
strings("hints", "menus.hint", tx("Words", "Слова"), [
  ["backlog", "Help line in History", "Подсказка в истории", "Tells how to scroll and go back", "Объясняет, как листать и вернуться"],
  ["save", "Help line in Save", "Подсказка в сохранении", "Tells how to pick a place for the save", "Объясняет, как выбрать место для сохранения"],
  ["load", "Help line in Load", "Подсказка в загрузке", "Tells how to pick a save", "Объясняет, как выбрать сохранение"],
  ["settings", "Help line in Settings", "Подсказка в настройках", "Tells how to move the sliders", "Объясняет, как двигать ползунки"],
  ["choice", "Hint at a choice", "Подсказка при выборе", "Appears for a moment when a key is pressed and no answer is picked", "Появляется ненадолго, если нажать клавишу, не выбрав ответ"],
  ["end", "Help line at the end", "Подсказка в конце", "Tells how to return to the title screen", "Объясняет, как вернуться на титульный экран"],
]);

// ---------------------------------------------------------------------------
// screens.json: the content of the extra screens
// ---------------------------------------------------------------------------

const content = (root: string, owner: string | null, part: Text) => scope(root, owner, part, { file: "screens", ...(owner ? {} : { area: "content" as const }) });
const innerName = tx("Used inside the project. Players never see it", "Нужно только проекту. Игроки его не видят");
const inner = (add: Add) => add("id", tx("Inner name", "Внутреннее имя"), innerName, { control: "words", search: W.id });

const opening = content("splash[]", "splash.text", tx("Opening words", "Слова заставки"));
inner(opening);
opening("text", tx("Words", "Слова"), tx("Shown on a plain screen before the title, such as your studio's name", "Видны на чистом экране перед титулом, например название студии"), typed(2000));
opening("click_to_continue", tx("A click goes on", "Щелчок листает дальше"), tx("The player can go on without waiting", "Игрок может не ждать"), toggle);
opening("duration_ms", tx("Stays for", "Сколько видно"), tx("After this time the next words appear by themselves", "Через это время следующие слова появятся сами"), seconds(60000), { whenEmpty: tx("Waits for a click", "Ждёт щелчка") });

const helpTab = content("help[]", "help.tabs", tx("Help page", "Страница справки"));
inner(helpTab);
helpTab("title", tx("Name of the page", "Название страницы"), tx("The word on the tab, such as “Keyboard”", "Слово на вкладке, например «Клавиатура»"), typed(120));
const helpLine = content("help[].rows[]", "help.rows", tx("Row {n}", "Строка {n}"));
helpLine("keys", tx("Key", "Клавиша"), tx("What the player presses, such as “Space”", "Что нажимает игрок, например «Пробел»"), typed(120));
helpLine("action", tx("What it does", "Что делает"), tx("What happens then, in a few words", "Что произойдёт, в нескольких словах"), typed(300));

const creditPage = content("credits[]", "extras.credits", tx("Part of the credits", "Часть титров"));
inner(creditPage);
creditPage("title", tx("Title of the part", "Заголовок части"), tx("The large line above this part of the credits", "Крупная строка над этой частью титров"), typed(120));
const creditBlock = content("credits[].sections[]", "extras.credits", tx("One entry", "Одна запись"));
creditBlock("heading", tx("What was done", "Что сделано"), tx("Such as “Story” or “Music”", "Например «История» или «Музыка»"), typed(120));
creditBlock("body", tx("Who did it", "Кто сделал"), tx("The names. Each one can stand on its own line", "Имена. Каждое можно написать с новой строки"), typed(5000));

const track = content("jukebox.tracks[]", JUKEBOX, tx("One track", "Один трек"));
inner(track);
track("title", tx("Name of the track", "Название трека"), tx("What the player reads in the list of music", "Что игрок читает в списке музыки"), typed(120));
track("asset", tx("Music", "Музыка"), tx("The track that plays", "Трек, который звучит"), { control: "asset", search: words("music track audio", "музыка трек аудио") });
track("loop", tx("Repeat from the start", "Играть по кругу"), tx("The track starts with repeat turned on", "Трек начинается с включённым повтором"), toggle, { find: ["loop", "повтор"] });
track("requires_achievement", tx("Opens with", "Открывается с"), tx("The achievement that unlocks this track", "Достижение, которое открывает этот трек"), { control: "list", search: words("unlock lock achievement", "открыть закрыть достижение") }, { whenEmpty: tx("Always open", "Всегда открыт") });

const award = content("achievements[]", AWARDS, tx("One achievement", "Одно достижение"));
inner(award);
award("title", tx("Name", "Название"), tx("What the player reads when receiving it", "Что игрок читает, когда получает его"), typed(120));
award("description", tx("What it is for", "За что даётся"), tx("A sentence on the card of the achievement", "Одно предложение на карточке достижения"), typed(500));
award("hidden", tx("Keep it secret", "Держать в секрете"), tx("Its name stays hidden until the player receives it", "Название скрыто, пока игрок его не получит"), toggle);
award("icon", tx("Picture", "Картинка"), tx("The picture on the card and in the message", "Картинка на карточке и в сообщении"), picture, { whenEmpty: NONE, find: ["icon", "значок"] });
award("condition", tx("Received when", "Когда даётся"), tx("What the game must remember for the player to receive it", "Что игра должна помнить, чтобы игрок его получил"), { control: "condition", search: words("condition unlock variable", "условие открыть переменная") });

content("", "extras.tabs", tx("Tabs", "Вкладки"))("extras_order", tx("Order of the tabs", "Порядок вкладок"), tx("Empty tabs are not shown to the player", "Пустые вкладки игрок не увидит"), { control: "order", options: { jukebox: tx("Music", "Музыка"), achievements: tx("Achievements", "Достижения"), credits: tx("Credits", "Титры") }, search: words("order tabs sort", "порядок вкладки сортировка") }, { whenEmpty: tx("Music, achievements, credits", "Музыка, достижения, титры") });

// ---------------------------------------------------------------------------
// Main settings of each owner, in the order the inspector shows them
// ---------------------------------------------------------------------------

const under_ = (root: string, ...keys: string[]) => keys.map((key) => joinPath(root, key));
const BUTTON_TOP = ["variant", "normal.color", "normal.opacity", "normal.image", "normal.border", "hover.color", "text.font", "text.size", "text.color"];

/** Paths, or a `join` key that stands for all the settings of one control. */
export const MAIN_SETTINGS: Record<string, string[]> = {
  "game.dialogue.box": [...under_("dialogue.box", "color", "opacity", "border", "image"), "dialogue.mode", ...under_("dialogue.box.layout", "anchor", "width", "height", "bottom"), "dialogue.box.padding"],
  "game.dialogue.text": under_("dialogue.text", "font", "size", "color", "line_spacing"),
  "game.dialogue.name": ["dialogue.name.text.font", "dialogue.name.text.size", "dialogue.name.text.color", "dialogue.name.offset", ...under_("dialogue.name.plate", "color", "opacity", "image", "border")],
  "game.dialogue.continue": under_("dialogue.continue_indicator", "image", "color", "size", "positioning.anchor", "positioning.offset"),
  "game.dialogue.adv.gradient": ["dialogue.adv.position", ...under_("dialogue.adv.gradient", "color", "height", "top_opacity", "bottom_opacity")],
  "game.dialogue.adv.text": [...under_("dialogue.adv.text_style", "font", "size", "color"), ...under_("dialogue.adv", "text_width", "show_name"), ...under_("dialogue.adv.name_style", "size", "color"), "dialogue.adv.quote_open", "dialogue.adv.quote_close"],
  "game.dialogue.adv.continue": under_("dialogue.adv.continue_indicator", "glyph", "image", "color", "size", "position", "pulse"),
  "game.quick.inline": [...under_("quick_bar", "enabled", "mode", "position", "align", "margin", "gap"), ...under_("quick_bar.button", "variant", "normal.color", "normal.opacity", "text.size", "text.color")],
  "game.quick.drawer": [...under_("quick_bar.drawer", "side", "width", "max_height", "margin"), ...under_("quick_bar.drawer.frame", "background", "opacity", "image", "border", "padding"), "quick_bar.drawer.item.gap", "quick_bar.drawer.open_ms"],
  "game.quick.drawer.handle": [...under_("quick_bar.drawer.handle", "label_key", "width", "height", "offset_y"), ...under_("quick_bar.drawer.handle.style", "normal.color", "normal.opacity", "normal.border", "text.size", "text.color")],
  "game.choices": [...under_("choices", "layout", "width", "height", "gap", "keep_last_line"), ...under_("choices.button", "normal.color", "normal.opacity", "normal.border", "hover.color", "text.font", "text.size", "text.color")],
  "game.hotspots.overlay": ["hotspots.highlight.fill", "hotspots.highlight.opacity", "hotspots.focus.fill", "hotspots.focus.opacity", "hotspots.outline", "hotspots.hover_image", "hotspots.visited.dim", "hotspots.visited.mark", "hotspots.tooltip.style.size", "hotspots.tooltip.background", "hotspots.dialogue", "hotspots.hint_seconds"],
  "game.toast": ["toasts.positioning.anchor", ...under_("toasts", "background", "border", "radius", "padding", "font", "size", "color", "icon_size")],
  "game.caption.*": under_("captions.styles.*", "font", "size", "color", "align", "outline", "shadow.color", "shadow.offset", "shadow.blur", "position", "max_width", "frame.image", "frame.color"),
  "game.insert.*": under_("inserts.styles.*", "frame", "border", "background", "padding", "opacity", "shadow.color", "shadow.offset", "shadow.blur"),
  "title.background": ["title.background", "title.background_color"],
  "title.logo": ["title.logo", "title.logo_positioning.anchor", "title.logo_positioning.offset", ...under_("title.logo_reflection", "enabled", "gap", "height", "opacity")],
  "title.title": [...under_("title.title_text", "font", "size", "color"), "title.title_positioning.anchor", "title.title_positioning.offset"],
  "title.subtitle": ["strings.title.subtitle", ...under_("title.subtitle_text", "font", "size", "color"), "title.subtitle_positioning.anchor", "title.subtitle_positioning.offset"],
  "title.buttons": [...under_("title", "button_layout", "button_position", "button_width", "button_gap"), ...under_("title.button", "normal.color", "normal.opacity", "normal.border", "hover.color", "text.font", "text.size", "text.color")],
  "title.divider": under_("title.divider", "enabled", "color", "thickness_px", "y_pct"),
  "title.version_label": under_("title.version_label", "show", "position", "align", "style.font", "style.size", "style.color"),
  "title.music": ["title.music"],
  "title.decoration.*": under_("title.decorations[]", "image", "color", "anchor", "width", "height", "opacity", "layer"),
  "splash.background": ["splash.background.color"],
  "splash.text": ["splash[].text", "splash[].duration_ms", "splash[].click_to_continue", ...under_("splash", "position", "text.font", "text.size", "text.color", "text.align", "text.line_spacing")],
  "menus.background": ["menus.background_color", "menus.background_opacity", ...under_("menus.background_images", "pause", "save", "load", "settings", "backlog")],
  "menus.heading": [...under_("menus.heading", "font", "size", "color"), "menus.line_color", ...under_("strings.headings", "pause", "save_game", "load_game", "settings", "backlog")],
  "menus.hint": [...under_("menus.hint", "font", "size", "color"), "strings.hints.save", "strings.hints.settings"],
  "menus.buttons": [...under_("menus.button", ...BUTTON_TOP), "menus.button.sounds.hover", "menus.button.sounds.click", CONTROL_SOUNDS],
  "menus.slider": under_("menus.slider", "value_color", "track_color", "track_height", "fill_color", "knob_color", "knob_size", "knob_image", "track_image"),
  "menus.checkbox": under_("menus.checkbox", "on_color", "off_color", "knob_color", "width", "height", "on_image", "off_image"),
  "menus.chrome.backdrop": under_("menus.chrome.backdrop", "game_frame_blur", "game_frame_dim"),
  "menus.chrome.watermark": under_("menus.chrome.watermark", "image", "position", "width", "opacity"),
  "menus.chrome.side_tab": [...under_("menus.chrome.side_tab", "label_key", "side", "width"), ...under_("menus.chrome.side_tab.style", "normal.color", "normal.opacity", "normal.border", "text.size", "text.color")],
  "menus.chrome.close_button": [...under_("menus.chrome.close_button", "icon", "label_key", "position"), ...under_("menus.chrome.close_button.style", "normal.color", "normal.border", "hover.color", "text.size", "text.color")],
  "menus.chrome.decoration.*": under_("menus.chrome.decorations[]", "image", "color", "anchor", "width", "height", "opacity", "layer"),
  "options.tabs": ["options.tabs.items[].label_key", ...under_("options.tabs", "orientation", "gap", "position"), ...under_("options.tabs.style", "variant", "normal.color", "hover.color", "text.font", "text.size", "text.color")],
  "options.group.*": under_("options.groups[]", "title_key", "tab", "column", "items", "id"),
  "save.slots": [...under_("save_slots", "thumbnail", "layout", "back_button", "grid.columns", "grid.rows", "grid.gap_x", "grid.gap_y"), ...under_("save_slots.card", "background", "opacity", "image", "border", "title_style.size")],
  "save.pages": [...under_("save_slots.pages", "enabled", "manual_pages", "include", "show_page_labels"), ...under_("save_slots.pages.page_arrows", "variant", "normal.color", "hover.color", "text.size", "text.color"), "strings.menu.empty_slot"],
  "save.thumbnail": under_("save_slots.card.thumb", "width", "height", "fit", "frame_image", "frame_slice"),
  "help.tabs": ["help[].title", ...under_("help.tabs", "orientation", "gap", "position"), ...under_("help.tabs.style", "variant", "normal.color", "hover.color", "text.font", "text.size", "text.color")],
  "help.heading": ["strings.menu.help"],
  "help.back": ["strings.menu.back"],
  "help.rows": ["help[].rows[].keys", "help[].rows[].action", ...under_("help.row", "key_style.size", "key_style.color", "action_style.size", "action_style.color", "gap", "rule")],
  "extras.tabs": ["extras_order", ...under_("extras.tabs", "orientation", "gap", "position"), ...under_("extras.tabs.style", "variant", "normal.color", "hover.color", "text.font", "text.size", "text.color")],
  "extras.divider": under_("extras.divider", "image", "width", "opacity"),
  "extras.jukebox": [...under_("jukebox.tracks[]", "title", "asset", "requires_achievement"), ...under_("extras.jukebox.transport_style", "normal.color", "hover.color", "text.color"), ...under_("extras.jukebox.progress", "track_color", "fill_color", "knob_color"), "extras.jukebox.now_playing_style.size", "extras.jukebox.now_playing_style.color"],
  "extras.achievements": ["achievements[].title", "achievements[].description", "achievements[].condition", ...under_("extras.achievements.grid", "columns", "rows", "gap_x", "gap_y"), ...under_("extras.achievements.card", "background", "opacity", "image", "border", "title_style.size")],
  "extras.credits": [...under_("extras.credits.heading_style", "font", "size", "color"), ...under_("extras.credits.body_style", "font", "size", "color"), ...under_("extras.credits", "auto_scroll", "scroll_speed", "asset_credits"), "credits[].title", "credits[].sections[].heading", "credits[].sections[].body"],
};

const mainIndex = new Map<string, number>();
for (const list of Object.values(MAIN_SETTINGS)) list.forEach((key, index) => mainIndex.set(key, index));
for (const entry of ALL) {
  const index = mainIndex.get(entry.join ?? entry.path) ?? mainIndex.get(entry.path);
  if (index !== undefined) entry.top = index;
}

// ---------------------------------------------------------------------------
// Lookup
// ---------------------------------------------------------------------------

export const SETTINGS: readonly Setting[] = ALL;

const byPath = new Map(SETTINGS.map((entry) => [`${entry.file}:${entry.path}`, entry]));

/** `title.decorations[2].image` -> `title.decorations[].image`. */
export function settingPattern(path: string): string {
  return path
    .replace(/\[\d*\]/g, "[]")
    .replace(/^((?:captions|inserts)\.styles)\.[^.[]+/, "$1.*");
}

export function settingFor(path: string, file: Setting["file"] = "theme"): Setting | undefined {
  return byPath.get(`${file}:${settingPattern(path)}`);
}

export function mainSettings(owner: string): Setting[] {
  return SETTINGS.filter((entry) => entry.owner === owner && entry.top !== undefined).sort((a, b) => a.top! - b.top!);
}

/** Stored value -> number on the control. */
export function shownValue(show: SettingShow | undefined, stored: number): number {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  if (show === "percent") return round(stored * 100);
  if (show === "see_through") return round((1 - stored) * 100);
  if (show === "seconds") return round(stored / 1000);
  return stored;
}

/** Number on the control -> stored value. */
export function storedValue(show: SettingShow | undefined, shown: number): number {
  const round = (value: number) => Math.round(value * 100000) / 100000;
  if (show === "percent") return round(shown / 100);
  if (show === "see_through") return round(1 - shown / 100);
  if (show === "seconds") return Math.round(shown * 1000);
  return shown;
}

/** The built-in player setting `id` (e.g. `skip.unread`) in words, as the settings-screen group list shows it. */
export function builtInSettingName(id: string, ru: boolean): string {
  const options = SETTINGS.find((setting) => setting.path === "options.groups[].items")?.options as
    | Record<string, { en: string; ru: string }>
    | undefined;
  const label = options?.[id];
  return label ? (ru ? label.ru : label.en) : id;
}
