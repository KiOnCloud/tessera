import type { CSSProperties } from "react";
import type { Coverage } from "~/server/repo/strings";
import { languageColor } from "./board-model";
import { languageName } from "./language-name";

type LanguageChipsProps = {
  languages: readonly string[];
  shown: readonly string[];
  coverage: readonly Coverage[];
  onToggle: (lang: string) => void;
};

export function LanguageChips({ languages, shown, coverage, onToggle }: LanguageChipsProps) {
  return (
    <fieldset className="language-chips">
      <legend className="visually-hidden">Languages shown</legend>
      {languages.map((lang) => {
        const percent = coverage.find((entry) => entry.lang === lang)?.percent ?? 0;
        const style = {
          "--lang": languageColor(languages, lang),
          "--percent": `${percent}%`,
        } as CSSProperties;
        return (
          <button
            key={lang}
            type="button"
            className="language-chip"
            aria-pressed={shown.includes(lang)}
            style={style}
            onClick={() => onToggle(lang)}
          >
            <span className="language-chip-dot" aria-hidden="true" />
            <span className="language-chip-name" lang={lang}>
              {languageName(lang)}
            </span>
            <span className="language-chip-percent">{percent}%</span>
            <span className="language-chip-bar" aria-hidden="true" />
          </button>
        );
      })}
    </fieldset>
  );
}
