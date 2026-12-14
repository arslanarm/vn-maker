import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getLocale, setCurrentLocale, type Locale } from "./i18n";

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

  useEffect(() => {
    setCurrentLocale(locale);
  }, [locale]);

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
