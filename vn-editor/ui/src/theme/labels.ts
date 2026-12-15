import { getLocale } from "../i18n";

const enWords: Record<string, string> = {
  action: "Action", achievements: "Achievements", align: "Align", anchor: "Anchor", auto: "Auto", jukebox: "Jukebox", jukebox_loop: "Loop", jukebox_next: "Next", jukebox_now_playing: "Now playing", jukebox_play: "Play", jukebox_prev: "Prev", jukebox_stop: "Stop",
  auto_advance: "Auto-advance", auto_delay: "Auto delay", auto_delay_unit: "Auto delay unit",
  back: "Back", background: "Background", background_color: "Background colour",
  background_images: "Background images", background_opacity: "Background opacity",
  backlog: "Backlog", base_height: "Base height", base_width: "Base width", border: "Border",
  bottom: "Bottom", box: "Box", button: "Button", button_gap: "Button gap",
  button_layout: "Button layout", button_position: "Button position", button_width: "Button width",
  buttons: "Buttons", checkbox: "Checkbox", choices: "Choices", click: "Click", color: "Colour",
  columns: "Columns", continue: "Continue", continue_indicator: "Continue indicator",
  decimal_separator: "Decimal separator", dialogue: "Dialogue", empty_slot: "Empty slot",
  enabled: "Enabled", end: "End", fill_color: "Fill colour", font: "Font", fonts: "Fonts",
  gap: "Gap", heading: "Heading", headings: "Headings", height: "Height", hint: "Hint",
  hints: "Hints", show_hotspots: "Show hotspots", hover: "Hover", icon: "Icon", image: "Image", knob_color: "Knob colour",
  knob_image: "Knob image", knob_size: "Knob size", label: "Label", layout: "Layout",
  left: "Left", letterbox_color: "Letterbox colour", line_spacing: "Line spacing", load: "Load",
  load_game: "Load game", loaded_quick_save: "Loaded quick save", logo: "Logo", margin: "Margin",
  margin_left: "Left margin", margin_right: "Right margin", max_width: "Max width", menu: "Menu",
  menus: "Menus", music: "Music", music_volume: "Music volume", name: "Name", new_game: "New game",
  no_saved_game: "No saved game", normal: "Normal", nothing_to_load: "Nothing to load",
  off_color: "Off colour", off_image: "Off image", offset: "Offset", on_color: "On colour",
  on_image: "On image", opacity: "Opacity", padding: "Padding", pause: "Pause", plate: "Plate",
  position: "Position", pressed: "Pressed", quick: "Quick", quick_bar: "Quick bar",
  achievement: "Achievement unlocked", quick_saved: "Quick saved", fullscreen: "Fullscreen", fullscreen_web_hint: "Fullscreen web hint", screenshot_downloaded: "Screenshot downloaded", screenshot_failed: "Screenshot failed", screenshot_saved: "Screenshot saved", windowed: "Windowed", quickload: "Quick load", quicksave: "Quick save", quit: "Quit",
  resume: "Resume", right: "Right", save: "Save", save_game: "Save game", save_slots: "Save slots",
  saved_slot: "Saved slot", scale: "Scale", scaling: "Scaling", scene_fade_ms: "Scene fade (ms)",
  screen: "Screen", settings: "Settings", show: "Show", size: "Size", skip: "Skip",
  skip_unread: "Skip unread", reduce_motion: "Reduce motion", slice: "Slice", slider: "Slider", sound_volume: "Sound volume",
  sounds: "Sounds", strings: "Strings", subtitle: "Subtitle", subtitle_text: "Subtitle text",
  instant: "Instant", text: "Text", text_speed: "Text speed", text_speed_unit: "Text speed unit", the_end: "The End",
  theme_version: "Theme version", thumbnail: "Thumbnail", title: "Title", title_text: "Title text",
  toasts: "Toasts", top: "Top", track_color: "Track colour", track_height: "Track height",
  transitions: "Transitions", typewriter_sound: "Typewriter sound", ui: "UI", width: "Width",
  window_title: "Window title", x: "X", y: "Y",
  native: "Native", stretch: "Stretch", fit: "Fit", center: "Center",
  vertical: "Vertical", horizontal: "Horizontal", box_bottom: "Box bottom",
  screen_bottom: "Screen bottom", small: "Small", large: "Large", list: "List", grid: "Grid",
  off: "Off",
};

const ruWords: Record<keyof typeof enWords, string> = {
  action: "Действие", achievements: "Достижения", align: "Выравнивание", anchor: "Привязка", auto: "Авто", jukebox: "Музыка", jukebox_loop: "Повтор", jukebox_next: "Вперёд", jukebox_now_playing: "Сейчас играет", jukebox_play: "Играть", jukebox_prev: "Назад", jukebox_stop: "Стоп",
  auto_advance: "Автопродолжение", auto_delay: "Задержка автопродолжения",
  auto_delay_unit: "Единица задержки", back: "Назад", background: "Фон",
  background_color: "Цвет фона", background_images: "Фоновые изображения",
  background_opacity: "Прозрачность фона", backlog: "История", base_height: "Базовая высота",
  base_width: "Базовая ширина", border: "Рамка", bottom: "Низ", box: "Плашка", button: "Кнопка",
  button_gap: "Расстояние между кнопками", button_layout: "Раскладка кнопок",
  button_position: "Позиция кнопок", button_width: "Ширина кнопки", buttons: "Кнопки",
  checkbox: "Флажок", choices: "Выборы", click: "Щелчок", color: "Цвет", columns: "Столбцы",
  continue: "Продолжить", continue_indicator: "Индикатор продолжения",
  decimal_separator: "Десятичный разделитель", dialogue: "Диалог", empty_slot: "Пустой слот",
  enabled: "Включено", end: "Конец", fill_color: "Цвет заполнения", font: "Шрифт",
  fonts: "Шрифты", gap: "Промежуток", heading: "Заголовок", headings: "Заголовки",
  height: "Высота", hint: "Подсказка", hints: "Подсказки", show_hotspots: "Показать точки", hover: "Наведение", icon: "Значок",
  image: "Изображение", knob_color: "Цвет ручки", knob_image: "Изображение ручки",
  knob_size: "Размер ручки", label: "Подпись", layout: "Раскладка", left: "Слева",
  letterbox_color: "Цвет полос", line_spacing: "Межстрочный интервал", load: "Загрузить",
  load_game: "Загрузка игры", loaded_quick_save: "Быстрое сохранение загружено",
  logo: "Логотип", margin: "Отступ", margin_left: "Отступ слева", margin_right: "Отступ справа",
  max_width: "Макс. ширина", menu: "Меню", menus: "Меню", music: "Музыка",
  music_volume: "Громкость музыки", name: "Имя", new_game: "Новая игра",
  no_saved_game: "Сохранений нет", normal: "Обычное", nothing_to_load: "Нечего загружать",
  off_color: "Цвет выкл.", off_image: "Изображение выкл.", offset: "Смещение",
  on_color: "Цвет вкл.", on_image: "Изображение вкл.", opacity: "Прозрачность",
  padding: "Отступы", pause: "Пауза", plate: "Плашка", position: "Позиция", pressed: "Нажато",
  achievement: "Достижение получено", quick: "Быстрые", quick_bar: "Быстрая панель", quick_saved: "Быстро сохранено", fullscreen: "Полный экран", fullscreen_web_hint: "Подсказка Fullscreen в вебе", screenshot_downloaded: "Скриншот загружен", screenshot_failed: "Не удалось сделать скриншот", screenshot_saved: "Скриншот сохранён", windowed: "Оконный режим",
  quickload: "Быстрая загрузка", quicksave: "Быстрое сохранение", quit: "Выход",
  resume: "Продолжить", right: "Справа", save: "Сохранить", save_game: "Сохранение игры",
  save_slots: "Слоты сохранений", saved_slot: "Сохранено в слот", scale: "Масштаб",
  scaling: "Масштабирование", scene_fade_ms: "Затухание сцены (мс)", screen: "Экран",
  settings: "Настройки", show: "Показывать", size: "Размер", skip: "Пропуск",
  skip_unread: "Пропускать непрочитанное", reduce_motion: "Уменьшить движение", slice: "Разрез", slider: "Ползунок",
  sound_volume: "Громкость звука", sounds: "Звуки", strings: "Тексты", subtitle: "Подзаголовок",
  subtitle_text: "Текст подзаголовка", instant: "Мгновенно", text: "Текст", text_speed: "Скорость текста",
  text_speed_unit: "Единица скорости", the_end: "Конец", theme_version: "Версия темы",
  thumbnail: "Миниатюра", title: "Заголовок", title_text: "Текст заголовка",
  toasts: "Уведомления", top: "Верх", track_color: "Цвет дорожки",
  track_height: "Высота дорожки", transitions: "Переходы",
  typewriter_sound: "Звук печатной машинки", ui: "Интерфейс", width: "Ширина",
  window_title: "Заголовок окна", x: "X", y: "Y",
  native: "Нативный", stretch: "Растянуть", fit: "Вписать", center: "По центру",
  vertical: "Вертикально", horizontal: "Горизонтально", box_bottom: "Низ плашки",
  screen_bottom: "Низ экрана", small: "Маленький", large: "Большой", list: "Список",
  grid: "Сетка", off: "Выкл.",
};

function prettify(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (character) => character.toUpperCase());
}

export function themeWord(key: string): string {
  const table = getLocale() === "ru" ? ruWords : enWords;
  const value = table[key as keyof typeof enWords];
  return value ?? prettify(key);
}

export function themePathLabel(path: string): string {
  const key = path.split(".").pop() ?? path;
  return themeWord(key);
}
