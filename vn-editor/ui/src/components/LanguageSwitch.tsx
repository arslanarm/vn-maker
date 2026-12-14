import { useI18n } from "../I18nProvider";
import { t, type Locale } from "../i18n";

export function LanguageSwitch() {
  const { locale, setLocale } = useI18n();
  return (
    <select
      className="language-switch"
      data-testid="language-switch"
      aria-label={t("app.language")}
      value={locale}
      onChange={(event) => setLocale(event.target.value as Locale)}
    >
      <option value="en">English</option>
      <option value="ru">Русский</option>
    </select>
  );
}
