import { languageTone } from "~/components/strings/board-model";

export function LanguageChips({ languages }: { languages: readonly string[] }) {
  if (languages.length === 0) {
    return <span className="muted">—</span>;
  }
  return (
    <ul className="chips" aria-label="Languages">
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
