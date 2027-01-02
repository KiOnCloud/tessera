import type { CSSProperties } from "react";
import { LanguageBadge } from "~/components/ui/language-badge";
import { useText } from "~/hooks/use-text";
import type { Coverage } from "~/server/repo/strings";
import { languageTone } from "./board-model";
import { languageName } from "./language-name";

type LanguageChipsProps = {
  languages: readonly string[];
  shown: readonly string[];
  coverage: readonly Coverage[];
  onToggle: (lang: string) => void;
};

export function LanguageChips({ languages, shown, coverage, onToggle }: LanguageChipsProps) {
  const t = useText();
  return (
    <fieldset className="language-chips">
      <legend className="visually-hidden">{t("strings.languagesShown")}</legend>
      {languages.map((lang) => {
        const percent = coverage.find((entry) => entry.lang === lang)?.percent ?? 0;
        return (
          <button
            key={lang}
            type="button"
            className="language-chip"
            aria-pressed={shown.includes(lang)}
            data-tone={languageTone(languages, lang)}
            style={{ "--percent": `${percent}%` } as CSSProperties}
            onClick={() => onToggle(lang)}
          >
            <span className="language-chip-bar" aria-hidden="true" />
            <LanguageBadge lang={lang} tone={languageTone(languages, lang)} />
            <span className="language-chip-name" lang={lang}>
              {languageName(lang)}
            </span>
            <span className="language-chip-percent">{percent}%</span>
          </button>
        );
      })}
    </fieldset>
  );
}
