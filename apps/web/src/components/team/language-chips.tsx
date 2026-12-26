export function LanguageChips({ languages }: { languages: readonly string[] }) {
  if (languages.length === 0) {
    return <span className="muted">—</span>;
  }
  return (
    <ul className="chips" aria-label="Languages">
      {languages.map((language, index) => (
        <li key={language} className={`chip chip-${(index % 4) + 1}`}>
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
