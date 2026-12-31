import type { Issue } from "../gen/Issue";
import type { FixTarget } from "../gen/FixTarget";
import type { FixTargetKind } from "../gen/FixTargetKind";
import type { Severity } from "../gen/Severity";
import { tp, type Locale } from "../i18n";
import { builtInSettingName } from "../theme/settingsCatalog";

export type PlainLocale = Locale;

export interface PresentedError {
  severity: Severity;
  code: string;
  message: string;
  action?: { label: string; target: FixTarget };
  details: {
    code: string;
    path?: string;
    raw?: string;
    line?: number;
    column?: number;
  };
}

export interface AppError {
  code: string;
  params?: Record<string, string>;
  target?: FixTarget;
  raw?: string;
  details?: string;
  path?: string;
  line?: number;
  column?: number;
  message?: string;
  severity?: Severity;
}

interface Template {
  en: string;
  ru: string;
}

const MESSAGES: Record<string, Template> = {};

function add(code: string, en: string, ru: string): void {
  MESSAGES[code] = { en, ru };
}

function addMany(codes: string[], en: string, ru: string): void {
  for (const code of codes) add(code, en, ru);
}

function addFamily(
  kind: string,
  baseEn: string,
  baseRu: string,
  reasons: Array<[string, string, string]>,
): void {
  add(kind, baseEn, baseRu);
  for (const [reason, en, ru] of reasons) add(`${kind}.${reason}`, en, ru);
}

// --- Story and project validation ---------------------------------------
add("missing_start_scene", "The start scene is missing. Choose an existing scene as the start scene in Project.", "Стартовая сцена не найдена. Выберите существующую сцену как стартовую в разделе «Проект».");
addFamily("invalid_id", "An ID is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID. Используйте строчные буквы, цифры и подчёркивания.", [
  ["start_scene", "The start scene ID “{id}” is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID стартовой сцены «{id}». Используйте строчные буквы, цифры и подчёркивания."],
  ["scene_id", "The scene ID “{id}” is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID сцены «{id}». Используйте строчные буквы, цифры и подчёркивания."],
  ["character_id", "The character ID “{id}” is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID персонажа «{id}». Используйте строчные буквы, цифры и подчёркивания."],
  ["variable_id", "The variable ID “{id}” is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID переменной «{id}». Используйте строчные буквы, цифры и подчёркивания."],
  ["step_id", "A step ID “{id}” is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID шага «{id}». Используйте строчные буквы, цифры и подчёркивания."],
]);
add("invalid_game_id", "The save ID “{id}” is invalid or reserved. Choose another save ID in Project.", "ID сохранения «{id}» недопустим или зарезервирован. Выберите другой ID сохранения в разделе «Проект».");
add("duplicate_id", "The ID “{id}” is used more than once. Give each item a unique ID.", "ID «{id}» используется несколько раз. Дайте каждому элементу уникальный ID.");
add("empty_scene", "This scene is empty.", "Сцена пустая.");
add("asset_missing_licence", "Some files in the game have no licence.", "У некоторых файлов в игре не указана лицензия.");
add("unreachable_scene", "Scene “{scene}” can’t be reached from the start. Add a choice or jump that leads to it.", "Сцену «{scene}» нельзя достичь из стартовой. Добавьте выбор или переход, который ведёт к ней.");
addFamily("dead_end", "This path ends without an ending. Add a jump, choice or ending step.", "Этот путь заканчивается без финала. Добавьте переход, выбор или шаг «Конец».", [
  ["no_options", "A choice has no answers. Add at least one answer.", "У выбора нет ответов. Добавьте хотя бы один ответ."],
  ["only_conditional", "Only conditional answers are available, so the story may stop. Add an answer without a condition as a fallback.", "Есть только условные ответы, поэтому история может остановиться. Добавьте ответ без условия как запасной."],
  ["missing_target", "A jump points to missing scene “{target}”. Choose an existing scene.", "Переход указывает на несуществующую сцену «{target}». Выберите существующую сцену."],
  ["unset_target", "Choose which scene this goes to.", "Выберите, в какую сцену ведёт переход."],
  ["steps_after_jump", "Steps after an unconditional jump never run. Remove them or make the jump conditional.", "Шаги после безусловного перехода никогда не выполняются. Удалите их или сделайте переход условным."],
]);
addFamily("cycle", "This path loops forever without dialogue or a choice. Add a dialogue line or a choice to break the loop.", "Этот путь зациклен без диалога или выбора. Добавьте реплику или выбор, чтобы разорвать цикл.", [
  ["runtime_stuck", "The story got stuck in scene “{scene}” because it loops without dialogue or a choice. Add a dialogue line or a choice to that scene.", "История застряла в сцене «{scene}»: она зациклена без диалога или выбора. Добавьте в эту сцену реплику или выбор."],
]);
addFamily("missing_asset", "A needed image or sound is missing from the project. Import it or choose another one.", "В проекте не хватает нужного изображения или звука. Импортируйте его или выберите другой.", [
  ["runtime_warning", "The preview reported a warning. Check the details below and try the preview again.", "Превью сообщило о предупреждении. Проверьте подробности ниже и повторите превью."],
  ["runtime_image_failed", "An image in the game couldn’t be loaded, so it is missing from the preview. Import it again or choose another image.", "Изображение в игре не удалось загрузить, поэтому его нет в превью. Импортируйте его заново или выберите другое изображение."],
  ["runtime_audio_missing", "Audio can’t play in this preview because the system has no OGG decoder or audio output. The preview continues without sound.", "Звук в превью не воспроизводится: в системе нет декодера OGG или аудиовыхода. Превью продолжает работать без звука."],
]);
add("invalid_asset_path", "A file path is invalid. Choose a file from the project.", "Некорректный путь к файлу. Выберите файл из проекта.");
addFamily("unknown_character", "A character used here isn’t defined. Choose an existing character.", "Персонаж, указанный здесь, не определён. Выберите существующего персонажа.", [
  ["insert_character", "An insert uses a character that isn’t defined. Choose an existing character.", "Вставка использует неопределённого персонажа. Выберите существующего персонажа."],
]);
addFamily("unknown_expression", "A character expression used here isn’t defined. Choose an existing expression.", "Эмоция персонажа, указанная здесь, не определена. Выберите существующую эмоцию.", [
  ["talk", "A talk animation uses an expression that isn’t defined. Choose an existing expression or create it.", "Анимация речи использует неопределённую эмоцию. Выберите существующую эмоцию или создайте её."],
  ["insert_expression", "An insert uses a character expression that isn’t defined. Choose an existing expression.", "Вставка использует неопределённую эмоцию персонажа. Выберите существующую эмоцию."],
]);
addFamily("unknown_variable", "Variable “{variable}” is used here, but it isn’t defined. Choose an existing variable or create it.", "Здесь используется переменная «{variable}», которой нет. Выберите существующую переменную или создайте её.", [
  ["unset", "No variable is chosen here. Choose a variable or make a new one.", "Здесь не выбрана переменная. Выберите переменную или создайте новую."],
]);
addFamily("variable_name", "A variable has an invalid name. Give it a name from 1 to 60 characters.", "У переменной недопустимое имя. Укажите имя длиной от 1 до 60 символов.", [
  ["empty", "The variable “{variable}” has an empty name. Give it a name or remove the name.", "У переменной «{variable}» пустое имя. Укажите имя или уберите его."],
  ["too_long", "The name of variable “{variable}” is too long ({length} characters; limit {max}). Shorten it.", "Имя переменной «{variable}» слишком длинное ({length} символов; предел {max}). Сократите его."],
  ["duplicate", "The name “{name}” is used for more than one variable. Give each variable a unique name.", "Имя «{name}» используется у нескольких переменных. Дайте каждой переменной уникальное имя."],
]);
addFamily("type_mismatch", "A value has the wrong type for its variable. Choose a value that matches the variable type.", "Значение не подходит по типу к переменной. Выберите значение нужного типа.", [
  ["default", "The default value of variable “{variable}” has the wrong type. Change it to match the variable type.", "Значение по умолчанию переменной «{variable}» не того типа. Измените его под тип переменной."],
  ["bool_ordering", "Variable “{variable}” is yes/no and can only be compared with “is” or “is not”.", "Переменная «{variable}» имеет тип «да/нет», с ней можно использовать только «равно» или «не равно»."],
  ["value", "Variable “{variable}” expects {expected}, but got {actual}. Choose a matching value.", "Переменная «{variable}» ожидает {expected}, но получено {actual}. Выберите подходящее значение."],
  ["camera_zoom", "Camera zoom {actual} is outside 1–8. Choose a zoom between 1 and 8.", "Масштаб камеры {actual} вне диапазона 1–8. Выберите масштаб от 1 до 8."],
  ["camera_focus", "Camera focus {actual} is outside 0–1. Move the focus back into the frame.", "Фокус камеры {actual} вне диапазона 0–1. Верните фокус в кадр."],
  ["camera_focus_clamped", "Camera focus {actual} may be clamped at zoom {zoom}. Move it closer to the centre.", "Фокус камеры {actual} может быть ограничен при масштабе {zoom}. Сместите его ближе к центру."],
  ["shake_strength", "Camera shake strength {actual} is outside 0–1. Choose a value between 0 and 1.", "Сила тряски камеры {actual} вне диапазона 0–1. Выберите значение от 0 до 1."],
  ["shake_duration", "Camera shake duration is {actual} ms, so it won’t be visible. Increase the duration.", "Длительность тряски камеры {actual} мс, поэтому её не будет видно. Увеличьте длительность."],
]);
add("unrenderable_characters", "{font_name} can’t show {letters}{place}. Replace the {sign} or choose another font.", "{font_name} не может показать {letters}{place}. Замените {sign} или выберите другой шрифт.");
// The validator no longer emits the base missing_credits (#34vvptaa:
// asset_missing_licence names the used files). The base text stays because
// the code stays in ISSUE_CODE_MANIFEST for its reasons.
addFamily("missing_credits", "Some credit entries need fixing. Check the author and licence of the files in the Library.", "Некоторые записи об авторах нужно поправить. Проверьте автора и лицензию у файлов в Библиотеке.", [
  ["author", "“{name}” is {licence} but has no author. Add the author.", "У «{name}» лицензия {licence}, но не указан автор. Укажите автора."],
  ["licence_text", "“{name}” has an Other licence with no terms. Describe them.", "У «{name}» лицензия «Другая», но не описаны условия. Опишите их."],
  ["unknown_asset", "There is a credit entry for “{name}”, but the project has no such file.", "Есть запись об авторе для «{name}», но такого файла в проекте нет."],
]);

// --- Animations ---------------------------------------------------------
addFamily("animation_invalid", "The animation file is invalid. Re-import it or check its settings.", "Файл анимации некорректен. Импортируйте его заново или проверьте настройки.", [
  ["parse", "The animation file can’t be read. Re-import the animation or fix the file.", "Файл анимации не удалось прочитать. Импортируйте анимацию заново или исправьте файл."],
  ["path", "The animation file has the wrong name or location. Re-import it so it sits with the project images.", "У файла анимации неправильное имя или расположение. Импортируйте его заново рядом с изображениями проекта."],
  ["version", "The animation uses an unsupported version. Re-import it or update VN-Maker.", "Анимация использует неподдерживаемую версию. Импортируйте её заново или обновите VN-Maker."],
  ["scale", "Animation scale {actual} must be between 0.25 and 1. Choose a value in that range.", "Масштаб анимации {actual} должен быть от 0.25 до 1. Выберите значение из этого диапазона."],
  ["source_path", "An animation frame refers to a file outside the project images. Move the file next to the animation or re-import it.", "Кадр анимации ссылается на файл вне изображений проекта. Переместите файл рядом с анимацией или импортируйте её заново."],
  ["fps", "Animation FPS {actual} must be between 1 and 60. Choose an FPS in that range.", "Частота кадров анимации {actual} должна быть от 1 до 60. Выберите значение из этого диапазона."],
  ["collision", "The animation has the same name as a static image. Rename one of them.", "Анимация совпадает по имени со статическим изображением. Переименуйте один из них."],
  ["missing_animation", "The animation file is missing from the project. Re-import the animation.", "Файл анимации отсутствует в проекте. Импортируйте анимацию заново."],
  ["not_animation", "This file isn’t an animation. Import it as an animation or choose another file.", "Этот файл не анимация. Импортируйте его как анимацию или выберите другой файл."],
  ["missing_sidecar", "The animation file can’t be read. Re-import the animation.", "Файл анимации не удалось прочитать. Импортируйте анимацию заново."],
]);
addFamily("animation_frames", "The animation frames are invalid. Check the frame count, size and timing.", "Кадры анимации некорректны. Проверьте количество, размер и тайминги кадров.", [
  ["empty_frames", "The animation frame sequence is empty. Add frames and re-import.", "Последовательность кадров анимации пуста. Добавьте кадры и импортируйте заново."],
  ["frame_count", "The animation has {frames}; allowed is 1 to 512. Reduce the frame count.", "У анимации {frames}; допустимо от 1 до 512. Уменьшите количество кадров."],
  ["frame_count_warning", "The animation has {frames} (more than 128); export may be large. Consider fewer frames.", "У анимации {frames} (больше 128); экспорт может быть большим. Рассмотрите меньше кадров."],
  ["frame_size", "An animation frame becomes {scaled} after scaling; the maximum is 2048. Reduce the scale or frame size.", "Кадр анимации после масштабирования становится {scaled}; максимум 2048. Уменьшите масштаб или размер кадра."],
  ["frame_size_mismatch", "Animation frames have different sizes. Make all frames the same size.", "Кадры анимации разного размера. Сделайте все кадры одинакового размера."],
  ["delays_length", "The animation has {actual} delays for a different number of frames. Fix the per-frame delays.", "У анимации {actual} задержек — число не совпадает с кадрами. Исправьте задержки по кадрам."],
  ["delays_empty", "The animation delays list is empty. Remove it or add delays.", "Список задержек анимации пуст. Уберите его или добавьте задержки."],
  ["delay_range", "An animation frame delay {actual} ms must be between 10 and 10000. Choose a delay in that range.", "Задержка кадра анимации {actual} мс должна быть от 10 до 10000. Выберите значение из этого диапазона."],
  ["loop_start", "Animation loop start {actual} is outside the frames. Choose an existing frame.", "Начальный кадр цикла {actual} вне диапазона кадров. Выберите существующий кадр."],
  ["rest_frame", "Animation rest frame {actual} is outside the frames. Choose an existing frame.", "Кадр покоя {actual} вне диапазона кадров. Выберите существующий кадр."],
  ["unreadable_frame", "An animation frame can’t be read as an image. Re-import the animation or replace the frame.", "Кадр анимации не читается как изображение. Импортируйте анимацию заново или замените кадр."],
  ["budget", "Scene “{scene}” keeps too much animation loaded at once. Use a smaller scale or fewer frames.", "Сцена «{scene}» держит в памяти слишком много анимации. Используйте меньший масштаб или меньше кадров."],
]);
addMany(["animated_gif_raw", "animated_gif_raw.raw_gif"], "This is an animated GIF. Import it as an animation so it plays correctly.", "Это анимированный GIF. Импортируйте его как анимацию, чтобы он воспроизводился правильно.");

// --- Screens content ----------------------------------------------------
addFamily("screens_invalid", "Screens content has a problem. Check the highlighted item and fix it.", "В содержимом экранов есть проблема. Проверьте выделенный элемент и исправьте его.", [
  ["version", "Screens content is from a newer version of VN-Maker. Update VN-Maker or restore an older copy.", "Содержимое экранов создано в более новой версии VN-Maker. Обновите VN-Maker или восстановите старую копию."],
  ["invalid_id", "A screen item has an invalid ID. Use lowercase letters, digits and underscores.", "У элемента экрана некорректный ID. Используйте строчные буквы, цифры и подчёркивания."],
  ["duplicate_id", "Two screen items use the same ID “{id}”. Give each item a unique ID.", "Два элемента экрана используют один ID «{id}». Дайте каждому элементу уникальный ID."],
  ["empty_text", "A text field in Screens is empty. Fill it in or remove the item.", "Текстовое поле в содержимом экранов пустое. Заполните его или уберите элемент."],
  ["text_too_long", "A text in Screens is too long. Shorten it.", "Текст в содержимом экранов слишком длинный. Сократите его."],
  ["invalid_path", "A file path in Screens is invalid. Choose a file from the project.", "Путь к файлу в содержимом экранов некорректен. Выберите файл из проекта."],
  ["missing_asset", "An image or sound used by Screens is missing. Choose another file or import it.", "Изображение или звук, используемый в экранах, отсутствует. Выберите другой файл или импортируйте его."],
  ["unknown_variable", "A condition uses variable “{variable}”, which isn’t defined. Choose an existing variable.", "Условие использует переменную «{variable}», которой нет. Выберите существующую переменную."],
  ["bool_ordering", "Variable “{variable}” is yes/no and can only use “is” or “is not”. Change the comparison.", "Переменная «{variable}» имеет тип «да/нет», можно использовать только «равно» или «не равно». Измените сравнение."],
  ["value_type", "A condition value has the wrong type for variable “{variable}”. Choose a matching value.", "Значение условия не того типа для переменной «{variable}». Выберите подходящее значение."],
  ["empty_section", "Section “{id}” has no rows or blocks. Add content or remove the section.", "Раздел «{id}» не содержит строк или блоков. Добавьте содержимое или уберите раздел."],
  ["unlocks_immediately", "Achievement “{id}” has no unlock condition, so it unlocks immediately. Add a condition so players have to earn it.", "У достижения «{id}» нет условия, поэтому оно открывается сразу. Добавьте условие, чтобы игроки его заслужили."],
  ["unknown_achievement", "A music track unlocks by an achievement that doesn’t exist. Choose an existing achievement.", "Трек открывается достижением, которого нет. Выберите существующее достижение."],
  ["unknown_extra", "The Extras order names a section that doesn’t exist. Choose Jukebox, Achievements or Credits.", "Порядок «Дополнительно» называет несуществующий раздел. Выберите музыку, достижения или титры."],
  ["range", "A number in Screens is outside the allowed range. Choose a value within the range.", "Число в содержимом экранов вне допустимого диапазона. Выберите значение из диапазона."],
]);

// --- Scene effects and inserts -----------------------------------------
addFamily("scene_effect_value", "A scene effect value is invalid. Set it within the allowed range.", "Значение эффекта сцены некорректно. Установите его в допустимом диапазоне.", [
  ["blur", "Scene blur {value} is outside 0–24. Choose a value between 0 and 24.", "Размытие сцены {value} вне диапазона 0–24. Выберите значение от 0 до 24."],
  ["dim", "Scene dimming {value} is outside 0–1. Choose a value between 0 and 1.", "Затемнение сцены {value} вне диапазона 0–1. Выберите значение от 0 до 1."],
  ["tint", "Scene tint colour “{value}” isn’t valid. Use a colour like #rrggbb.", "Цвет тонирования сцены «{value}» некорректен. Используйте цвет вида #rrggbb."],
  ["tint_strength", "Tint strength {value} is outside 0–1. Choose a value between 0 and 1.", "Сила тонирования {value} вне диапазона 0–1. Выберите значение от 0 до 1."],
  ["desaturate", "Desaturation {value} is outside 0–1. Choose a value between 0 and 1.", "Обесцвечивание {value} вне диапазона 0–1. Выберите значение от 0 до 1."],
  ["duration", "Effect duration {value} ms is outside 0–5000. Choose a duration between 0 and 5000 ms.", "Длительность эффекта {value} мс вне диапазона 0–5000. Выберите длительность от 0 до 5000 мс."],
]);
addMany(["insert_invalid_id", "insert_invalid_id.insert_id"], "The insert ID is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID вставки. Используйте строчные буквы, цифры и подчёркивания.");
addMany(["insert_missing_asset", "insert_missing_asset.missing_asset"], "An insert uses an image that isn’t in the project. Choose another image or import it.", "Вставка использует изображение, которого нет в проекте. Выберите другое изображение или импортируйте его.");
addMany(["insert_invalid_asset_path", "insert_invalid_asset_path.invalid_path"], "An insert image path is invalid. Choose an image from the project.", "Путь к изображению вставки некорректен. Выберите изображение из проекта.");
addMany(["insert_unknown_style", "insert_unknown_style.unknown_style"], "An insert uses style “{style}”, which isn’t defined in the theme. Choose an existing style.", "Вставка использует стиль «{style}», которого нет в теме. Выберите существующий стиль.");
const insertTransitionReasons: Array<[string, string, string]> = [
  ["kind", "This transition type isn’t allowed here. Choose another transition.", "Этот тип перехода здесь недопустим. Выберите другой переход."],
  ["duration", "Transition duration must be between 0 and 5000 ms. Choose a duration in that range.", "Длительность перехода должна быть от 0 до 5000 мс. Выберите длительность из этого диапазона."],
  ["wait", "Waiting is only allowed on element transitions. Remove the wait or change the transition.", "Ожидание доступно только для переходов элементов. Уберите ожидание или измените переход."],
  ["scale", "Transition scale must be between 0.1 and 4 on zoom transitions. Choose a scale in that range.", "Масштаб перехода должен быть от 0.1 до 4 для переходов приближения. Выберите масштаб из этого диапазона."],
  ["phase", "Transition phase is only allowed on full-frame fade transitions. Remove it or choose a fade.", "Фаза перехода доступна только для полноэкранного затухания. Уберите её или выберите затухание."],
  ["color", "Transition colour must be a colour like #rrggbb. Choose a valid colour.", "Цвет перехода должен быть цветом вида #rrggbb. Выберите корректный цвет."],
  ["direction", "Transition direction isn’t valid for this transition type. Choose another direction.", "Направление перехода не подходит к этому типу. Выберите другое направление."],
  ["continue_transition", "A transition on an answer that continues here is ignored. Remove it.", "Переход у ответа, который продолжает здесь, не используется. Уберите его."],
];
addFamily("insert_value", "An insert setting is invalid. Check its position, size and transition.", "Настройка вставки некорректна. Проверьте положение, размер и переход.", [
  ["asset_and_character", "A character-linked insert can’t also choose its own image. Remove the extra image.", "Вставка, привязанная к персонажу, не может также выбирать своё изображение. Уберите лишнее изображение."],
  ["missing_expression", "A character-linked insert needs an expression. Choose one.", "Вставке, привязанной к персонажу, нужна эмоция. Выберите её."],
  ["position", "Insert position must be between 0 and 1. Move it back into the frame.", "Положение вставки должно быть от 0 до 1. Верните её в кадр."],
  ["width", "Insert width {value} is outside 0.01–1. Choose a width between 0.01 and 1.", "Ширина вставки {value} вне диапазона 0.01–1. Выберите ширину от 0.01 до 1."],
  ["height", "Insert height {value} is outside 0.01–1. Choose a height between 0.01 and 1.", "Высота вставки {value} вне диапазона 0.01–1. Выберите высоту от 0.01 до 1."],
  ...insertTransitionReasons.filter(([reason]) => reason !== "wait" && reason !== "continue_transition"),
]);
addMany(["insert_empty_show", "insert_empty_show.empty_show"], "An insert has no image. Choose an image or link a character expression.", "У вставки нет изображения. Выберите изображение или привяжите эмоцию персонажа.");
addMany(["caption_unknown_style", "caption_unknown_style.unknown_style"], "The caption uses style “{style}”, which isn’t defined in the theme. Choose an existing style.", "Субтитр использует стиль «{style}», которого нет в теме. Выберите существующий стиль.");
addMany(["caption_style_ignored", "caption_style_ignored.ignored"], "A caption style is set on a dialogue line, where it’s ignored. Remove it or switch the line to a caption.", "Стиль субтитра задан у реплики диалога и игнорируется. Уберите его или сделайте строку субтитром.");
addMany(["caption_speaker_forbidden", "caption_speaker_forbidden.caption_speaker"], "A caption line can’t have a speaker. Remove the speaker or use a dialogue line.", "У субтитра не может быть говорящего. Уберите говорящего или используйте реплику диалога.");
add("character_placement.x", "“{character}” can’t be placed at horizontal position {value} because it’s outside the stage. Choose a position between {min} and {max}.", "Персонажа «{character}» нельзя поставить по горизонтали в положение {value}: это вне сцены. Выберите положение от {min} до {max}.");
add("character_placement.y", "“{character}” can’t be placed at vertical position {value} because it’s outside the stage. Choose a position between {min} and {max}.", "Персонажа «{character}» нельзя поставить по вертикали в положение {value}: это вне сцены. Выберите положение от {min} до {max}.");
add("character_placement.scale", "“{character}” scale {value} must be between {min} and {max}. Choose a scale in that range.", "Масштаб персонажа «{character}» {value} должен быть от {min} до {max}. Выберите масштаб из этого диапазона.");
addFamily("transition_invalid", "This transition isn’t valid here. Choose another transition or check its settings.", "Этот переход здесь недопустим. Выберите другой переход или проверьте настройки.", insertTransitionReasons);

// --- Hotspots -----------------------------------------------------------
addFamily("hotspot_invalid", "This hotspots step has a problem. Check its views, hotspots and targets.", "В шаге с активными зонами есть проблема. Проверьте виды, зоны и цели.", [
  ["hotspots_and_views", "A hotspots step can use either a single list of hotspots or views, not both. Remove one of them.", "Шаг с активными зонами может использовать либо один список зон, либо виды, но не оба. Уберите лишнее."],
  ["view_count", "A hotspots step needs 1 to 16 views. Add or remove views.", "В шаге с активными зонами должно быть от 1 до 16 видов. Добавьте или уберите виды."],
  ["view_id", "A view ID is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID вида. Используйте строчные буквы, цифры и подчёркивания."],
  ["duplicate_view", "Two views use the same ID. Give each view a unique ID.", "Два вида используют один ID. Дайте каждому виду уникальный ID."],
  ["view_background", "A view background is missing or not a valid image. Choose a background image.", "Фон вида отсутствует или не является корректным изображением. Выберите фон."],
  ["view_camera", "A view camera is outside the allowed zoom or position range. Adjust the camera.", "Камера вида вне допустимого масштаба или положения. Настройте камеру."],
  ["view_nav", "A view arrow points to a missing view or to itself. Choose another view.", "Стрелка вида указывает на отсутствующий вид или на себя. Выберите другой вид."],
  ["hotspot_count", "A view has more than 64 hotspots. Remove some hotspots.", "В виде больше 64 активных зон. Уберите часть зон."],
  ["hotspot_id", "A hotspot ID is invalid. Use lowercase letters, digits and underscores.", "Некорректный ID активной зоны. Используйте строчные буквы, цифры и подчёркивания."],
  ["duplicate_hotspot", "Two hotspots use the same ID. Give each hotspot a unique ID.", "Две активные зоны используют один ID. Дайте каждой зоне уникальный ID."],
  ["area_target_xor", "A hotspot needs either a drawn area or a target, not both. Choose one.", "Активной зоне нужна либо нарисованная область, либо цель, но не оба. Выберите одно."],
  ["rect_bounds", "A hotspot rectangle must be inside the frame with a positive width and height. Redraw it inside the frame.", "Прямоугольник активной зоны должен быть внутри кадра с положительной шириной и высотой. Перерисуйте его в кадре."],
  ["polygon_points", "A hotspot polygon needs 3 to 64 points. Adjust the shape.", "Многоугольнику активной зоны нужно от 3 до 64 точек. Исправьте форму."],
  ["polygon_bounds", "Hotspot polygon points must stay inside the frame. Move them inside the frame.", "Точки многоугольника активной зоны должны быть внутри кадра. Переместите их в кадр."],
  ["polygon_self_intersection", "A hotspot polygon’s edges cross each other. Redraw the shape without crossing edges.", "Стороны многоугольника активной зоны пересекаются. Перерисуйте форму без пересечений."],
  ["unknown_target", "A hotspot points to an object that doesn’t exist. Choose a valid target.", "Активная зона указывает на несуществующий объект. Выберите корректную цель."],
  ["hover_image", "A hotspot hover image is missing or invalid. Choose another image.", "Изображение активной зоны при наведении отсутствует или некорректно. Выберите другое изображение."],
  ["required_goto", "A required hotspot ends the step before it can be completed. Remove the jump or make it optional.", "Обязательная активная зона завершает шаг до выполнения. Уберите переход или сделайте зону необязательной."],
  ["missing_target", "A hotspot jumps to a scene that doesn’t exist. Choose an existing scene.", "Активная зона переходит в несуществующую сцену. Выберите существующую сцену."],
  ["empty_examine", "An examine action has no steps. Add a line or remove the examine action.", "У действия осмотра нет шагов. Добавьте реплику или уберите осмотр."],
  ["examine_step", "This step isn’t allowed in an examine action. Remove it or change the action.", "Этот шаг недопустим в осмотре. Уберите его или измените действие."],
  ["examine_nested", "Interactive steps can’t be nested in an examine action. Remove the nested step.", "Интерактивные шаги нельзя вкладывать в осмотр. Уберите вложенный шаг."],
  ["missing_then", "A hotspot has nowhere to go after it opens. Choose what happens next.", "У активной зоны не задано, что делать после открытия. Выберите следующее действие."],
  ["empty_hotspots", "This hotspots step has no hotspots. Add at least one.", "В шаге с активными зонами нет ни одной зоны. Добавьте хотя бы одну."],
  ["no_required", "Completing all required hotspots needs at least one required hotspot.", "Для завершения всех обязательных зон нужна хотя бы одна обязательная зона."],
  ["conditional_required", "A required hotspot has a condition, so players may get stuck. Remove the condition or make it optional.", "У обязательной активной зоны есть условие, поэтому игроки могут застрять. Уберите условие или сделайте зону необязательной."],
  ["all_conditional", "Every hotspot has a condition, so the step can be skipped. Add an unconditional hotspot.", "У всех активных зон есть условия, поэтому шаг может быть пропущен. Добавьте зону без условия."],
  ["all_hidden", "Every hotspot may be hidden by its conditions. Check the conditions.", "Все активные зоны могут быть скрыты условиями. Проверьте условия."],
  ["tiny_target", "A hotspot is smaller than 24×24 px at 1280×720, so it’s hard to tap. Make it larger.", "Активная зона меньше 24×24 px при 1280×720, поэтому в неё трудно попасть. Увеличьте её."],
  ["overlap", "Hotspots overlap, so the wrong one may be clicked. Move or resize them.", "Активные зоны перекрываются, поэтому можно нажать не ту. Переместите или измените их размер."],
  ["aspect_outside", "A hotspot may be outside the visible frame at 4:3 or 21:9. Move it toward the centre.", "Активная зона может оказаться вне кадра при 4:3 или 21:9. Сместите её к центру."],
]);

// --- Rich text ----------------------------------------------------------
addFamily("rich_text_syntax", "Rich text has a formatting error. Check the braces and closing tags.", "В форматированном тексте ошибка. Проверьте фигурные скобки и закрывающие теги.", [
  ["unmatched_brace", "Rich text has an unmatched opening brace. Check the braces in this text.", "В форматированном тексте не закрыта фигурная скобка. Проверьте скобки в этом тексте."],
  ["tag_count", "This text has too many formatting tags (maximum 256). Remove some tags.", "В тексте слишком много тегов форматирования (максимум 256). Уберите часть тегов."],
  ["invalid_tag", "A formatting tag is malformed. Check the tag syntax.", "Тег форматирования записан неверно. Проверьте синтаксис тега."],
  ["closing_value", "A closing tag has a value. Remove the value from the closing tag.", "У закрывающего тега есть значение. Уберите значение из закрывающего тега."],
  ["unexpected_close", "A closing tag has no matching opening tag. Remove it or add the opening tag.", "У закрывающего тега нет открывающего. Уберите его или добавьте открывающий тег."],
  ["mismatched_close", "A closing tag doesn’t match the open tag. Fix the tag order.", "Закрывающий тег не совпадает с открытым. Исправьте порядок тегов."],
  ["depth", "Formatting tags are nested too deeply (maximum 16). Remove some nesting.", "Теги форматирования вложены слишком глубоко (максимум 16). Уберите часть вложенности."],
  ["nested_motion", "A motion tag is nested inside itself. Use one motion tag at a time.", "Тег движения вложен сам в себя. Используйте по одному тегу движения."],
  ["unclosed", "A formatting tag isn’t closed. Add the closing tag or remove the opening tag.", "Тег форматирования не закрыт. Добавьте закрывающий тег или уберите открывающий."],
]);
addMany(["rich_text_unknown_tag", "rich_text_unknown_tag.unknown_tag"], "Rich text uses a tag that VN-Maker doesn’t know. Check the tag name.", "Форматированный текст использует неизвестный тег. Проверьте имя тега.");
addFamily("rich_text_bad_value", "A rich text tag has an invalid value. Check its value.", "У тега форматированного текста недопустимое значение. Проверьте значение.", [
  ["unexpected_value", "This tag doesn’t take a value. Remove the value.", "Этот тег не принимает значение. Уберите значение."],
  ["invalid_color", "The text colour “{value}” isn’t valid. Use a colour like #rrggbb.", "Цвет текста «{value}» некорректен. Используйте цвет вида #rrggbb."],
  ["invalid_size", "The text size “{value}” isn’t valid. Use a value from 50% to 200%.", "Размер текста «{value}» некорректен. Используйте значение от 50% до 200%."],
  ["invalid_font", "The font name is empty or invalid. Choose a font role or player font choice.", "Имя шрифта пустое или некорректное. Выберите роль шрифта или вариант шрифта игрока."],
  ["unknown_font", "The font “{value}” isn’t defined. Choose a theme font role or player font choice.", "Шрифт «{value}» не определён. Выберите роль шрифта темы или вариант шрифта игрока."],
  ["invalid_wait", "The wait “{value}” isn’t valid. Use 0 to 10 seconds.", "Задержка «{value}» некорректна. Используйте от 0 до 10 секунд."],
  ["invalid_speed", "The speed “{value}” isn’t valid. Use 0.25 to 4.", "Скорость «{value}» некорректна. Используйте от 0.25 до 4."],
  ["invalid_shake", "The shake amount “{value}” isn’t valid. Use 1 to 25.", "Сила тряски «{value}» некорректна. Используйте от 1 до 25."],
  ["invalid_wave", "The wave amount “{value}” isn’t valid. Use 1 to 50.", "Сила волны «{value}» некорректна. Используйте от 1 до 50."],
]);
addMany(["text_control_in_choice", "text_control_in_choice.control_in_choice"], "Choice labels can’t contain timing tags. Remove the timing tag from the answer.", "В подписях ответов нельзя использовать теги задержки. Уберите тег задержки из ответа.");
addFamily("font_fallback", "A font doesn’t cover all the text, so a fallback may be used. Choose a font that covers your text.", "Шрифт покрывает не весь текст, поэтому может использоваться запасной. Выберите шрифт, который покрывает ваш текст.", [
  ["detail", "The full game font wasn’t found, so the game got a small one with fewer letters. Reinstall VN-Maker, then export again.", "Полный шрифт игры не найден, поэтому в игру попал малый, в нём меньше букв. Переустановите VN-Maker и экспортируйте игру ещё раз."],
  ["faux", "A custom font is missing the {style} style, so a simulated style will be used. Choose a font with that style if it matters.", "У пользовательского шрифта нет начертания «{style}», поэтому оно будет сымитировано. Выберите шрифт с таким начертанием, если это важно."],
  ["faux_builtin", "The built-in font is missing the {style} style, so a simulated style will be used. Choose a custom font with that style if it matters.", "У встроенного шрифта нет начертания «{style}», поэтому оно будет сымитировано. Выберите пользовательский шрифт с таким начертанием, если это важно."],
]);

// --- Theme --------------------------------------------------------------
addFamily("theme_value", "A theme value is invalid. Check the highlighted setting.", "Недопустимое значение темы. Проверьте выделенную настройку.", [
  ["range", "This value must be between {min} and {max} (now {value}). Choose a value in that range.", "Значение должно быть от {min} до {max} (сейчас {value}). Выберите значение из этого диапазона."],
  ["color", "The colour “{value}” isn’t valid. Use a colour like #rrggbb.", "Цвет «{value}» некорректен. Используйте цвет вида #rrggbb."],
  ["aspect", "This resolution isn’t 16:9 or 4:3, so scaling may look odd. Choose a standard resolution.", "Это разрешение не 16:9 и не 4:3, поэтому масштабирование может выглядеть странно. Выберите стандартное разрешение."],
  ["too_long", "This text is too long ({length} characters; limit {max}). Shorten it.", "Текст слишком длинный ({length} символов; предел {max}). Сократите его."],
  ["control_chars", "This text contains line breaks or control characters. Remove them.", "Текст содержит переводы строк или управляющие символы. Уберите их."],
  ["empty", "This field can’t be empty. Fill it in.", "Поле не может быть пустым. Заполните его."],
  ["duplicate", "“{value}” is used more than once. Give each item a unique value.", "«{value}» используется несколько раз. Дайте каждому элементу уникальное значение."],
  ["extension", "This file has the wrong type. Use {allowed}.", "У файла неверный тип. Используйте {allowed}."],
  ["count", "Too many entries ({value}; limit {max}). Remove some.", "Слишком много записей ({value}; предел {max}). Уберите часть."],
  ["min", "This value must be at least {min} (now {value}). Increase it.", "Значение должно быть не меньше {min} (сейчас {value}). Увеличьте его."],
  ["enum", "“{value}” isn’t an allowed option. Choose one of: {allowed}.", "«{value}» — недопустимый вариант. Выберите один из: {allowed}."],
  ["not_allowed", "“{value}” isn’t allowed here. Choose one of: {allowed}.", "«{value}» здесь недопустимо. Выберите один из: {allowed}."],
  ["max_slots", "Too many save slots ({value}; limit {max} for this thumbnail size). Reduce the slot count or choose a smaller thumbnail.", "Слишком много слотов сохранения ({value}; предел {max} для такого размера миниатюры). Уменьшите число слотов или размер миниатюры."],
  ["storage", "Saves may need about {value} MB, above the {max} MB limit. Reduce the slot count or thumbnail size.", "Сохранения могут занять около {value} МБ при лимите {max} МБ. Уменьшите число слотов или размер миниатюры."],
  ["unused_tab", "Tab “{value}” has no settings, so it would be empty. Add a setting or remove the tab.", "Вкладка «{value}» не содержит настроек и будет пустой. Добавьте настройку или уберите вкладку."],
  ["omitted", "The menu has no “{setting}” setting. Add it to one of the groups.", "В меню нет настройки «{setting}». Добавьте её в одну из групп."],
  ["placeholder", "This text must include the required placeholder.", "Текст должен содержать обязательную подстановку."],
  ["parse", "The theme file couldn’t be read because it isn’t valid JSON. Restore it from a backup or reset the theme to defaults.", "Файл темы не удалось прочитать: это некорректный JSON. Восстановите его из резервной копии или сбросьте тему к настройкам по умолчанию."],
  ["loader_image", "The title background is too large to embed in the web loading screen, so the loading screen uses the background colour instead. Choose a smaller image if you want it on the loading screen.", "Фоновое изображение титула слишком большое для экрана загрузки веб-версии, поэтому используется цвет фона. Выберите изображение меньше, если оно нужно на экране загрузки."],
  ["player_font_size", "Player font choices add too much font data. Choose fewer font choices or lighter fonts.", "Варианты шрифтов для игрока добавляют слишком много данных. Выберите меньше вариантов или более лёгкие шрифты."],
]);
add("theme_missing_asset", "A theme image or sound is missing from the project. Choose another one or clear it.", "В проекте не хватает изображения или звука темы. Выберите другой или уберите его.");
add("theme_invalid_asset_path", "A theme file path is invalid. Choose a file from the project.", "Путь к файлу темы некорректен. Выберите файл из проекта.");
add("theme_missing_font_license", "A custom font is missing its licence file. Add the licence file next to the font and choose it in Theme.", "У пользовательского шрифта нет файла лицензии. Добавьте файл лицензии рядом со шрифтом и выберите его в теме.");

/** Stable plain-language catalog for every issue kind/reason code in `issue_code_manifest()`. */
export const ISSUE_MESSAGES: Record<string, Template> = MESSAGES;

// --- Target action labels and handler names -----------------------------
export const TARGET_ACTIONS: Record<
  FixTargetKind,
  { en: string; ru: string; handler: string }
> = {
  story_field: { en: "Open this moment", ru: "Открыть этот момент", handler: "focusStoryField" },
  story_scene: { en: "Open scene", ru: "Открыть сцену", handler: "openStoryScene" },
  theme_field: { en: "Open Theme setting", ru: "Открыть настройку темы", handler: "focusThemeField" },
  theme_reset: { en: "Reset theme", ru: "Сбросить тему", handler: "resetTheme" },
  screens_field: { en: "Open Screens content", ru: "Открыть содержимое экранов", handler: "focusScreensField" },
  screens_element: { en: "Open screen element", ru: "Открыть элемент экрана", handler: "selectScreensElement" },
  asset: { en: "Open in Library", ru: "Открыть в Библиотеке", handler: "openAsset" },
  project_field: { en: "Open Project setting", ru: "Открыть настройку проекта", handler: "focusProjectField" },
  export_target: { en: "Open Export", ru: "Открыть экспорт", handler: "openExportTarget" },
  project_folder: { en: "Open project folder", ru: "Открыть папку проекта", handler: "openProjectFolder" },
  none: { en: "No direct fix", ru: "Нет прямого перехода", handler: "ignoreTarget" },
};

// Non-issue host/format/asset/recovery/style errors; parity with
// APP_ERROR_CODE_MANIFEST in vn-core is enforced by errors.catalog.test.ts.
const ERROR_MESSAGES: Record<string, Template> = {};
function addError(code: string, en: string, ru: string): void {
  ERROR_MESSAGES[code] = { en, ru };
}
addError("format.missing_project", "This folder doesn’t contain a VN-Maker project. Choose the project folder that has a project file.", "В этой папке нет проекта VN-Maker. Выберите папку проекта, в которой есть файл проекта.");
addError("format.parse", "A project file couldn’t be read because it isn’t valid JSON. Restore it from a backup.", "Файл проекта не удалось прочитать: это некорректный JSON. Восстановите его из резервной копии.");
addError("format.serialize", "The project couldn’t be prepared for saving. Try saving again or use a different project folder.", "Проект не удалось подготовить к сохранению. Попробуйте сохранить снова или выберите другую папку проекта.");
addError("format.unexpected_file", "The project folder contains a file that isn’t part of a VN-Maker project. Move or remove the extra file, then open the project again.", "В папке проекта есть файл, который не относится к проекту VN-Maker. Переместите или уберите лишний файл и откройте проект снова.");
addError("format.id_mismatch", "A character or scene file has a name that doesn’t match its ID. Rename the file or fix its ID, then try again.", "Имя файла персонажа или сцены не совпадает с его ID. Переименуйте файл или исправьте ID и попробуйте снова.");
addError("format.invalid_id", "A project item has an ID that isn’t allowed. Use lowercase letters, digits and underscores.", "У элемента проекта недопустимый ID. Используйте строчные буквы, цифры и подчёркивания.");
addError("format.unsupported_version", "This project was made with a newer version of VN-Maker. Update VN-Maker and open it again.", "Проект создан в более новой версии VN-Maker. Обновите VN-Maker и откройте его снова.");
addError("format.migration", "The project couldn’t be upgraded to the current format. Restore a backup and try again.", "Проект не удалось обновить до текущего формата. Восстановите резервную копию и попробуйте снова.");
addError("io.open", "The project folder couldn’t be opened. It may have been moved or deleted. Locate the folder again and try opening it.", "Папку проекта не удалось открыть. Возможно, её перенесли или удалили. Укажите папку заново и попробуйте открыть её снова.");
addError("io.save", "The project couldn’t be saved. Check that the project folder is writable and try again.", "Проект не удалось сохранить. Проверьте, доступна ли папка проекта для записи, и попробуйте снова.");
addError("io.read", "A project file couldn’t be read. Check that the project folder is still available and try again.", "Файл проекта не удалось прочитать. Проверьте, что папка проекта на месте, и попробуйте снова.");
addError("io.write", "A file couldn’t be written to the project folder. Check that the folder is writable and try again.", "Не удалось записать файл в папку проекта. Проверьте, что папка доступна для записи, и попробуйте снова.");
addError("io.reveal", "The project folder couldn’t be shown in the file manager. Open it manually and try again.", "Не удалось показать папку проекта в файловом менеджере. Откройте её вручную и попробуйте снова.");
addError("style.too_large", "This style file is too large. Choose a smaller style file.", "Файл стиля слишком большой. Выберите файл стиля поменьше.");
addError("style.newer_version", "This style was made in a newer VN-Maker. Update VN-Maker to use it.", "Этот стиль сделан в более новой версии VN-Maker. Обновите VN-Maker, чтобы его использовать.");
addError("style.parse", "This file isn’t a valid VN-Maker style. Choose a style file exported from VN-Maker.", "Это не корректный файл стиля VN-Maker. Выберите файл стиля, сохранённый из VN-Maker.");
addError("style.forbidden_key", "This style tries to change the project’s resolution or structure, which styles can’t do. Pick a look-only style or change those settings in Theme.", "Этот стиль пытается изменить разрешение или структуру проекта — стили этого не умеют. Выберите стиль только для оформления или измените эти настройки в «Теме».");
addError("style.exists", "A style file with that name already exists. Choose another name.", "Файл стиля с таким именем уже существует. Выберите другое имя.");
addError("style.io", "The style file couldn’t be opened or saved. Check the folder and try again.", "Файл стиля не удалось открыть или сохранить. Проверьте папку и попробуйте снова.");
addError("style.missing_asset", "This style uses an image or sound that isn’t in the project. Import it or choose another style.", "Этот стиль использует изображение или звук, которых нет в проекте. Импортируйте их или выберите другой стиль.");
addError("style.cancelled", "Style import was cancelled.", "Импорт стиля отменён.");
addError("asset.import.not_kind", "“{name}” isn’t {kind_text}. Choose another file.", "«{name}» не является {kind_text}. Выберите другой файл.");
addError("asset.import.not_font_or_licence", "“{name}” isn’t a font or licence file. Choose a .ttf/.otf font or a .txt/.md licence.", "«{name}» не является файлом шрифта или лицензии. Выберите шрифт .ttf/.otf или лицензию .txt/.md.");
addError("asset.import.not_font", "“{name}” isn’t a font. Choose a .ttf or .otf file.", "«{name}» — не шрифт. Выберите файл .ttf или .otf.");
addError("asset.import.font_broken", "“{name}” can’t be read: the font is damaged. Download it again or choose another one.", "«{name}» не читается: шрифт повреждён. Скачайте его ещё раз или выберите другой.");
addError("asset.import.font_too_big", "“{name}” is too big for the game: a font can be up to {size} MB. Choose another one.", "«{name}» слишком большой для игры: шрифт может быть не больше {size} МБ. Выберите другой.");
addError("asset.import.licence_not_text", "“{name}” isn’t a licence text. Choose the .txt or .md file that came with the font.", "«{name}» — не текст лицензии. Выберите файл .txt или .md, который шёл вместе со шрифтом.");
addError("asset.import.licence_is_font", "This is a font file, not a licence. Choose the licence text, usually OFL.txt.", "Это файл шрифта, а не лицензия. Выберите текст лицензии, обычно OFL.txt.");
addError("asset.import.exists", "“{name}” already exists. Choose another name or delete the existing file first.", "«{name}» уже существует. Выберите другое имя или сначала удалите существующий файл.");
addError("asset.import.unsafe_path", "That file name isn’t allowed. Choose a file with a simple name without folders.", "Такое имя файла недопустимо. Выберите файл с простым именем без папок.");
addError("asset.import.empty", "Choose at least one file to import.", "Выберите хотя бы один файл для импорта.");
addError("asset.import.font_required", "A font import needs a .ttf or .otf font file. Choose one and try again.", "Для импорта шрифта нужен файл шрифта .ttf или .otf. Выберите его и попробуйте снова.");
addError("asset.import.licence_required", "“{name}” needs its licence file. Choose the .txt or .md licence next to the font.", "Для «{name}» нужен файл лицензии. Выберите лицензию .txt или .md рядом со шрифтом.");
addError("asset.import.invalid_name", "The animation name isn’t allowed. Use a short name without dots or folders.", "Такое имя анимации недопустимо. Используйте короткое имя без точек и папок.");
addError("asset.import.unsupported_source", "“{name}” isn’t a supported animation file. Choose a GIF, APNG, WebP or PNG file.", "«{name}» не подходит для анимации. Выберите файл GIF, APNG, WebP или PNG.");
addError("asset.import.bad_frame", "“{name}” isn’t a PNG or WebP frame. Choose PNG or WebP images.", "«{name}» не является кадром PNG или WebP. Выберите изображения PNG или WebP.");
addError("asset.import.mixed_frames", "“{name}” has a different size from the first frame. Make all frames the same size.", "Размер «{name}» отличается от первого кадра. Сделайте все кадры одного размера.");
addError("asset.import.video_unsupported", "“{name}” is a video. Animations can’t use video: choose a GIF, APNG or WebP file, or PNG/WebP frames.", "«{name}» — это видео. Анимация не может быть из видео: выберите файл GIF, APNG или WebP либо кадры PNG/WebP.");
addError("asset.import.undecodable", "“{name}” couldn’t be opened as a picture. The file may be damaged. Choose another file.", "«{name}» не удалось открыть как картинку. Возможно, файл повреждён. Выберите другой файл.");
addError("asset.import.too_many_files", "An animated file import takes exactly one file. Choose one file.", "Для импорта анимированного файла нужен ровно один файл. Выберите один файл.");
addError("asset.import.invalid_animation", "The animation settings or frames aren’t valid. Check the values and try again.", "Настройки или кадры анимации некорректны. Проверьте значения и попробуйте снова.");
addError("asset.import.failed", "The file couldn’t be imported. Check the project folder and try again.", "Файл не удалось импортировать. Проверьте папку проекта и попробуйте снова.");
addError("asset.import.source_unreadable", "A chosen file couldn’t be read. Check that it still exists and try again.", "Выбранный файл не удалось прочитать. Проверьте, что он на месте, и попробуйте снова.");
addError("asset.rename.exists", "“{name}” already exists in this folder. Choose another name.", "«{name}» уже существует в этой папке. Выберите другое имя.");
addError("asset.rename.invalid_name", "The new name isn’t allowed. Use a simple file name without folders.", "Новое имя недопустимо. Используйте простое имя файла без папок.");
addError("asset.rename.not_kind", "“{name}” doesn’t match the type of the file being renamed. Keep the same file type.", "«{name}» не подходит к типу переименовываемого файла. Сохраните тот же тип файла.");
addError("asset.rename.unsafe_path", "That rename isn’t allowed because it would move the file outside its folder. Choose another name.", "Такое переименование недопустимо: файл оказался бы вне своей папки. Выберите другое имя.");
addError("asset.delete.unsafe_path", "This animation points to a file outside the project images, so it can’t be deleted safely. Fix the animation first.", "Эта анимация ссылается на файл вне изображений проекта, поэтому её нельзя безопасно удалить. Сначала исправьте анимацию.");
addError("asset.delete.failed", "The file couldn’t be deleted. Check that it isn’t open in another program and try again.", "Файл не удалось удалить. Проверьте, не открыт ли он в другой программе, и попробуйте снова.");
addError("asset.read.failed", "The file couldn’t be read. Check that it still exists and try again.", "Файл не удалось прочитать. Проверьте, что он на месте, и попробуйте снова.");
addError("recovery.too_large", "The project is too big for the automatic backup (over {mib} MiB). Save often so you don't lose your changes.", "Проект слишком большой для автоматической копии (больше {mib} МиБ). Чтобы не потерять правки, сохраняйте проект почаще.");
addError("recovery.write_failed", "Autosave couldn’t write a recovery copy. Your project folder is unchanged; save now to keep your latest changes.", "Автосохранение не смогло записать резервную копию. Папка проекта не изменена; сохраните проект, чтобы не потерять изменения.");
addError("recovery.other_window", "This recovery copy came from another VN-Maker window that may still be editing. Restoring can overwrite or duplicate its unsaved work.", "Этот файл восстановления записан другим окном VN-Maker, в котором может быть несохранённая работа. Восстановление может перезаписать или продублировать её.");
addError("recovery.invalid", "The recovery copy couldn’t be read, so it was ignored. Your project files are unchanged.", "Файл восстановления не удалось прочитать, поэтому он пропущен. Файлы проекта не изменены.");
addError("recovery.clear_failed", "The old recovery copy couldn’t be removed. Your project files are unchanged.", "Старый файл восстановления не удалось удалить. Файлы проекта не изменены.");
addError("project.create.exists", "A project with that title already exists in this folder. Choose another title or parent folder.", "Проект с таким названием уже есть в этой папке. Выберите другое название или другую папку.");
addError("project.create.invalid_title", "Give the project a title, then try creating it again.", "Введите название проекта и попробуйте создать его снова.");
addError("project.open_first", "Open or create a project first.", "Сначала откройте или создайте проект.");
addError("preview.start", "The preview couldn’t start because the story’s start scene is missing or can’t be opened. Open Project → Start scene and choose an existing scene.", "Превью не запустилось: стартовая сцена истории не найдена или не открывается. Откройте «Проект» → «Стартовая сцена» и выберите существующую сцену.");
addError("preview.validation", "The preview couldn’t start: {problems} to fix. Open Problems to review them.", "Превью не запустилось: нужно исправить {problems}. Откройте «Проблемы», чтобы посмотреть их.");
addError("tutorial.missing_resource", "The tutorial files are missing from this installation. Reinstall VN-Maker or restore the tutorial folder.", "Файлы обучения отсутствуют в этой установке. Переустановите VN-Maker или восстановите папку обучения.");
addError("tutorial.io", "The tutorial files couldn’t be copied or saved. Check free disk space and folder permissions, then try again.", "Не удалось скопировать или сохранить файлы обучения. Проверьте свободное место и права на папки и попробуйте снова.");
addError("tutorial.validation", "The tutorial progress or project is invalid. Reset the tutorial and try again.", "Прогресс обучения или проект повреждены. Сбросьте обучение и попробуйте снова.");
addError("example.missing_resource", "The example project is missing from this installation. Reinstall VN-Maker or restore the example folder.", "Пример проекта отсутствует в этой установке. Переустановите VN-Maker или восстановите папку примера.");
addError("example.io", "The example project couldn’t be copied. Check free disk space and folder permissions, then try again.", "Не удалось скопировать пример проекта. Проверьте свободное место и права на папки и попробуйте снова.");
addError("example.validation", "The example project is invalid or incomplete. Reinstall VN-Maker and try again.", "Пример проекта повреждён или неполон. Переустановите VN-Maker и попробуйте снова.");
addError("preview.template_missing", "The preview player files are missing. Build the player templates or reinstall VN-Maker, then try again.", "Файлы плеера для превью отсутствуют. Соберите шаблоны плеера или переустановите VN-Maker и попробуйте снова.");
addError("preview.invalid_snapshot", "The preview couldn’t start because the editor couldn’t prepare the project snapshot. Check the project for problems and try again.", "Превью не запустилось: редактор не смог подготовить снимок проекта. Проверьте проект на проблемы и попробуйте снова.");
addError("preview.invalid_generation", "The preview request was out of date. Try opening the preview again.", "Запрос превью устарел. Попробуйте открыть превью снова.");
addError("preview.internal", "The preview window couldn’t be updated. Close it and try opening the preview again.", "Окно превью не удалось обновить. Закройте его и попробуйте открыть превью снова.");
addError("export.validation", "The game can’t be exported yet: {problems} to fix. Open Problems to review them.", "Игру пока нельзя экспортировать: нужно исправить {problems}. Откройте «Проблемы», чтобы посмотреть их.");
addError("export.outdated_template", "The player files are older than this project. Update the player templates, then export again.", "Файлы плеера устарели по сравнению с проектом. Обновите шаблоны плеера и повторите экспорт.");
addError("export.outdated_template_layers", "The player templates are older than the editor, so in the game a character would come to the front when their emotion, place or size changes. Install newer templates, then export again.", "Шаблоны плеера старше редактора: в игре персонаж выходил бы вперёд, когда меняется эмоция, место или размер. Установите новые шаблоны и повторите экспорт.");
addError("export.missing_templates", "The player files couldn’t be found. Reinstall VN-Maker or build the player templates, then export again.", "Файлы плеера не найдены. Переустановите VN-Maker или соберите шаблоны плеера и повторите экспорт.");
addError("export.write", "The game couldn’t be written to the export folder. Choose another folder you can write to and try again.", "Игру не удалось записать в папку экспорта. Выберите другую доступную для записи папку и попробуйте снова.");
addError("template.build_unavailable", "Building player templates is only available when running VN-Maker from source. Use a release build of VN-Maker to export.", "Сборка шаблонов плеера доступна только при запуске VN-Maker из исходников. Используйте выпущенную версию VN-Maker для экспорта.");
addError("template.unknown_target", "One of the chosen player templates isn’t supported. Choose Linux, Windows or web.", "Один из выбранных шаблонов плеера не поддерживается. Выберите Linux, Windows или веб.");
addError("template.macos_ci", "The macOS player template is built by the release pipeline, not locally. Use a released template or build it on macOS.", "Шаблон плеера для macOS собирается в релизном конвейере, а не локально. Используйте готовый шаблон или соберите его на macOS.");
addError("template.build_script_missing", "The player build script couldn’t be found. Run VN-Maker from its full source folder or reinstall it.", "Не найден скрипт сборки плеера. Запустите VN-Maker из полной папки исходников или переустановите его.");
addError("export.build_busy", "Player templates are already being built. Wait for that build to finish, then try again.", "Шаблоны плеера уже собираются. Дождитесь окончания сборки и попробуйте снова.");
addError("export.build_start_failed", "The player template build couldn’t start. Check the details below and try again.", "Не удалось запустить сборку шаблонов плеера. Проверьте подробности ниже и попробуйте снова.");
addError("export.build_failed", "Building the player templates failed. Read the log above, fix the reported problem, then build them again.", "Сборка шаблонов плеера не удалась. Прочитайте журнал выше, исправьте проблему и соберите шаблоны снова.");
addError("export.unknown_target", "That export platform isn’t supported. Choose Linux, Windows, web or macOS.", "Эта платформа экспорта не поддерживается. Выберите Linux, Windows, веб или macOS.");
addError("export.busy", "An export is already running. Wait for it to finish, then start this export again.", "Экспорт уже выполняется. Дождитесь его окончания и запустите экспорт снова.");
addError("export.none_yet", "No export has run yet. Export the game first, then open the output folder.", "Экспорт ещё не выполнялся. Сначала экспортируйте игру, затем откройте папку с результатом.");
addError("export.output_missing", "The exported file is no longer there. Export the game again, then open the output folder.", "Экспортированный файл больше не найден. Экспортируйте игру снова и откройте папку с результатом.");
addError("export.no_parent", "The exported file has no folder to open. Choose an export folder that exists and export again.", "У экспортированного файла нет папки для открытия. Выберите существующую папку экспорта и повторите экспорт.");
addError("export.open_failed", "The export folder couldn’t be opened. Open it manually from your file manager.", "Папку экспорта не удалось открыть. Откройте её вручную в файловом менеджере.");
addError("export.font_unreadable", "The export font couldn’t be read. Check the font files in the editor installation or reinstall VN-Maker.", "Не удалось прочитать шрифт для экспорта. Проверьте файлы шрифтов в установке редактора или переустановите VN-Maker.");
addError("app.unknown", "Something went wrong. Try again, and open the details below if you need to report it.", "Что-то пошло не так. Попробуйте снова; при необходимости откройте подробности ниже.");
export const APP_ERROR_MESSAGES: Record<string, Template> = ERROR_MESSAGES;

/** True for codes the P2 catalog can present (issue base codes + host errors). */
export function hasErrorMessage(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code) ||
    (!code.includes(".") && Object.prototype.hasOwnProperty.call(MESSAGES, code));
}

function interpolate(template: string, params: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    params[key] === undefined ? match : params[key],
  );
}

function localizedValue(template: Template, locale: PlainLocale, params: Record<string, string>): string {
  return interpolate(locale === "ru" ? template.ru : template.en, params);
}

/** Where a text with a missing letter stands, for the artist. */
function letterPlace(raw: Record<string, string>, ru: boolean): string {
  const field = raw.field ?? "";
  const scene = raw.scene_title ?? raw.scene;
  const answer = /(?:^|\.)options\[(\d+)\]\.(?:text|label)$/.exec(field);
  if (scene !== undefined) {
    if (field === "title") return ru ? ` (название сцены «${scene}»)` : ` (the name of scene “${scene}”)`;
    const at = raw.line_number
      ? ru ? `, реплика ${raw.line_number}` : `, line ${raw.line_number}`
      : answer
        ? ru ? `, ответ ${Number(answer[1]) + 1}` : `, answer ${Number(answer[1]) + 1}`
        : field.endsWith(".tooltip")
          ? ru ? ", подсказка" : ", hotspot tooltip"
          : "";
    return ru ? ` (сцена «${scene}»${at})` : ` (scene “${scene}”${at})`;
  }
  if (raw.character !== undefined) {
    const name = raw.character_name || raw.character;
    return ru ? ` (имя персонажа «${name}»)` : ` (the character name “${name}”)`;
  }
  if (field === "title") return ru ? " (название игры)" : " (the game title)";
  return ru ? " (надписи в игре)" : " (texts of the game’s screens)";
}

/** «Шрифт реплик» / «Шрифт «Lora»», the missing letters and their place. */
function letterParams(raw: Record<string, string>, ru: boolean): Record<string, string> {
  const role =
    raw.role === "name" ? (ru ? "имён" : "names") : raw.role === "ui" ? (ru ? "меню" : "menus") : ru ? "реплик" : "lines";
  const named = ru ? `Шрифт «${raw.font}»` : `The font “${raw.font}”`;
  const sign = raw.chars?.includes(" ") ? (ru ? "знаки" : "characters") : ru ? "знак" : "character";
  const more = raw.more ? (ru ? ` и ещё ${raw.more}` : ` and ${raw.more} more`) : "";
  return {
    font_name: raw.font ? named : ru ? `Шрифт ${role}` : `The font for ${role}`,
    letters: `${ru ? `${sign} ` : ""}${raw.chars ?? ""}${more}`,
    sign,
    place: letterPlace(raw, ru),
  };
}

function paramsFor(issue: Issue, locale: PlainLocale): Record<string, string> {
  const raw = issue.params ?? {};
  const actualNumber = Number(raw.actual);
  return {
    ...raw,
    ...(issue.kind === "unrenderable_characters" ? letterParams(raw, locale === "ru") : {}),
    scene: raw.scene_title ?? raw.scene ?? "",
    step: raw.step ?? "",
    id: raw.id ?? "",
    character: raw.character_name ?? raw.character ?? "",
    expression: raw.expression ?? "",
    variable: raw.variable_name ?? raw.variable ?? "",
    target: raw.target ?? "",
    value: raw.value ?? "",
    setting: builtInSettingName(raw.value ?? "", locale === "ru"),
    actual: raw.actual ?? "",
    expected: raw.expected ?? "",
    allowed: raw.allowed ?? "",
    kind: raw.kind ?? "",
    min: raw.min ?? "",
    max: raw.max ?? "",
    length: raw.length ?? raw.actual ?? "",
    style:
      locale === "ru"
        ? raw.style === "bold"
          ? "полужирный"
          : raw.style === "italic"
            ? "курсив"
            : raw.style === "bold_italic"
              ? "полужирный курсив"
              : raw.style ?? ""
        : raw.style ?? "",
    placeholder: raw.placeholder ?? "",
    zoom: raw.zoom ?? "",
    detail: raw.detail ?? "",
    frames:
      raw.actual !== undefined && Number.isFinite(actualNumber)
        ? tp("plainErrors.frames", actualNumber, {}, locale)
        : raw.frames ?? "",
  };
}

function errorTargetLabel(target: FixTarget, locale: PlainLocale): string {
  if (target.kind === "export_target") {
    if (target.action === "build_templates") {
      return locale === "ru" ? "Собрать шаблоны" : "Build templates";
    }
    if (target.action === "reinstall") {
      return locale === "ru" ? "Переустановить VN-Maker" : "Reinstall VN-Maker";
    }
  }
  if (target.kind === "project_field" && target.field === "start_scene") {
    return locale === "ru" ? "Открыть «Проект» → «Стартовая сцена»" : "Open Project → Start scene";
  }
  const entry = TARGET_ACTIONS[target.kind];
  return locale === "ru" ? entry.ru : entry.en;
}

function actionFor(target: FixTarget | undefined, locale: PlainLocale): PresentedError["action"] {
  if (!target || target.kind === "none") return undefined;
  return {
    label: errorTargetLabel(target, locale),
    target,
  };
}

function issueAction(issue: Issue, locale: PlainLocale): PresentedError["action"] {
  return actionFor(issue.target, locale);
}

/** Map any structured issue to plain en/ru text, target action and details fold data. */
export function presentIssue(issue: Issue, locale: PlainLocale): PresentedError {
  const code = issue.reason ? `${issue.kind}.${issue.reason}` : issue.kind;
  const params = paramsFor(issue, locale);
  const template = MESSAGES[code] ?? MESSAGES[issue.kind];
  const message = template
    ? localizedValue(template, locale, params)
    : locale === "ru"
      ? "Неизвестная проблема. Откройте подробности ниже и обновите VN-Maker, если она повторится."
      : "Unknown problem. Open the details below and update VN-Maker if it persists.";
  const details: PresentedError["details"] = {
    code,
    ...(issue.field ? { path: issue.field } : {}),
    ...(issue.message ? { raw: issue.message } : {}),
  };
  const line = Number(params.line);
  const column = Number(params.column);
  if (Number.isInteger(line) && line > 0) details.line = line;
  if (Number.isInteger(column) && column > 0) details.column = column;
  const action = issueAction(issue, locale);
  return {
    severity: issue.severity,
    code,
    message,
    ...(action ? { action } : {}),
    details,
  };
}

/** Map a structured host/export/preview/io error to plain en/ru text. */
const KIND_TEXT: Record<PlainLocale, Record<string, string>> = {
  en: {
    image: "an image file",
    audio: "an audio file",
    font: "a font file",
    licence: "a licence file",
  },
  ru: {
    image: "файлом изображения",
    audio: "аудиофайлом",
    font: "файлом шрифта",
    licence: "файлом лицензии",
  },
};

export function presentError(error: AppError, locale: PlainLocale): PresentedError {
  const rawParams = error.params ?? {};
  const params: Record<string, string> = { ...rawParams };
  if (rawParams.kind && !rawParams.kind_text) {
    params.kind_text =
      KIND_TEXT[locale][rawParams.kind] ??
      (locale === "ru" ? "файлом нужного типа" : "the right kind of file");
  }
  const count = Number(params.count);
  if (
    (error.code === "export.validation" || error.code === "preview.validation") &&
    Number.isFinite(count) &&
    count > 0
  ) {
    params.problems = tp("plainErrors.exportProblems", count, {}, locale);
  }
  const issueTemplate = error.code.includes(".") ? undefined : MESSAGES[error.code];
  const errorTemplate = ERROR_MESSAGES[error.code];
  const template = issueTemplate ?? errorTemplate;
  const message = template
    ? localizedValue(template, locale, params)
    : locale === "ru"
      ? "Что-то пошло не так. Попробуйте снова; при необходимости откройте подробности ниже."
      : "Something went wrong. Try again, and open the details below if you need to report it.";
  const details: PresentedError["details"] = {
    code: error.code,
    ...(error.path ? { path: error.path } : {}),
    ...(error.raw || error.details || error.message
      ? { raw: error.raw ?? error.details ?? error.message }
      : {}),
    ...(error.line != null ? { line: error.line } : {}),
    ...(error.column != null ? { column: error.column } : {}),
  };
  const action =
    error.code === "export.validation" || error.code === "preview.validation"
      ? {
          label: locale === "ru" ? "Открыть «Проблемы»" : "Open Problems",
          target: error.target ?? ({ kind: "none", reason: "global" } as FixTarget),
        }
      : actionFor(error.target, locale);
  return {
    severity: error.severity ?? "error",
    code: error.code,
    message,
    ...(action ? { action } : {}),
    details,
  };
}

/** En/ru target labels and handler names are exported for P3 navigation. */
export function targetActionLabel(target: FixTarget, locale: PlainLocale): string {
  return errorTargetLabel(target, locale);
}

export function exportProblemsActionLabel(locale: PlainLocale): string {
  return locale === "ru" ? "Открыть проблемы" : "Open Problems";
}
