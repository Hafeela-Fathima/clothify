import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import en from "../i18n/en";
import ta from "../i18n/ta";

const STORAGE_KEY = "clothify_language";
const DEFAULT_LANGUAGE = "en";
const DICTIONARIES = { en, ta };

// Read the saved language once, before the first render.
// Anything other than "en" or "ta" is ignored. Blocked storage never crashes the app.
function readSavedLanguage() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved in DICTIONARIES ? saved : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(readSavedLanguage);

  // Tell the browser which language the page is in (helps it pick a Tamil font).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback((next) => {
    if (!(next in DICTIONARIES)) return;
    setLanguageState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage unavailable: the language still changes for this session.
    }
  }, []);

  // t('key') -> text in the selected language, then English, then the key itself.
  // t('key', { name: 'Asha' }) replaces {name} placeholders in the text.
  const t = useCallback(
    (key, params) => {
      let text = DICTIONARIES[language][key] ?? en[key] ?? key;
      if (params) {
        text = text.replace(/\{(\w+)\}/g, (match, name) =>
          params[name] !== undefined ? String(params[name]) : match,
        );
      }
      return text;
    },
    [language],
  );

  const value = useMemo(
    () => ({ language, setLanguage, t }),
    [language, setLanguage, t],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used inside <LanguageProvider>");
  }
  return context;
}
