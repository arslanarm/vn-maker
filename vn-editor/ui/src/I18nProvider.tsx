import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { firstStartLocale, getLocale, isLocaleChosen, setCurrentLocale, type Locale } from "./i18n";
import { useEditor } from "./store";

interface I18nValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nValue>({
  locale: getLocale(),
  setLocale: (locale) => setCurrentLocale(locale),
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => getLocale());

  // Writing the language down on mount is not a choice: the system's language
  // may still arrive from the app on a first start (QA D5).
  useEffect(() => {
    setCurrentLocale(locale, false);
  }, [locale]);
  const osLocale = useEditor((state) => state.osLocale);
  useEffect(() => {
    const next = firstStartLocale(isLocaleChosen(), osLocale);
    if (!next) return;
    setCurrentLocale(next);
    setLocaleState(next);
  }, [osLocale]);

  function setLocale(next: Locale) {
    setCurrentLocale(next);
    setLocaleState(next);
  }

  return (
    <I18nContext.Provider value={{ locale, setLocale }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
