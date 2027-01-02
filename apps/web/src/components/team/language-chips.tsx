import { languageTone } from "~/components/strings/board-model";
import { useText } from "~/hooks/use-text";

export function LanguageChips({ languages }: { languages: readonly string[] }) {
  const t = useText();
  if (languages.length === 0) {
    return <span className="muted">—</span>;
  }
  return (
    <ul className="chips" aria-label={t("common.languages")}>
      {languages.map((language) => (
        <li key={language} className="chip" data-tone={languageTone(languages, language)}>
          {language}
        </li>
      ))}
    </ul>
  );
}

export const splitLanguages = (value: FormDataEntryValue | null) =>
  String(value ?? "")
    .split(",")
    .map((language) => language.trim())
    .filter((language) => language !== "");
