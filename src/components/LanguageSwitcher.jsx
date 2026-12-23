import { useLanguage } from "../context/LanguageContext";

// Each language is always written in its own script, so it stays readable
// whichever language is currently selected. These names are not translated.
const OPTIONS = [
  { code: "en", label: "English" },
  { code: "ta", label: "தமிழ்" },
];

export default function LanguageSwitcher() {
  const { language, setLanguage, t } = useLanguage();

  return (
    <div className="lang-switch" role="group" aria-label={t("language.label")}>
      {OPTIONS.map((option) => {
        const active = language === option.code;
        return (
          <button
            key={option.code}
            type="button"
            lang={option.code}
            className={`lang-btn${active ? " lang-btn-active" : ""}`}
            aria-pressed={active}
            onClick={() => setLanguage(option.code)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
